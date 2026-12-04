import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parseHTML } from "linkedom";
import { mountBackToTop } from "../js/to-top.js";
import { applyTheme, mountThemeToggle, persistTheme, storedTheme, THEME_STORAGE_KEY } from "../js/theme.js";

const root = new URL("../", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function htmlFiles(dir = new URL("../", import.meta.url), prefix = "") {
  const found = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "worker" || name === "js") continue;
    const path = join(dir.pathname, name);
    if (statSync(path).isDirectory()) found.push(...htmlFiles(new URL(`${name}/`, dir), `${prefix}${name}/`));
    else if (name.endsWith(".html")) found.push(`${prefix}${name}`);
  }
  return found;
}

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("theme defaults to light and does not follow the system or the library key", () => {
  assert.equal(THEME_STORAGE_KEY, "shiwen.theme");
  assert.notEqual(THEME_STORAGE_KEY, "shiwen.personal.v1");
  const storage = memoryStorage({ "shiwen.personal.v1": "{\"tokens\":{}}" });
  assert.equal(storedTheme(storage), "light");
  assert.equal(storedTheme(memoryStorage({ "shiwen.theme": "dark" })), "dark");
  assert.equal(storedTheme(memoryStorage({ "shiwen.theme": "blue" })), "light");
  const rootNode = { setAttribute() {}, style: {} };
  applyTheme(rootNode, "dark");
  assert.equal(rootNode.style.colorScheme, "dark");
  persistTheme(storage, "dark");
  assert.equal(storage.getItem("shiwen.personal.v1"), "{\"tokens\":{}}");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");
  const boot = read("js/theme-boot.js");
  const css = read("css/style.css");
  assert.match(boot, /shiwen\.theme/);
  assert.equal(boot.includes("prefers-color-scheme"), false);
  assert.equal(boot.includes("shiwen.personal"), false);
  assert.equal(css.includes("prefers-color-scheme"), false);
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css.slice(css.indexOf("@media print")), /reading-actions-top/);
});

test("the toggle is mounted from the nav and only persists after a choice", () => {
  const { document } = parseHTML(
    '<!DOCTYPE html><html><body><nav class="site-nav"><div class="nav-inner"><a class="brand" href="index.html">时文细读站</a><ul><li><a href="index.html">目录</a></li></ul></div></nav></body></html>',
  );
  const storage = memoryStorage();
  const button = mountThemeToggle(document, storage);
  assert.equal(button.textContent, "深色");
  assert.equal(button.getAttribute("aria-label"), "切换到深色");
  assert.equal(document.documentElement.getAttribute("data-theme"), "light");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), null);
  button.click();
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(button.textContent, "浅色");
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");
  button.click();
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "light");
  assert.equal(mountThemeToggle(document, storage), null);
});

test("every page boots the same theme script", () => {
  const files = htmlFiles();
  assert.ok(files.includes("index.html"));
  assert.ok(files.includes("p.html"));
  assert.ok(files.includes("essays/kewen.html"));
  assert.ok(files.includes("hedu/20261202.html"));
  for (const name of files) {
    const html = read(name);
    const prefix = name.includes("/") ? "../" : "";
    assert.match(html, new RegExp(`<script src="${prefix}js/theme-boot.js"><\\/script>`));
    assert.match(html, new RegExp(`<script type="module" src="${prefix}js/site.js"><\\/script>`));
    assert.equal(html.includes("prefers-color-scheme"), false);
  }
  const css = read("css/style.css");
  const print = css.slice(css.lastIndexOf("@media print"));
  assert.match(print, /\.to-top/);
  assert.match(css, /\.library-intro a \{[^}]*nowrap/);
});

test("back to top stays hidden until the page is scrolled", () => {
  const { document } = parseHTML("<!DOCTYPE html><html><body><main id=\"main\"></main></body></html>");
  const scrolls = [];
  let y = 0;
  let reduce = false;
  let onScroll = () => {};
  const win = {
    get scrollY() {
      return y;
    },
    scrollTo(options) {
      scrolls.push(options);
    },
    matchMedia: () => ({ matches: reduce }),
    addEventListener(type, fn) {
      if (type === "scroll") onScroll = fn;
    },
  };
  const button = mountBackToTop(document, win);
  assert.equal(button.hidden, true);
  assert.equal(button.getAttribute("aria-label"), "回到顶部");
  assert.equal(button.textContent, "回到顶部");
  y = 400;
  onScroll();
  assert.equal(button.hidden, false);
  button.click();
  assert.deepEqual(scrolls[0], { top: 0, behavior: "smooth" });
  reduce = true;
  button.click();
  assert.equal(scrolls[1].behavior, "auto");
  y = 0;
  onScroll();
  assert.equal(button.hidden, true);
});
