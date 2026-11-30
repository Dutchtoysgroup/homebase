// Brug naar de web-app: window.homebaseDesktop, zoals desktop/src/preload.ts in de Electron-app. Draait alleen op
// Homebase zelf (__HOST__); andere pagina's in het venster krijgen niets. De Rust-kant controleert het adres ook.
// De web-app gebruikt het type uit src/lib/desktop-client.ts; functies die deze testversie niet heeft, laten we weg,
// dan valt de web-app vanzelf terug.
(function () {
  if (location.host !== "__HOST__" || window.homebaseDesktop) return;
  var internals = window.__TAURI_INTERNALS__;
  if (!internals) return;
  var invoke = function (cmd, args) { return internals.invoke(cmd, args || {}); };

  var listeners = { update: [], notifications: [] };
  // De app roept dit aan (webview.eval) om de web-app iets te laten weten.
  Object.defineProperty(window, "__homebaseEmit", {
    value: function (kind, payload) {
      (listeners[kind] || []).slice().forEach(function (cb) { try { cb(payload); } catch (e) { /* niet onze fout */ } });
    },
  });
  function on(kind, cb) {
    listeners[kind].push(cb);
    return function () { listeners[kind] = listeners[kind].filter(function (x) { return x !== cb; }); };
  }

  var ua = navigator.userAgent.match(/HomebaseDesktop\/([\d.]+) \((\w+)\)/);
  window.homebaseDesktop = Object.freeze({
    version: ua ? ua[1] : "",
    platform: ua ? ua[2] : "",
    getUpdateState: function () { return invoke("update_state"); },
    checkForUpdates: function () { return invoke("update_state"); },
    installUpdate: function () { return invoke("update_state"); },
    onUpdate: function (cb) { return on("update", cb); },
    refreshNotifications: function () { invoke("notifications_refresh").catch(function () {}); },
    onNotifications: function (cb) {
      return on("notifications", function (n) { cb({ unread: Number(n && n.unread) || 0 }); });
    },
    openWindow: function (path) { invoke("open_window", { path: String(path) }).catch(function () {}); },
    loginInBrowser: function () { return invoke("login_in_browser"); },
    setUpdateReminder: function () { /* deze testversie werkt zichzelf niet bij */ },
  });

  // macOS: de titelbalk is verborgen (de verkeerslichten staan in de pagina). De web-app markeert met
  // -webkit-app-region waar je het venster kunt slepen, maar dat kent WebKit niet. Daarom hier: de bovenste 40 pixels,
  // de topbalk en de mobiele balk slepen het venster, behalve knoppen, links en velden. Dubbelklikken zoomt.
  if (ua && ua[2] === "darwin") {
    var interactive = "a, button, input, select, textarea, form, label, [role=button], [role=menuitem], [contenteditable], [tabindex]";
    var isDragArea = function (e) {
      if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest(interactive)) return false;
      return e.clientY < 40 || !!e.target.closest(".topbar, .mobile-bar");
    };
    document.addEventListener("mousedown", function (e) {
      if (!isDragArea(e)) return;
      e.preventDefault();
      invoke(e.detail === 2 ? "toggle_maximize" : "start_drag").catch(function () {});
    }, true);
  }
})();
