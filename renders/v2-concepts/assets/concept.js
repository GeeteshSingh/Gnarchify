/* Shared behaviour for the V2 concept pages: theme from query, lens aperture states. */
(function () {
  const params = new URLSearchParams(location.search);
  const theme = params.get("theme");
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;

  window.LiveLensConcept = {
    surfaceName: document.body.dataset.surface || "concept",
    setLens(state, title, body, action) {
      const dock = document.querySelector(".lens-dock");
      if (!dock) return;
      const aperture = dock.querySelector(".aperture");
      if (aperture) aperture.dataset.state = state;
      const word = dock.querySelector(".stateword");
      if (word) word.textContent = state;
      const t = dock.querySelector(".lens-title");
      if (t) t.textContent = title || "";
      const p = dock.querySelector(".lens-body");
      if (p) p.textContent = body || "";
      const live = dock.querySelector("[role=status]");
      if (live) live.textContent = (title || "") + ". " + (body || "");
      const btn = dock.querySelector(".lens-action");
      if (btn) {
        if (action) { btn.hidden = false; btn.textContent = action.label; btn.onclick = action.onClick; }
        else btn.hidden = true;
      }
    }
  };
})();
