import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import {
  callLocalModel,
  DEFAULT_LOCAL_BASE,
  endpointUrl,
  isHandheld,
  LOCAL_AI_STORAGE_KEY,
  localDeviceHint,
  localFailureMessage,
  parseLocalReply,
  promptForCopy,
  readLocalAiSettings,
  writeLocalAiSettings,
} from "../js/local-ai.js";
import { FUXING_CHOICE_HINT } from "../js/owner-catalog.js";

test("local settings stay in their own key and the prompt uses the fixed exam pool", () => {
  const map = new Map([["shiwen.personal.v1", "{\"tokens\":{\"a\":1}}"]]);
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
  assert.notEqual(LOCAL_AI_STORAGE_KEY, "shiwen.personal.v1");
  writeLocalAiSettings(storage, { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen", apiKey: "local-secret" });
  assert.equal(storage.getItem("shiwen.personal.v1"), "{\"tokens\":{\"a\":1}}");
  assert.equal(readLocalAiSettings(storage).apiKey, "local-secret");
  assert.equal(endpointUrl("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(endpointUrl("http://127.0.0.1:1234/v1/chat/completions"), "http://127.0.0.1:1234/v1/chat/completions");
  const prompt = promptForCopy("账要算完，手艺要守住。这句要出现在提示词里。", "手上的活");
  assert.match(prompt, /做规划与下功夫/);
  assert.match(prompt, /不要编造没列出的题/);
  assert.match(prompt, /核心观点/);
  assert.match(prompt, /手上的活/);
  assert.equal(prompt.includes("local-secret"), false);
  assert.equal(prompt.includes("127.0.0.1"), false);
  assert.equal(readLocalAiSettings({ getItem: () => null }).baseUrl, DEFAULT_LOCAL_BASE);
  assert.match(localDeviceHint(true), /手机和平板/);
  assert.match(localDeviceHint(true), /辅星/);
  assert.equal(localDeviceHint(false).includes("127.0.0.1"), false);
  assert.equal(localFailureMessage(new TypeError("Failed to fetch"), { handheld: false, securePage: true, baseUrl: "http://127.0.0.1:11434/v1" }).includes("跨域"), false);
  assert.match(localFailureMessage(new TypeError("Failed to fetch"), { handheld: false, securePage: true, baseUrl: "http://127.0.0.1:11434/v1" }), /辅星/);
  assert.match(localFailureMessage(new TypeError("Failed to fetch"), { handheld: true, securePage: true, baseUrl: "http://127.0.0.1:11434/v1" }), /复制提示词/);
  assert.equal(isHandheld({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", maxTouchPoints: 1 }), true);
  assert.equal(isHandheld({ userAgent: "Mozilla/5.0", maxTouchPoints: 0 }), false);
});

test("a titled reply fills the same columns when JSON is unavailable", () => {
  const parsed = parseLocalReply(`核心观点
把判断落到谁来负责，写清楚理由。

叙述要点
先写手上的活。

对口拆题
2026《做规划与下功夫》：表层是安排，深层是工夫。
`);
  assert.equal(parsed.via, "headings");
  assert.match(parsed.draft.core, /谁来负责/);
  assert.match(parsed.draft.deep.split, /做规划与下功夫/);
});

test("calling a local model never uses the save service", async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, options });
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        title: "手上的活",
        core: "账要算完，手艺要守住。",
        points: "1. 先算细账。",
        quotes: "「账要算完。」",
        writingTips: "抓住对照。",
        howToUse: "换成做法。",
        split: "2026《做规划与下功夫》",
        question: "还要把哪一段留在自己手里？",
      }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const article = "账要算完，手艺要守住。这句话要单独留在原文里，给本地模型当材料。".repeat(3);
  const parsed = await callLocalModel(
    { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b", apiKey: "local-secret" },
    article,
    "手上的活",
    { fetchImpl },
  );
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(seen[0].options.headers.Authorization, "Bearer local-secret");
  assert.equal(String(seen[0].options.body).includes("local-secret"), false);
  assert.match(parsed.draft.core, /手艺要守住/);
  assert.equal(parsed.via, "json");
  await assert.rejects(
    () => callLocalModel({ baseUrl: "http://127.0.0.1:9/v1", model: "qwen", apiKey: "" }, article, "", {
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
      handheld: true,
      securePage: true,
    }),
    (error) => error.kind === "connect" && /复制提示词/.test(error.message) && /手机/.test(error.message),
  );
});

function memory() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("the editor offers local appreciation and a paste fallback without calling 北辰", async () => {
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
    navigator: globalThis.navigator,
  };
  const storage = memory();
  storage.setItem("shiwen.personal.v1", JSON.stringify({ tokens: { [pageId]: "test-token" }, names: {} }));
  let copied = "";
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.localStorage = storage;
  globalThis.sessionStorage = memory();
  globalThis.location = {
    href: `http://127.0.0.1:8091/p.html?id=${pageId}&new=1`,
    search: `?id=${pageId}&new=1`,
    hash: "",
    protocol: "https:",
  };
  const clipboard = { writeText: async (text) => { copied = text; } };
  Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: clipboard });
  window.SHIWEN_API_BASE = "http://127.0.0.1:8787";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push(`${options.method || "GET"} ${target}`);
    if (target.includes("/chat/completions")) throw new TypeError("Failed to fetch");
    if (target.endsWith("/v1/health")) {
      return new Response(JSON.stringify({ ok: true, grok: true }), { headers: { "content-type": "application/json" } });
    }
    if (target.includes("/v1/appreciate")) {
      return new Response(JSON.stringify({ ok: true, draft: { core: "不该出现" } }), { headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      ok: true,
      page: { id: pageId, name: "小满的私人笔记", canEdit: true, tokenStatus: "ok", entries: [] },
    }), { headers: { "content-type": "application/json" } });
  };
  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const { boot } = await import("../js/personal.js");
    await boot();
    const article = "账要算完，手艺要守住。把日子过成可以回看的句子，批评要换成做法，结尾停在手上。这句话要单独出现，用来凑够本地赏析需要的长度。再补一句，让篇幅超过自动赏析的下限。";
    document.querySelector("#paste-text").value = article;
    document.querySelector("#use-paste").click();
    assert.equal(document.querySelector("#read-ready").hidden, false);
    assert.equal(document.querySelector("#local-appreciate").textContent, "辅星");
    assert.equal(document.querySelector("#local-choice-hint").textContent, FUXING_CHOICE_HINT);
    assert.match(FUXING_CHOICE_HINT, /没有固定时长/);
    assert.equal(document.querySelector("#local-open"), null);
    assert.equal(document.querySelector("#local-settings").hidden, true);
    assert.match(document.querySelector("#local-device-hint").textContent, /复制提示词|贴回来/);
    document.querySelector("#local-base").value = "http://127.0.0.1:11434/v1";
    document.querySelector("#local-model").value = "qwen2.5:7b";
    document.querySelector("#local-key").value = "local-secret";
    document.querySelector("#local-appreciate").click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(document.querySelector("#local-settings").hidden, false);
    assert.match(document.querySelector("#local-status").textContent, /复制提示词/);
    assert.equal(calls.some((call) => call.includes("/v1/appreciate")), false);
    assert.equal(calls.some((call) => call.includes("127.0.0.1:11434")), true);
    assert.equal(storage.getItem("shiwen.personal.v1").includes("test-token"), true);
    assert.match(storage.getItem(LOCAL_AI_STORAGE_KEY), /qwen2\.5:7b/);
    document.querySelector("#local-copy").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.match(copied, /做规划与下功夫/);
    assert.equal(copied.includes("local-secret"), false);
    document.querySelector("#local-reply").value = `核心观点
把判断落到谁来负责，写清楚理由。

叙述要点
先写手上的活，再写这活逼出的判断。

对口拆题
2026《做规划与下功夫》：表层是安排，深层是工夫。
`;
    document.querySelector("#local-apply").click();
    assert.match(document.querySelector("[name=core]").value, /谁来负责/);
    assert.match(document.querySelector("[name=deep_split]").value, /做规划与下功夫/);
    assert.match(document.querySelector("[name=body]").value, /手艺要守住/);
    assert.equal(calls.some((call) => call.includes("grok") || call.includes("/v1/appreciate")), false);
    assert.equal(document.querySelector("#composer").hidden, false);
    document.querySelector("#auto-appreciate").click();
    assert.equal(document.querySelector("#local-settings").hidden, true);
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally {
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
