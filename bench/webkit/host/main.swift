// The real-WebKit runner's host: a WKWebView, as the macOS app has, that
// loads a built frontend and takes commands as JSON lines on stdin. Each
// command's answer is one JSON line on stdout ({"id", "ok", "value"} or
// {"id", "ok": false, "error"}); the page's console goes to stderr.
// Built by bench/webkit/build-host.sh, driven by bench/webkit/host.ts. A test
// tool: it reads WebKit's private process id and occlusion switch.

import AppKit
import Darwin
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)

struct Failure: Error { let message: String }

let types = [
  "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
  "css": "text/css", "json": "application/json", "svg": "image/svg+xml",
  "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp",
  "woff2": "font/woff2", "woff": "font/woff", "ttf": "font/ttf",
  "wasm": "application/wasm", "txt": "text/plain",
]

/// Serves the built frontend from `root` under the runner's own scheme, as
/// Tauri serves the app's from `tauri://localhost`. A path with no file is
/// the page (the app routes on the client).
final class Files: NSObject, WKURLSchemeHandler {
  let root: URL
  init(root: URL) { self.root = root }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
    var file = root.appendingPathComponent(String(path.dropFirst()))
    if !FileManager.default.fileExists(atPath: file.path) {
      file = root.appendingPathComponent("index.html")
    }
    let data = (try? Data(contentsOf: file)) ?? Data()
    let headers = [
      "Content-Type": types[file.pathExtension] ?? "application/octet-stream",
      "Access-Control-Allow-Origin": "*",
    ]
    task.didReceive(
      HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// The page's console and uncaught errors, to stderr.
final class Console: NSObject, WKScriptMessageHandler {
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    FileHandle.standardError.write("[page] \(message.body)\n".data(using: .utf8)!)
  }
}

let consoleScript = """
  (() => {
    const post = (kind, args) => {
      try {
        window.webkit.messageHandlers.runnerConsole.postMessage(
          kind + " " + args.map((a) => a instanceof Error ? a.stack || String(a)
            : typeof a === "string" ? a : JSON.stringify(a)).join(" "));
      } catch {}
    };
    for (const kind of ["error", "warn"]) {
      const was = console[kind].bind(console);
      console[kind] = (...args) => { post(kind, args); was(...args); };
    }
    addEventListener("error", (e) => post("uncaught", [e.error ?? e.message]));
    addEventListener("unhandledrejection", (e) => post("unhandled", [e.reason]));
  })();
  """

/// The page's frames, each as it loads: a sandboxed plugin frame's DOM is
/// out of the page's reach, so a command can name one to run in.
let runnerWorld = WKContentWorld.world(name: "runner")
let frameScript = """
  if (window.top !== window) {
    window.__runnerFrame = Math.random().toString(36).slice(2);
    window.webkit.messageHandlers.runnerFrame.postMessage(window.__runnerFrame);
  }
  """

final class Frames: NSObject, WKScriptMessageHandler {
  var byId: [String: WKFrameInfo] = [:]
  var order: [String] = []
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard let id = message.body as? String else { return }
    byId[id] = message.frameInfo
    order.append(id)
  }
}

final class Loaded: NSObject, WKNavigationDelegate {
  var done: ((String?) -> Void)?
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    done?(nil)
    done = nil
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    done?(error.localizedDescription)
    done = nil
  }
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    done?(error.localizedDescription)
    done = nil
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    FileHandle.standardError.write("[host] the web content process ended\n".data(using: .utf8)!)
  }
}

final class Host {
  var window: NSWindow?
  var webView: WKWebView?
  let loaded = Loaded()
  let console = Console()
  let frames = Frames()

  func reply(_ id: Any, _ result: Result<Any, Error>) {
    var out: [String: Any] = ["id": id]
    switch result {
    case .success(let value):
      out["ok"] = true
      out["value"] = value
    case .failure(let error):
      out["ok"] = false
      out["error"] = (error as? Failure)?.message ?? "\(error)"
    }
    let data = (try? JSONSerialization.data(withJSONObject: out)) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data + Data("\n".utf8))
  }

  func handle(_ line: String) {
    guard let data = line.data(using: .utf8),
      let command = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let name = command["cmd"] as? String
    else { return }
    let id = command["id"] ?? NSNull()
    let done = { (result: Result<Any, Error>) in self.reply(id, result) }
    do {
      switch name {
      case "open": try open(command, done)
      case "eval": try evaluate(command, done)
      case "wheel": done(.success(try wheel(command)))
      case "pinch": done(.success(try pinch(command)))
      case "key": done(.success(try key(command)))
      case "resize": done(.success(try resize(command)))
      case "memory": done(.success(try memory()))
      case "frames": done(.success(frames.order))
      case "snapshot": try snapshot(command, done)
      case "quit":
        done(.success(true))
        exit(0)
      default: throw Failure(message: "unknown command \(name)")
      }
    } catch {
      done(.failure(error))
    }
  }

  func view() throws -> WKWebView {
    guard let webView else { throw Failure(message: "no page open") }
    return webView
  }

  // {dist, width, height, scripts: [js run at document start]}
  func open(_ c: [String: Any], _ done: @escaping (Result<Any, Error>) -> Void) throws {
    guard let dist = c["dist"] as? String else { throw Failure(message: "open: no dist") }
    let width = c["width"] as? Double ?? 1400
    let height = c["height"] as? Double ?? 900
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(
      Files(root: URL(fileURLWithPath: dist, isDirectory: true)), forURLScheme: "textus-runner")
    config.websiteDataStore = .nonPersistent()
    let content = config.userContentController
    content.add(console, name: "runnerConsole")
    content.add(frames, contentWorld: runnerWorld, name: "runnerFrame")
    content.addUserScript(
      WKUserScript(
        source: frameScript, injectionTime: .atDocumentEnd, forMainFrameOnly: false,
        in: runnerWorld))
    for source in [consoleScript] + (c["scripts"] as? [String] ?? []) {
      content.addUserScript(
        WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
    webView.navigationDelegate = loaded
    webView.isInspectable = true
    // Off screen, and drawn all the same: WebKit slows a window it thinks
    // is hidden (timers, animation frames).
    let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    if webView.responds(to: occlusion) {
      _ = webView.perform(occlusion, with: false as NSNumber)
    }
    let visible = c["visible"] as? Bool ?? false
    let window = NSWindow(
      contentRect: NSRect(x: visible ? 40 : -20000, y: visible ? 40 : -20000, width: width, height: height),
      styleMask: visible ? [.titled] : [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.contentView = webView
    window.orderFrontRegardless()
    self.window = window
    self.webView = webView
    loaded.done = { error in
      if let error { done(.failure(Failure(message: error))) } else { done(.success(true)) }
    }
    webView.load(URLRequest(url: URL(string: "textus-runner://app/")!))
  }

  // {body, frame?}: a function body; what it returns (awaited) comes back
  // as JSON. With `frame` (an id from "frames"), run in that frame's DOM,
  // in the runner's own world.
  func evaluate(_ c: [String: Any], _ done: @escaping (Result<Any, Error>) -> Void) throws {
    let body = c["body"] as? String ?? ""
    var frame: WKFrameInfo? = nil
    if let id = c["frame"] as? String {
      guard let info = frames.byId[id] else { throw Failure(message: "no frame \(id)") }
      frame = info
    }
    let wrapped = """
      const value = await (async () => { \(body) })();
      return JSON.stringify(value === undefined ? null : value);
      """
    try view().callAsyncJavaScript(
      wrapped, arguments: [:], in: frame, in: frame == nil ? .page : runnerWorld
    ) { result in
      switch result {
      case .success(let json):
        let text = json as? String ?? "null"
        let value = (try? JSONSerialization.jsonObject(with: Data(text.utf8), options: [.fragmentsAllowed])) ?? NSNull()
        done(.success(value))
      case .failure(let error):
        let info = (error as NSError).userInfo
        let message = info["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
        done(.failure(Failure(message: message)))
      }
    }
  }

  /// A point in the page (CSS px from its top left) as an event's
  /// location. AppKit gives an event made here no window, and takes its
  /// screen point (from the bottom left) for the location in the window
  /// WebKit reads: so the window point goes in as that screen point.
  func eventPoint(_ c: [String: Any]) throws -> CGPoint {
    let webView = try view()
    // WKWebView is flipped: its y runs down, as the page's does.
    let inWindow = webView.convert(NSPoint(x: c["x"] as? Double ?? 0, y: c["y"] as? Double ?? 0), to: nil)
    let top = NSScreen.screens.first?.frame.maxY ?? 0
    return CGPoint(x: inWindow.x, y: top - inWindow.y)
  }

  func send(_ event: CGEvent, _ c: [String: Any]) throws -> NSEvent {
    event.location = try eventPoint(c)
    var flags = CGEventFlags()
    if c["ctrl"] as? Bool == true { flags.insert(.maskControl) }
    if c["meta"] as? Bool == true { flags.insert(.maskCommand) }
    event.flags = flags
    guard let ns = NSEvent(cgEvent: event) else { throw Failure(message: "no NSEvent") }
    return ns
  }

  // {x, y, dx, dy (CSS px, positive scrolls down/right), phase: began |
  // changed | ended | none, momentum: begin | continue | end | none, ctrl, meta}
  func wheel(_ c: [String: Any]) throws -> Any {
    let phases: [String: Int64] = ["none": 0, "began": 1, "changed": 2, "ended": 4, "cancelled": 8, "mayBegin": 128]
    let momenta: [String: Int64] = ["none": 0, "begin": 1, "continue": 2, "end": 3]
    guard
      let event = CGEvent(
        scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2,
        wheel1: Int32(-(c["dy"] as? Double ?? 0)), wheel2: Int32(-(c["dx"] as? Double ?? 0)),
        wheel3: 0)
    else { throw Failure(message: "no wheel event") }
    event.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    event.setIntegerValueField(
      .scrollWheelEventScrollPhase, value: phases[c["phase"] as? String ?? "none"] ?? 0)
    event.setIntegerValueField(
      .scrollWheelEventMomentumPhase, value: momenta[c["momentum"] as? String ?? "none"] ?? 0)
    let ns = try send(event, c)
    try view().scrollWheel(with: ns)
    return true
  }

  // {x, y, magnification (the step: 0.1 is 10% larger), phase: began |
  // changed | ended}: a trackpad's pinch, which WebKit hands the page as
  // gesturestart / gesturechange / gestureend.
  func pinch(_ c: [String: Any]) throws -> Any {
    let phases: [String: Int64] = ["began": 1, "changed": 2, "ended": 4, "cancelled": 8]
    guard let event = CGEvent(source: nil) else { throw Failure(message: "no event") }
    // A gesture event (29) of the zoom kind (HID type 8), its step and phase.
    event.type = CGEventType(rawValue: 29)!
    event.setIntegerValueField(CGEventField(rawValue: 110)!, value: 8)
    event.setDoubleValueField(CGEventField(rawValue: 113)!, value: c["magnification"] as? Double ?? 0)
    event.setIntegerValueField(
      CGEventField(rawValue: 132)!, value: phases[c["phase"] as? String ?? "changed"] ?? 2)
    let ns = try send(event, c)
    guard ns.type == .magnify else {
      throw Failure(message: "the pinch came out as event type \(ns.type.rawValue)")
    }
    try view().magnify(with: ns)
    return true
  }

  // {text}: one key pressed and let go, typing `text` (a character, or
  // "Enter", "Backspace", "Escape" by name) into whatever the page focused.
  func key(_ c: [String: Any]) throws -> Any {
    let webView = try view()
    let named: [String: (String, UInt16)] = [
      "Enter": ("\r", 36), "Backspace": ("\u{7f}", 51), "Escape": ("\u{1b}", 53),
      "Tab": ("\t", 48),
    ]
    let text = c["text"] as? String ?? ""
    let (characters, code) = named[text] ?? (text, 0)
    for type in [NSEvent.EventType.keyDown, .keyUp] {
      guard
        let event = NSEvent.keyEvent(
          with: type, location: .zero, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime,
          windowNumber: window?.windowNumber ?? 0, context: nil, characters: characters,
          charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code)
      else { throw Failure(message: "no key event") }
      if type == .keyDown { webView.keyDown(with: event) } else { webView.keyUp(with: event) }
    }
    return true
  }

  // {path}: the view as drawn now, a PNG at `path`.
  func snapshot(_ c: [String: Any], _ done: @escaping (Result<Any, Error>) -> Void) throws {
    guard let path = c["path"] as? String else { throw Failure(message: "snapshot: no path") }
    try view().takeSnapshot(with: nil) { image, error in
      guard let image, let tiff = image.tiffRepresentation,
        let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
      else {
        done(.failure(Failure(message: error?.localizedDescription ?? "no snapshot")))
        return
      }
      do {
        try png.write(to: URL(fileURLWithPath: path))
        done(.success(path))
      } catch {
        done(.failure(error))
      }
    }
  }

  func resize(_ c: [String: Any]) throws -> Any {
    guard let window else { throw Failure(message: "no window") }
    let size = NSSize(width: c["width"] as? Double ?? 1400, height: c["height"] as? Double ?? 900)
    window.setContentSize(size)
    return true
  }

  /// The page's web content process: its footprint (what Activity Monitor
  /// shows as memory), resident size, and threads; and the host's own.
  func memory() throws -> Any {
    guard let pid = (try view().value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value
    else { throw Failure(message: "no web content process") }
    return ["webContent": usage(pid), "host": usage(getpid())]
  }

  func usage(_ pid: pid_t) -> [String: Any] {
    var info = rusage_info_v4()
    let read = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
        proc_pid_rusage(pid, RUSAGE_INFO_V4, $0)
      }
    }
    var task = proc_taskinfo()
    let size = Int32(MemoryLayout<proc_taskinfo>.size)
    let threads = proc_pidinfo(pid, PROC_PIDTASKINFO, 0, &task, size) == size ? Int(task.pti_threadnum) : -1
    return [
      "pid": Int(pid),
      "footprint": read == 0 ? Int(info.ri_phys_footprint) : -1,
      "resident": read == 0 ? Int(info.ri_resident_size) : -1,
      "threads": threads,
    ]
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let host = Host()
Thread {
  while let line = readLine() {
    DispatchQueue.main.async { host.handle(line) }
  }
  exit(0)
}.start()
app.run()
