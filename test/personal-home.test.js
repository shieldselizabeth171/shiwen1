import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { parseHTML } from "linkedom";
import { HEALTH_TIMEOUT_MS, SAVE_SERVICE_UNREACHABLE } from "../js/api.js";

const origin = "http://127.0.0.1:8091/p.html";
const UNCONFIGURED =
  "自留文库的保存服务尚未配置。请管理员按仓库说明接上免费的保存服务，并把地址写进网站配置。配置完成前，无法登录已有文库，也无法创建可分享的文库。";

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

const { window, document } = parseHTML(
  '<!DOCTYPE html><html><head><title>自留文库 · 时文细读站</title></head><body><main id="main"><p>正在加载…</p></main></body></html>',
);
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLElement.prototype.focus = () => {};

const location = {
  href: origin,
  search: "",
  hash: "",
  reload() {},
};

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
  location.search = "";
  location.href = origin;
  window.SHIWEN_API_BASE = "https://shiwen-pages.example.workers.dev";
  document.getElementById("main").replaceChildren();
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

function mainText() {
  return document.getElementById("main").textContent;
}

const LIBRARY_ID = "11111111-1111-4111-8111-111111111111";
const LIBRARY_NAME = "小满的时文笔记";
const STORE_KEY = "shiwen.personal.v1";

function libraryRecord(names = { [LIBRARY_ID]: LIBRARY_NAME }, tokens = { [LIBRARY_ID]: "kept-secret" }) {
  return JSON.stringify({ tokens, names });
}

function seedLibrary() {
  const raw = libraryRecord();
  localStorage.setItem(STORE_KEY, raw);
  return raw;
}

function rememberedLink() {
  return document.querySelector("#remembered-libraries a");
}

let boot;
let loadOptional;

test.before(async () => {
  installDom();
  globalThis.SHIWEN_NO_BOOT = true;
  ({ boot, loadOptional } = await import("../js/personal.js"));
});

test.after(() => {
  try {
    mock.timers.reset();
  } catch {
    // Timers are only mocked in the timeout case.
  }
  delete globalThis.SHIWEN_NO_BOOT;
  delete globalThis.SHIWEN_OPTIONAL_LOADERS;
  restoreDom();
});

test("empty API base still says the service is not configured", async () => {
  installDom();
  window.SHIWEN_API_BASE = "";
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    return Promise.reject(new Error("should not fetch"));
  };
  await boot();
  const text = mainText();
  assert.equal(text.includes(UNCONFIGURED), true);
  assert.equal(document.title, "自留文库 · 时文细读站");
  assert.equal(text.includes("正在连接保存服务"), false);
  assert.equal(text.includes("尚未部署"), false);
  assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), false);
  assert.equal(document.querySelector("#login-form"), null);
  assert.equal(calls, 0);
});

test("home shows a waiting line before the health check returns", async () => {
  installDom();
  let release;
  let healthUrl = "";
  globalThis.fetch = (url) => {
    healthUrl = String(url);
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const pending = boot();
  const text = mainText();
  assert.equal(text.includes("正在加载"), false);
  assert.equal(text.includes("自留文库"), true);
  assert.equal(text.includes("公开目录中的赏析不受影响"), true);
  assert.equal(text.includes("正在连接保存服务"), true);
  assert.equal(document.querySelector("#save-service-status").getAttribute("role"), "status");
  assert.equal(document.querySelector("#login-form"), null);
  assert.equal(text.includes("尚未部署"), false);
  assert.equal(text.includes("尚未配置"), false);
  assert.equal(text.trim().length > 0, true);
  release(jsonResponse({ ok: true, grok: false }));
  await pending;
  assert.equal(healthUrl.endsWith("/v1/health"), true);
  assert.equal(document.querySelector("#save-service-status"), null);
  assert.ok(document.querySelector("#login-form"));
  assert.ok(document.querySelector("#create-form"));
  assert.equal(mainText().includes("正在连接保存服务"), false);
  assert.equal(mainText().includes("尚未部署"), false);
  assert.equal(mainText().includes(SAVE_SERVICE_UNREACHABLE), false);
});

test("a failed health check no longer mentions a missing deploy", async () => {
  installDom();
  globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  await boot();
  const text = mainText();
  assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), true);
  assert.equal(text.includes("当前网络"), true);
  assert.equal(text.includes("刷新"), true);
  assert.equal(text.includes("尚未部署"), false);
  assert.equal(text.includes("尚未配置"), false);
  assert.equal(text.includes("等待管理员完成配置"), false);
  assert.equal(text.includes("正在连接保存服务"), false);
  assert.equal(document.querySelector("h1").textContent, "自留文库");
  assert.equal(document.querySelector("#login-form"), null);
  assert.ok(document.querySelector(".msg"));
  assert.equal(mainText().includes("返回首页"), true);
});

test("health check gives up when the save service never answers", async () => {
  installDom();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let signal;
    globalThis.fetch = (_url, options = {}) =>
      new Promise((_resolve, reject) => {
        signal = options.signal;
        const fail = () => reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
        if (!signal) return;
        if (signal.aborted) fail();
        else signal.addEventListener("abort", fail, { once: true });
      });
    const pending = boot();
    assert.equal(mainText().includes("正在连接保存服务"), true);
    assert.equal(document.querySelector("#login-form"), null);
    mock.timers.tick(HEALTH_TIMEOUT_MS - 1);
    await Promise.resolve();
    assert.equal(mainText().includes("正在连接保存服务"), true);
    assert.equal(mainText().includes(SAVE_SERVICE_UNREACHABLE), false);
    assert.equal(signal.aborted, false);
    mock.timers.tick(1);
    await pending;
    assert.equal(signal.aborted, true);
    const text = mainText();
    assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), true);
    assert.equal(text.includes("尚未部署"), false);
    assert.equal(text.includes("尚未配置"), false);
    assert.equal(text.includes("正在连接保存服务"), false);
    assert.equal(document.querySelector("#save-service-status"), null);
  } finally {
    mock.timers.reset();
  }
});

test("login shows the same unreachable message when the save service cannot be reached", async () => {
  installDom();
  globalThis.fetch = (url) => {
    const target = String(url);
    if (target.endsWith("/v1/health")) return jsonResponse({ ok: true, grok: false });
    return Promise.reject(new TypeError("Failed to fetch"));
  };
  await boot();
  document.querySelector("#login-name").value = "小满的时文笔记";
  document.querySelector("#login-password").value = "secret1";
  document.querySelector("#login-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const text = document.querySelector("#login-form").textContent;
  assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), true);
  assert.equal(text.includes("尚未部署"), false);
  assert.equal(text.includes("尚未配置"), false);
  assert.equal(text.includes("等待管理员完成配置"), false);
  assert.equal(document.querySelector("#login-page").disabled, false);
  assert.equal(document.querySelector("#login-page").textContent, "登录");
});

test("remembered libraries stay visible when the API base is missing", async () => {
  installDom();
  const raw = seedLibrary();
  window.SHIWEN_API_BASE = "";
  globalThis.fetch = () => Promise.reject(new Error("should not fetch"));
  await boot();
  const text = mainText();
  assert.equal(text.includes(UNCONFIGURED), true);
  assert.ok(text.indexOf(UNCONFIGURED) < text.indexOf("本浏览器中已打开过的文库"));
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(rememberedLink().getAttribute("href"), `p.html?id=${encodeURIComponent(LIBRARY_ID)}`);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
  assert.equal(document.querySelector("#login-form"), null);
});

test("remembered libraries stay visible when health fails and while it is still waiting", async () => {
  installDom();
  const raw = seedLibrary();
  let rejectFetch;
  globalThis.fetch = () =>
    new Promise((_resolve, reject) => {
      rejectFetch = reject;
    });
  const pending = boot();
  const waiting = mainText();
  assert.equal(waiting.includes("正在连接保存服务"), true);
  assert.ok(waiting.indexOf("正在连接保存服务") < waiting.indexOf("本浏览器中已打开过的文库"));
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
  rejectFetch(new TypeError("Failed to fetch"));
  await pending;
  const text = mainText();
  assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), true);
  assert.ok(text.indexOf(SAVE_SERVICE_UNREACHABLE) < text.indexOf("本浏览器中已打开过的文库"));
  assert.equal(rememberedLink().getAttribute("href"), `p.html?id=${encodeURIComponent(LIBRARY_ID)}`);
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
  assert.equal(document.querySelector("#login-form"), null);
});

test("a healthy home still lists remembered libraries and does not rewrite the store", async () => {
  installDom();
  const raw = seedLibrary();
  globalThis.fetch = () => jsonResponse({ ok: true, grok: false });
  await boot();
  assert.ok(document.querySelector("#login-form"));
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
});

test("a missing or unreachable remembered library stays in the list", async () => {
  installDom();
  const raw = seedLibrary();
  location.search = `?id=${LIBRARY_ID}`;
  location.href = `${origin}?id=${LIBRARY_ID}`;
  globalThis.fetch = () =>
    jsonResponse({ ok: false, error: "未找到该页面。" }, 404);
  await boot();
  let text = mainText();
  assert.equal(text.includes("未找到该页面"), true);
  assert.equal(text.includes("没有从本浏览器已打开过的文库里删掉"), true);
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(rememberedLink().getAttribute("href"), `p.html?id=${encodeURIComponent(LIBRARY_ID)}`);
  assert.equal(localStorage.getItem(STORE_KEY), raw);

  globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  await boot();
  text = mainText();
  assert.equal(text.includes(SAVE_SERVICE_UNREACHABLE), true);
  assert.equal(text.includes("没有从本浏览器已打开过的文库里删掉"), true);
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
});

test("older library keys are merged into shiwen.personal.v1 without dropping current entries", async () => {
  installDom();
  const map = new Map();
  const storage = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
  };
  globalThis.localStorage = storage;
  storage.setItem("shiwen.personal", JSON.stringify({
    tokens: { legacy: "legacy-token", [LIBRARY_ID]: "should-not-win" },
    names: { legacy: "旧文库", [LIBRARY_ID]: "旧名称不应覆盖" },
  }));
  storage.setItem("shiwen.personal.v0", JSON.stringify({
    tokens: { older: "older-token" },
    names: { older: "更早的文库" },
  }));
  const current = libraryRecord();
  storage.setItem(STORE_KEY, current);
  storage.setItem("shiwen.theme", "dark");
  storage.setItem("shiwen.localAi.v1", "{\"model\":\"qwen2.5:7b\"}");
  window.SHIWEN_API_BASE = "";
  await boot();
  const data = JSON.parse(storage.getItem(STORE_KEY));
  assert.equal(data.names[LIBRARY_ID], LIBRARY_NAME);
  assert.equal(data.tokens[LIBRARY_ID], "kept-secret");
  assert.equal(data.names.legacy, "旧文库");
  assert.equal(data.tokens.legacy, "legacy-token");
  assert.equal(data.names.older, "更早的文库");
  assert.equal(data.tokens.older, "older-token");
  assert.equal(storage.getItem("shiwen.personal").includes("旧文库"), true);
  assert.equal(storage.getItem("shiwen.personal.v0").includes("更早的文库"), true);
  assert.equal(storage.getItem("shiwen.theme"), "dark");
  assert.equal(storage.getItem("shiwen.localAi.v1"), "{\"model\":\"qwen2.5:7b\"}");
  const names = [...document.querySelectorAll("#remembered-libraries a")].map((node) => node.textContent);
  assert.ok(names.includes(LIBRARY_NAME));
  assert.ok(names.includes("旧文库"));
  assert.ok(names.includes("更早的文库"));
});

test("a failure in an optional module does not block home or erase history", async () => {
  installDom();
  const raw = seedLibrary();
  globalThis.SHIWEN_OPTIONAL_LOADERS = {
    export: () => Promise.reject(new Error("export failed")),
    "local-ai": () => Promise.reject(new Error("local-ai failed")),
    ocr: () => Promise.reject(new Error("ocr failed")),
  };
  globalThis.fetch = () => jsonResponse({ ok: true, grok: false });
  await boot();
  assert.ok(document.querySelector("#login-form"));
  assert.ok(document.querySelector("#create-form"));
  assert.equal(rememberedLink().textContent, LIBRARY_NAME);
  assert.equal(mainText().includes("正在加载"), false);
  assert.equal(mainText().includes("没有完成加载"), false);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
  await assert.rejects(() => loadOptional("export"), /export failed/);
  await assert.rejects(() => loadOptional("local-ai"), /local-ai failed/);
  await assert.rejects(() => loadOptional("ocr"), /ocr failed/);
  assert.equal(localStorage.getItem(STORE_KEY), raw);
});

test("boot shows a Chinese error instead of staying on 正在加载", async () => {
  installDom();
  const raw = seedLibrary();
  const main = document.getElementById("main");
  main.remove();
  try {
    await boot();
    const text = document.body.textContent;
    assert.equal(text.includes("没有完成加载"), true);
    assert.equal(text.includes("没有被清掉"), true);
    assert.equal(text.includes("正在加载"), false);
    assert.equal(text.includes(LIBRARY_NAME), true);
    assert.equal(localStorage.getItem(STORE_KEY), raw);
  } finally {
    const created = document.getElementById("main");
    if (created && created !== main) created.remove();
    if (!main.parentNode) document.body.append(main);
  }
});

test("the home module does not statically import export, local AI, or OCR", () => {
  const source = readFileSync(new URL("../js/personal.js", import.meta.url), "utf8");
  const page = readFileSync(new URL("../p.html", import.meta.url), "utf8");
  assert.equal(source.includes('from "./export-doc.js"'), false);
  assert.equal(source.includes('from "./local-ai.js"'), false);
  assert.equal(source.includes('from "./ocr.js"'), false);
  assert.match(source, /import\("\.\/export-doc\.js"\)/);
  assert.match(source, /import\("\.\/local-ai\.js"\)/);
  assert.match(source, /import\("\.\/ocr\.js"\)/);
  assert.equal(source.includes("localStorage.clear"), false);
  assert.equal((source.match(/^\s+forget\(/gm) || []).length, 1);
  assert.match(page, /import\("\.\/js\/personal\.js"\)\.catch/);
  assert.match(page, /没有完成加载/);
  assert.equal(page.includes('<script type="module" src="js/personal.js">'), false);
});
