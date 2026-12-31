// Apart from look.ts, whose hooks the server layout may not load.
export const KEY = "vyom.look";
export const CHANGED = "vyom:look";

// Runs in the page's head, before anything is drawn, so a dark page never flashes white. It puts data-theme on <html>
// (globals.css and ThemeStyle go by it), and again when the device turns or the choice changes, here or in another tab.
export const LOOK_SCRIPT = `(function () {
  var night = window.matchMedia("(prefers-color-scheme: dark)");
  function show() {
    var look = null;
    try { look = localStorage.getItem("${KEY}"); } catch (e) {}
    document.documentElement.dataset.theme = look === "dark" || (look !== "light" && night.matches) ? "dark" : "light";
  }
  show();
  night.addEventListener("change", show);
  addEventListener("storage", show);
  addEventListener("${CHANGED}", show);
})();`;
