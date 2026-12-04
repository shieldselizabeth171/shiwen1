import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { assertReviewedText, assessRecognition, imageKind, ocrRuntime, tidyOcrText } from "../js/ocr.js";

test("poor recognition is named and cannot be treated as the full article", () => {
  assert.equal(imageKind({ name: "a.PNG", type: "" }), "common");
  assert.equal(imageKind({ name: "a.heic", type: "" }), "heic");
  assert.equal(imageKind({ name: "a.pdf", type: "application/pdf" }), "");
  const poor = assessRecognition("abc 123", 20);
  assert.equal(poor.ok, false);
  assert.match(poor.message, /不能当成全文|不像一篇完整文章|信心较低/);
  assert.throws(() => assertReviewedText("只有几个字"), /不能当成全文|不像一篇完整文章/);
  assert.equal(tidyOcrText('他说"账要算完"。\n\n下一句另起一段。'), "他说「账要算完」。\n\n下一句另起一段。");
  const ok = assessRecognition("账要算完，手艺要守住。把日子过成可以回看的句子，批评要换成做法，结尾停在手上，不能把残句当成全文。", 80);
  assert.equal(ok.ok, true);
  assert.match(ok.message, /不会自动调用北辰/);
});

test("a photo is reviewed before it can be saved, and 北辰 is not started", async () => {
  const { window, document } = parseHTML('<!DOCTYPE html><html><body><main id="main"></main></body></html>');
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.focus = () => {};
  Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
    configurable: true,
    get() {
      const options = [...this.querySelectorAll("option")];
      const selected = options.find((option) => option.hasAttribute("selected")) || options[0];
      return selected ? selected.getAttribute("value") || "" : "";
    },
    set(next) {
      for (const option of this.querySelectorAll("option")) {
        if ((option.getAttribute("value") || "") === next) option.setAttribute("selected", "");
        else option.removeAttribute("selected");
      }
    },
  });
  const pageId = "11111111-1111-4111-8111-111111111111";
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Event: globalThis.Event,
    location: globalThis.location,
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
  };
  const map = new Map([["shiwen.personal.v1", JSON.stringify({ tokens: { [pageId]: "test-token" }, names: {} })]]);
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.localStorage = storage;
  globalThis.sessionStorage = storage;
  globalThis.location = {
    href: `http://127.0.0.1:8091/p.html?id=${pageId}&new=1`,
    search: `?id=${pageId}&new=1`,
    hash: "",
    protocol: "http:",
  };
  window.SHIWEN_API_BASE = "http://127.0.0.1:8787";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push(`${options.method || "GET"} ${url}`);
    if (String(url).endsWith("/v1/health")) {
      return new Response(JSON.stringify({ ok: true, grok: true }), { headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      ok: true,
      page: { id: pageId, name: "小满的私人笔记", canEdit: true, tokenStatus: "ok", entries: [] },
    }), { headers: { "content-type": "application/json" } });
  };
  const original = ocrRuntime.recognize;
  ocrRuntime.recognize = async () => ({ text: "只认出一行残字", confidence: 12 });
  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const { boot } = await import("../js/personal.js");
    await boot();
    assert.equal(document.querySelector("#photo-pick").textContent, "选择图片");
    assert.equal(document.querySelector("#photo-input").classList.contains("file-native"), true);
    document.querySelector("#tab-photo").click();
    assert.equal(document.querySelector("#panel-photo").hidden, false);
    assert.equal(document.querySelector("#photo-review").hidden, true);
    assert.equal(document.querySelector("#composer").hidden, true);
    const input = document.querySelector("#photo-input");
    const file = new File(["img"], "page.png", { type: "image/png" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(document.querySelector("#photo-review").hidden, false);
    assert.match(document.querySelector("#photo-text").value, /残字/);
    assert.match(document.querySelector("#photo-status").textContent, /不能当成全文|信心较低|不像一篇/);
    assert.equal(document.querySelector("#composer").hidden, true);
    document.querySelector("#photo-use").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(document.querySelector("#composer").hidden, true);
    assert.equal(calls.some((call) => call.includes("/v1/appreciate")), false);
    document.querySelector("#photo-text").value = `截图标题

核心观点
句子没变，被撑开的是阅历。这句话要单独出现在核心观点里。

叙述要点
1. 翻拍让旧句子重新开口。
2. 理解有自己的时刻表，不能提前折算。
`;
    document.querySelector("#photo-use").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(document.querySelector("#composer").hidden, false);
    assert.match(document.querySelector("[name=core]").value, /被撑开的是阅历/);
    assert.match(document.querySelector("[name=points]").value, /时刻表/);
    assert.equal(calls.some((call) => call.includes("/v1/appreciate") || call.includes("grok")), false);
  } finally {
    ocrRuntime.recognize = original;
    delete globalThis.SHIWEN_NO_BOOT;
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    globalThis.Event = previous.Event;
    globalThis.location = previous.location;
    globalThis.localStorage = previous.localStorage;
    globalThis.sessionStorage = previous.sessionStorage;
    globalThis.fetch = previous.fetch;
  }
});
