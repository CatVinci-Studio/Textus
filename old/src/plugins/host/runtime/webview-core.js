// A webview's runtime, first part (webview-runtime.ts joins the parts inside
// one function): the link to the window, the page's log and its menu.

var app = null;
var receivers = new Set();
var held = [];
// Messages kept for a page that has no receiver yet.
var HELD = 50;
var state = null;
var visibility = new Set();
var exporter = null;

// The page with everything it loads (its chart library) in, so a
// picture asked for at once is not asked of a page still loading.
var loaded = new Promise(function (resolve) {
  if (document.readyState === "complete") resolve();
  else window.addEventListener("load", resolve, { once: true });
});

// The window's endpoint once it is handed over (webview-api.js): what the
// page sends before then waits for it, in order.
var onConnected = null;
var connected = new Promise(function (resolve) {
  onConnected = resolve;
});
var queued = 0;
// At once when connected and nothing waits before it: a page going away
// (its pagehide's last save) runs no promise callbacks after it.
function send(method, params) {
  if (app && !queued) {
    app.notify(method, params);
    return;
  }
  queued++;
  connected.then(function (link) {
    queued--;
    link.notify(method, params);
  });
}
// The page's input the window acts on, by kind (views/frame-input.ts).
function input(kind, params) {
  params.kind = kind;
  send("input", params);
}
function call(method, params) {
  return connected.then(function (link) {
    return link.call(method, params);
  });
}

// The page's errors and console warnings go to the plugin's log, where
// its author looks (Settings › the plugin), not only to a devtools.
function logged(level, parts) {
  var text = Array.prototype.map
    .call(parts, function (part) {
      if (part instanceof Error) return part.stack || part.message;
      if (typeof part === "string") return part;
      try {
        return JSON.stringify(part);
      } catch {
        return String(part);
      }
    })
    .join(" ");
  send("log", { level: level, message: text.slice(0, 2000) });
}
["error", "warn"].forEach(function (level) {
  var own = console[level];
  console[level] = function () {
    logged(level, arguments);
    return own.apply(console, arguments);
  };
});
window.addEventListener("error", function (event) {
  logged("error", [event.error || event.message]);
});
window.addEventListener("unhandledrejection", function (event) {
  logged("error", [event.reason]);
});

// A press or Escape in the page closes the app's menu over it: the
// window can't see them, the page's events stay in its frame.
var menuOpen = false;
function closeMenu(event) {
  if (!menuOpen) return;
  if (event.type === "keydown" && event.key !== "Escape") return;
  menuOpen = false;
  input("menuClose", {});
}
window.addEventListener("pointerdown", closeMenu, true);
// A finger's press, which the window can't see either: a block shows its
// tools then (pressed-blocks.ts).
window.addEventListener(
  "pointerdown",
  function (event) {
    if (event.pointerType !== "mouse") input("pressed", {});
  },
  true,
);
window.addEventListener("keydown", closeMenu, true);
