import GameController
import UIKit
import WebKit

// What the page learns of its window from the app, in one snapshot: the
// room the system's bars take at each edge (SystemBars), what the keyboard
// covers (KeyboardFit), whether a hardware keyboard is connected, and the
// system's text size. Same shape as src/platform/native-viewport.ts and
// MainActivity.kt's viewState().
//
// The page has it before its first script (a user script holding the
// values now, replaced as they change, so a reload or a restarted web
// content process starts from the current ones), is sent it again after
// every load and on every change, and can ask for it (`view_state`).
final class NativeViewport {
  private weak var webview: WKWebView?
  private var observers: [NSObjectProtocol] = []
  private var loadObservation: NSKeyValueObservation?
  /// The document-start script holding the snapshot, as last added.
  private var startScript: WKUserScript?

  var insets = UIEdgeInsets.zero {
    didSet { if insets != oldValue { send() } }
  }
  var keyboard: CGFloat = 0 {
    didSet { if keyboard != oldValue { send() } }
  }

  init(webview: WKWebView) {
    self.webview = webview
    if let window = UIApplication.shared.connectedScenes
      .compactMap({ ($0 as? UIWindowScene)?.windows.first }).first
    {
      insets = SystemBars.insets(of: window)
    }
    keepStartScript()
    let center = NotificationCenter.default
    for name in [
      Notification.Name.GCKeyboardDidConnect, .GCKeyboardDidDisconnect,
      UIContentSizeCategory.didChangeNotification,
    ] {
      observers.append(
        center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
          self?.send()
        })
    }
    // A page loaded anew hears where things are now.
    loadObservation = webview.observe(\.isLoading) { [weak self] view, _ in
      if !view.isLoading { DispatchQueue.main.async { self?.send() } }
    }
  }

  deinit {
    loadObservation?.invalidate()
    observers.forEach(NotificationCenter.default.removeObserver)
  }

  func snapshot() -> [String: Any] {
    [
      "top": Double(insets.top),
      "right": Double(insets.right),
      "bottom": Double(insets.bottom),
      "left": Double(insets.left),
      "keyboard": Double(keyboard),
      "hardwareKeyboard": GCKeyboard.coalesced != nil,
      // The body text's size against its default 17pt, as WebKit's
      // -apple-system-body resolves it.
      "fontScale": Double(UIFont.preferredFont(forTextStyle: .body).pointSize / 17),
    ]
  }

  private func json() -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: snapshot()),
      let text = String(data: data, encoding: .utf8)
    else { return "null" }
    return text
  }

  /// Puts the snapshot now in the document-start script, in place of the
  /// last one. WebKit removes user scripts only all at once: the others
  /// (Tauri's own) go back as they were, in their order.
  private func keepStartScript() {
    guard let controller = webview?.configuration.userContentController else { return }
    let script = WKUserScript(
      source: "window.__textusNative = \(json());",
      injectionTime: .atDocumentStart, forMainFrameOnly: true)
    if let old = startScript {
      let others = controller.userScripts.filter { $0 !== old }
      controller.removeAllUserScripts()
      others.forEach(controller.addUserScript)
    }
    controller.addUserScript(script)
    startScript = script
  }

  private func send() {
    keepStartScript()
    webview?.evaluateJavaScript(
      "window.__textusNative = \(json()); window.dispatchEvent(new Event('textus-native'))")
  }
}
