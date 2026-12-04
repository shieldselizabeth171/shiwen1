const SHOW_AFTER = 320;

export function mountBackToTop(doc = document, win = window) {
  if (!doc.body || doc.querySelector(".to-top")) return doc.querySelector(".to-top");
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "to-top";
  button.id = "to-top";
  button.textContent = "回到顶部";
  button.setAttribute("aria-label", "回到顶部");
  button.hidden = true;

  function scrolled() {
    return win.scrollY || doc.documentElement.scrollTop || doc.body.scrollTop || 0;
  }

  function update() {
    button.hidden = scrolled() < SHOW_AFTER;
  }

  button.addEventListener("click", () => {
    const reduce = win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof win.scrollTo === "function") {
      win.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    }
    const main = doc.getElementById("main");
    if (main && typeof main.focus === "function") {
      if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
      try {
        main.focus({ preventScroll: true });
      } catch {
        main.focus();
      }
    }
  });

  if (typeof win.addEventListener === "function") win.addEventListener("scroll", update, { passive: true });
  doc.body.append(button);
  update();
  return button;
}
