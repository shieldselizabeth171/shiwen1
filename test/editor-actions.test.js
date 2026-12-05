import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";

const pageId = "11111111-1111-4111-8111-111111111111";
const entryId = "22222222-2222-4222-8222-222222222222";
const origin = "http://127.0.0.1:8091/p.html";

function memoryStorage() {
  const map = new Map();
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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sampleEntry() {
  return {
    id: entryId,
    title: "已保存的标题",
    badge: "own",
    compiledAt: "2026-12-03",
    groupLabel: "",
    core: "已经写在页面上的核心观点。",
    points: "",
    quotes: "",
    writingTips: "",
    howToUse: "",
    body: "正文留在这一则里。",
    source: { media: "", date: "", author: "", url: "", note: "" },
    deep: {},
    createdAt: "2026-12-03T00:00:00.000Z",
    updatedAt: "2026-12-03T00:00:00.000Z",
  };
}

let canEdit = true;

function pagePayload() {
  return {
    ok: true,
    page: {
      id: pageId,
      name: "小满的私人笔记",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
      canEdit,
      tokenStatus: canEdit ? "ok" : "absent",
      entries: [sampleEntry()],
    },
  };
}

const { window, document } = parseHTML("<!DOCTYPE html><html><body><main id=\"main\"></main></body></html>");
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLElement.prototype.focus = () => {};
Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
  configurable: true,
  get() {
    const options = [...this.querySelectorAll("option")];
    const selected = options.find((option) => option.hasAttribute("selected"));
    const option = selected || options[0];
    return option ? option.getAttribute("value") || "" : "";
  },
  set(next) {
    for (const option of this.querySelectorAll("option")) {
      if ((option.getAttribute("value") || "") === next) option.setAttribute("selected", "");
      else option.removeAttribute("selected");
    }
  },
});
const FOLLOWING = 4;

const location = {
  href: `${origin}?id=${pageId}&new=1`,
  search: `?id=${pageId}&new=1`,
  hash: "",
  reload() {},
};

function setPageUrl(search) {
  location.search = search;
  location.href = origin + search;
}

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

function installDom() {
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.location = location;
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  globalThis.localStorage.setItem(
    "shiwen.personal.v1",
    JSON.stringify({ tokens: { [pageId]: "test-token" }, names: { [pageId]: "小满的私人笔记" } }),
  );
  window.SHIWEN_API_BASE = "http://127.0.0.1:8787";
}

function restoreDom() {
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

const calls = [];
function installFetch() {
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push(`${method} ${target}`);
    if (target.endsWith("/v1/health")) return jsonResponse({ ok: true, grok: false });
    if (method === "GET" && target.includes(`/v1/pages/${pageId}`)) return jsonResponse(pagePayload());
    if (method === "POST" && target.includes("/entries")) {
      return jsonResponse({ ok: false, error: "保存未成功。" }, 400);
    }
    if (method === "DELETE" && target.includes("/entries/")) {
      return jsonResponse({ ok: false, error: "删除未成功。" }, 400);
    }
    return jsonResponse({ ok: false, error: "未预期的请求。" }, 500);
  };
}

function saveButtons(form) {
  return [...form.querySelectorAll(".entry-save")];
}

function barText(button) {
  const bar = button.closest(".entry-actions");
  const cancel = bar.querySelector("a");
  return { save: button.textContent, cancel: cancel.textContent, href: cancel.getAttribute("href") };
}

test("draft and edit views share one save path at the top and bottom", async () => {
  installDom();
  installFetch();
  globalThis.SHIWEN_NO_BOOT = true;
  try {
  const { boot } = await import("../js/personal.js");
  await boot();
  const pasted = `私人测试标题甲乙丙

核心观点
句子没变，被撑开的是阅历。

叙述要点
1. 翻拍让旧句子重新开口。
2. 理解有自己的时刻表。
`;

  const paste = document.querySelector("#paste-text");
  assert.ok(paste, "new-entry page did not render");
  assert.equal(document.querySelector("#composer").hidden, true);

  paste.value = pasted;
  document.querySelector("#use-paste").click();

  const form = document.querySelector("#entry-form");
  assert.equal(document.querySelector("#composer").hidden, false);
  const buttons = saveButtons(form);
  assert.equal(buttons.length, 2);
  assert.equal(document.querySelectorAll("#save-entry").length, 1);
  assert.equal(form.querySelector("#save-entry"), buttons[1]);
  for (const button of buttons) {
    assert.equal(button.type, "submit");
    const shown = barText(button);
    assert.equal(shown.save, "保存到本页");
    assert.equal(shown.cancel, "取消");
    assert.equal(shown.href, `p.html?id=${encodeURIComponent(pageId)}`);
  }
  const topBar = form.querySelector(".actions-top");
  const title = form.querySelector("[name=title]");
  const bottomBar = form.querySelector("#save-entry").closest(".entry-actions");
  const titleField = title.closest(".field");
  assert.equal(topBar.contains(buttons[0]), true);
  assert.ok(topBar.compareDocumentPosition(title) & FOLLOWING);
  assert.ok(titleField.compareDocumentPosition(bottomBar) & FOLLOWING);
  assert.equal(form.querySelector("#delete-entry"), null);
  assert.equal(buttons[0].closest("form"), form);
  assert.equal(buttons[1].closest("form"), form);

  title.value = "";
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(document.querySelector("#form-error").textContent, "请先填写标题。");
  assert.equal(document.querySelector("#form-error-top").textContent, "请先填写标题。");
  assert.equal(document.querySelector("#form-error").querySelector("[role=alert]") != null, true);
  assert.equal(document.querySelector("#form-error-top").querySelector("[role=alert]"), null);
  assert.equal(buttons.every((button) => button.disabled), false);

  title.value = "私人测试标题甲乙丙";
  const beforeSave = calls.length;
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(buttons.every((button) => button.disabled && button.textContent === "正在保存…"), true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, beforeSave + 1);
  assert.match(calls.at(-1), /POST/);
  assert.equal(document.querySelector("#form-error").textContent, "保存未成功。");
  assert.equal(document.querySelector("#form-error-top").textContent, "保存未成功。");
  assert.equal(buttons.every((button) => !button.disabled && button.textContent === "保存到本页"), true);

  setPageUrl(`?id=${pageId}&e=${entryId}&edit=1`);
  await boot();
  const editor = document.querySelector("#entry-form");
  assert.equal(document.querySelector("#paste-text"), null);
  const editing = saveButtons(editor);
  assert.equal(editing.length, 2);
  for (const button of editing) {
    const shown = barText(button);
    assert.equal(shown.save, "保存修改");
    assert.equal(shown.cancel, "取消");
    assert.equal(shown.href, `p.html?id=${encodeURIComponent(pageId)}`);
  }
  assert.equal(editor.querySelector("#save-entry"), editing[1]);
  assert.equal(editor.querySelector(".actions-top").compareDocumentPosition(editor.querySelector("[name=title]").closest(".field")) & FOLLOWING, FOLLOWING);
  assert.equal(editor.querySelector("[name=body]").value, "正文留在这一则里。");
  } finally {
    delete globalThis.SHIWEN_NO_BOOT;
    restoreDom();
  }
});

test("print css hides the reading view top action bar", () => {
  const css = readFileSync(new URL("../css/style.css", import.meta.url), "utf8");
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print, /\.personal \.reading-actions-top/);
  assert.equal(print.includes("entry-delete-top"), false);
});

test("the creator toolbar stays two rows on desktop as well as tablet", () => {
  const css = readFileSync(new URL("../css/style.css", import.meta.url), "utf8");
  assert.match(css, /@media \(min-width: 450px\) \{\s*\.personal \.actions:has\(> \.owner-bar > \.rename\) > \.owner-bar \{\s*display: contents;/);
  assert.equal(css.includes("max-width: 1279px"), false);
});

function readingBars() {
  return [...document.querySelectorAll(".pager")];
}

function barSnapshot(bar) {
  return [...bar.children].map((node) => ({
    tag: node.tagName,
    text: node.textContent,
    href: node.getAttribute("href"),
  }));
}

test("reading view repeats the full action bar at the top and bottom", async () => {
  canEdit = true;
  installDom();
  installFetch();
  globalThis.SHIWEN_NO_BOOT = true;
  let allowDelete = false;
  let confirmMessage = "";
  window.confirm = (text) => {
    confirmMessage = String(text);
    return allowDelete;
  };
  try {
    const { boot } = await import("../js/personal.js");
    setPageUrl(`?id=${pageId}&e=${entryId}`);
    await boot();
    const view = document.querySelector("#entry-view");
    const buttons = [...document.querySelectorAll(".delete-entry")];
    const ownerActions = [
      { tag: "BUTTON", text: "复制本则链接", href: null },
      { tag: "A", text: "返回本页", href: `p.html?id=${encodeURIComponent(pageId)}` },
      { tag: "A", text: "返回首页", href: "index.html" },
      { tag: "A", text: "修改", href: `p.html?id=${encodeURIComponent(pageId)}&e=${encodeURIComponent(entryId)}&edit=1` },
      { tag: "BUTTON", text: "删除本则", href: null },
    ];
    assert.ok(view);
    assert.equal(buttons.length, 2);
    assert.equal(document.querySelectorAll("#delete-entry").length, 1);
    assert.equal(document.querySelector("#delete-entry"), buttons[1]);
    assert.equal(buttons[1].closest(".pager") != null, true);
    const bars = readingBars();
    assert.equal(bars.length, 2);
    const topBar = document.querySelector(".reading-actions-top");
    const bottomBar = bars[1];
    assert.equal(topBar, bars[0]);
    assert.equal(topBar.classList.contains("pager"), true);
    assert.equal(bottomBar.classList.contains("reading-actions-top"), false);
    assert.equal(document.querySelector(".entry-delete-top"), null);
    assert.equal(topBar.contains(buttons[0]), true);
    assert.equal(bottomBar.contains(buttons[1]), true);
    assert.deepEqual(barSnapshot(topBar), ownerActions);
    assert.deepEqual(barSnapshot(bottomBar), ownerActions);
    assert.equal(topBar.compareDocumentPosition(view) & FOLLOWING, FOLLOWING);
    assert.equal(view.compareDocumentPosition(bottomBar) & FOLLOWING, FOLLOWING);
    assert.equal(document.querySelector("#entry-form"), null);

    const before = calls.length;
    buttons[0].click();
    buttons[1].click();
    assert.equal(confirmMessage, "确定删除本则赏析？删除后无法恢复。");
    assert.equal(calls.length, before);
    assert.equal(buttons.every((button) => button.disabled), false);

    allowDelete = true;
    buttons[0].click();
    assert.equal(buttons.every((button) => button.disabled), true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.filter((call) => call.startsWith("DELETE")).length, 1);
    assert.equal(document.body.textContent.includes("删除未成功。"), true);
    assert.equal(buttons.every((button) => !button.disabled && button.textContent === "删除本则"), true);

    buttons[1].click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.filter((call) => call.startsWith("DELETE")).length, 2);

    setPageUrl(`?id=${pageId}&e=${entryId}&edit=1`);
    await boot();
    assert.equal(document.querySelectorAll(".delete-entry").length, 0);
    assert.equal(document.querySelector(".reading-actions-top"), null);
    assert.ok(document.querySelector("#entry-form"));
    assert.equal(document.querySelector("#entry-form").querySelector(".actions-top") != null, true);

    canEdit = false;
    setPageUrl(`?id=${pageId}&e=${entryId}`);
    await boot();
    assert.ok(document.querySelector("#entry-view"));
    assert.equal(document.querySelectorAll(".delete-entry").length, 0);
    assert.equal(document.querySelector("#delete-entry"), null);
    const guestBars = readingBars();
    const guestActions = [
      { tag: "BUTTON", text: "复制本则链接", href: null },
      { tag: "A", text: "返回本页", href: `p.html?id=${encodeURIComponent(pageId)}` },
      { tag: "A", text: "返回首页", href: "index.html" },
    ];
    assert.equal(guestBars.length, 2);
    assert.equal(guestBars[0].classList.contains("reading-actions-top"), true);
    assert.equal(guestBars[1].classList.contains("reading-actions-top"), false);
    assert.deepEqual(barSnapshot(guestBars[0]), guestActions);
    assert.deepEqual(barSnapshot(guestBars[1]), guestActions);
    assert.equal(guestBars[0].textContent.includes("修改"), false);
    assert.equal(guestBars[1].textContent.includes("删除"), false);
  } finally {
    canEdit = true;
    delete window.confirm;
    delete globalThis.SHIWEN_NO_BOOT;
    restoreDom();
  }
});
