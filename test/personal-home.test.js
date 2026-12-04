import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { parseHTML } from "linkedom";
import { HEALTH_TIMEOUT_MS, SAVE_SERVICE_UNREACHABLE } from "../js/api.js";

const origin = "http://127.0.0.1:8091/p.html";
const UNCONFIGURED =
  "自留文库的保存服务尚未配置。请管理员按仓库说明部署免费的 Cloudflare Worker，并将地址写入 js/config.js。配置完成前，无法登录已有文库，也无法创建可分享的文库。";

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

let boot;

test.before(async () => {
  installDom();
  globalThis.SHIWEN_NO_BOOT = true;
  ({ boot } = await import("../js/personal.js"));
});

test.after(() => {
  try {
    mock.timers.reset();
  } catch {
    // Timers are only mocked in the timeout case.
  }
  delete globalThis.SHIWEN_NO_BOOT;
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
