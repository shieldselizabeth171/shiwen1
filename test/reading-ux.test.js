import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";
import { mountReadingUx } from "../js/reading-ux.js";

test("reading progress bar scales with scroll and toggles navbar scrolled state", () => {
  const { document } = parseHTML(
    '<!DOCTYPE html><html><body><nav class="site-nav"><div class="nav-inner"></div></nav><main id="main"></main></body></html>',
  );
  let y = 0;
  let onScroll = () => {};
  Object.defineProperty(document.documentElement, "scrollHeight", { get: () => 2000, configurable: true });
  Object.defineProperty(document.documentElement, "clientHeight", { get: () => 800, configurable: true });
  const win = {
    get scrollY() {
      return y;
    },
    innerHeight: 800,
    addEventListener(type, fn) {
      if (type === "scroll") onScroll = fn;
    },
  };

  const bar = mountReadingUx(document, win);
  const nav = document.querySelector(".site-nav");
  assert.ok(bar);
  assert.equal(bar.getAttribute("aria-hidden"), "true");
  assert.equal(bar.style.opacity, "0");
  assert.equal(nav.classList.contains("scrolled"), false);

  y = 600;
  onScroll();
  assert.equal(nav.classList.contains("scrolled"), true);
  assert.equal(bar.style.opacity, "1");
  assert.equal(bar.style.transform, "scaleX(0.5000)");

  y = 1200;
  onScroll();
  assert.equal(bar.style.transform, "scaleX(1.0000)");

  y = 0;
  onScroll();
  assert.equal(nav.classList.contains("scrolled"), false);
  assert.equal(bar.style.opacity, "0");
});

test("Apple futuristic CSS keeps print rules, dark theme hook, and no prefers-color-scheme", () => {
  const css = readFileSync(new URL("../css/style.css", import.meta.url), "utf8");
  assert.equal(css.includes("prefers-color-scheme"), false);
  assert.match(css, /backdrop-filter:\s*saturate\(180%\)\s*blur\(/);
  assert.match(css, /html\[data-theme="dark"\]/);
  const print = css.slice(css.lastIndexOf("@media print"));
  assert.match(print, /\.read-progress/);
  assert.match(print, /\.to-top/);
  assert.match(print, /\.personal \.reading-actions-top/);
});
