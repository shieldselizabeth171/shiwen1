export const THEME_STORAGE_KEY = "shiwen.theme";

export function storedTheme(storage) {
  try {
    const value = storage.getItem(THEME_STORAGE_KEY);
    if (value === "dark" || value === "light") return value;
  } catch {
    /* 读不到时保持浅色。 */
  }
  return "light";
}

export function persistTheme(storage, theme) {
  const next = theme === "dark" ? "dark" : "light";
  storage.setItem(THEME_STORAGE_KEY, next);
  return next;
}

export function applyTheme(root, theme) {
  const next = theme === "dark" ? "dark" : "light";
  root.setAttribute("data-theme", next);
  root.style.colorScheme = next;
  return next;
}

export function themeButtonState(theme) {
  if (theme === "dark") {
    return { text: "浅色", label: "切换到浅色", pressed: "true" };
  }
  return { text: "深色", label: "切换到深色", pressed: "false" };
}

export function mountThemeToggle(doc = document, storage = localStorage) {
  const nav = doc.querySelector(".nav-inner");
  if (!nav || nav.querySelector(".theme-toggle")) return null;
  const list = nav.querySelector("ul") || nav;
  const item = doc.createElement("li");
  item.className = "theme-item";
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "theme-toggle";
  button.id = "theme-toggle";
  function paint() {
    const theme = storedTheme(storage);
    applyTheme(doc.documentElement, theme);
    const state = themeButtonState(theme);
    button.textContent = state.text;
    button.setAttribute("aria-label", state.label);
    button.setAttribute("aria-pressed", state.pressed);
    button.title = state.label;
  }
  paint();
  button.addEventListener("click", () => {
    const next = storedTheme(storage) === "dark" ? "light" : "dark";
    try {
      persistTheme(storage, next);
    } catch {
      applyTheme(doc.documentElement, next);
    }
    paint();
  });
  item.append(button);
  list.append(item);
  return button;
}
