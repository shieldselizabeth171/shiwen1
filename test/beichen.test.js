import assert from "node:assert/strict";
import test from "node:test";
import {
  appreciationWaitCopy,
  beichenChoiceHint,
  beichenOwnerHint,
} from "../js/owner-catalog.js";
import {
  DEFAULT_BEICHEN_API_URL,
  beichenMode,
  normalizeBeichenUrl,
} from "../worker/src/beichen.js";
import { handle } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";

function call(db, path, { method = "GET", token = "", body, ip = "203.0.113.9", ai, beichen, grok } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${encodeURIComponent(token)}`;
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  return handle(
    new Request(`https://api.example.com${path}`, { method, headers, body: payload }),
    { db, ip, allowPrivate: false, ai, beichen, grok },
  );
}

async function json(response) {
  return { status: response.status, data: await response.json() };
}

async function makePage(db, name = "北辰测试页", password = "beichen-pass") {
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name, password } }));
  assert.equal(created.status, 200);
  return { id: created.data.id, token: password };
}

const SAMPLE_ARTICLE = "我们总是把速度当成结果，却忽略了慢下来的判断力。".repeat(8);

const SAMPLE_DRAFT_JSON = JSON.stringify({
  title: "把判断留在手里",
  core: "真正决定深度的不是响应速度，而是把关键判断留给人自己。",
  points: ["1. 开头指出快节奏带来的错觉。", "2. 中段用具体案例拆解责任归属。"],
  quotes: [{ text: "我们总是把速度当成结果，却忽略了慢下来的判断力。", source: "原文" }],
  writingTips: "抓住快与慢背后的责任对照。",
  howToUse: "把常见对立转为边界意识。",
  split: "示例拆法：快与稳不是简单二选一。",
  paragraph: "- 概念界定段：慢不是拖延，而是留出核对与负责的空间。",
  era: "适合对接当下效率至上的公共讨论（关系判断，非特定文件原文）。",
  sentence: "工具能缩短路程，但替不了人在岔路口做判断。\n思维招式：理关系",
  themes: "1. **速度与判断**：警惕用效率遮蔽思考。\n可迁移句：先辨方向，再谈加速。",
  question: "当一切都能一键生成，人还愿意为哪一部分承担代价？",
});

test("normalizeBeichenUrl defaults to Google AI Studio and appends /chat/completions safely", () => {
  assert.equal(normalizeBeichenUrl(""), DEFAULT_BEICHEN_API_URL);
  assert.equal(
    normalizeBeichenUrl("https://generativelanguage.googleapis.com/v1beta/openai"),
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  );
  assert.equal(
    normalizeBeichenUrl("https://openrouter.ai/api/v1/"),
    "https://openrouter.ai/api/v1/chat/completions",
  );
  assert.equal(
    normalizeBeichenUrl("https://example.com/custom/chat/completions"),
    "https://example.com/custom/chat/completions",
  );
  assert.equal(normalizeBeichenUrl("http://insecure.example.com/v1"), "");
  assert.equal(normalizeBeichenUrl("not a url"), "");
});

test("beichenMode prioritizes cloud API and falls back to Grok webhook", () => {
  const apiConfig = { apiKey: "AIza-test-secret", model: "gemini-2.5-flash" };
  const grokConfig = {
    url: "https://example.com/grok-routine",
    key: "grok-key",
    callbackSecret: "callback-secret",
  };
  assert.equal(beichenMode({}), "none");
  assert.equal(beichenMode({ grok: grokConfig }), "grok");
  assert.equal(beichenMode({ beichen: apiConfig }), "api");
  assert.equal(beichenMode({ beichen: apiConfig, grok: grokConfig }), "api");
  assert.equal(beichenMode({ beichen: { apiKey: "only-key" }, grok: grokConfig }), "grok");
});

test("Beichen cloud API writes directly, persists the job, and reports api mode in health", async () => {
  const db = createMemoryDb();
  const { id, token } = await makePage(db);
  const beichen = { apiKey: "AIza-demo-secret", model: "gemini-2.5-flash" };
  const grok = {
    url: "https://example.com/should-not-be-called",
    key: "legacy-key",
    callbackSecret: "legacy-cb",
  };

  const health = await json(await call(db, "/v1/health", { beichen, grok }));
  assert.equal(health.status, 200);
  assert.equal(health.data.grok, true);
  assert.equal(health.data.beichenMode, "api");

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: SAMPLE_DRAFT_JSON } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const result = await json(
      await call(db, "/v1/appreciate", {
        method: "POST",
        token,
        beichen,
        grok,
        body: { pageId: id, text: SAMPLE_ARTICLE, title: "把判断留在手里", engine: "grok" },
      }),
    );
    assert.equal(result.status, 200);
    assert.equal(result.data.ok, true);
    assert.equal(result.data.status, "done");
    assert.equal(result.data.mode, "api");
    assert.ok(result.data.jobId);
    assert.equal(result.data.draft.core, "真正决定深度的不是响应速度，而是把关键判断留给人自己。");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, DEFAULT_BEICHEN_API_URL);
    assert.equal(calls[0].init.headers.Authorization, "Bearer AIza-demo-secret");
    assert.equal(calls[0].body.model, "gemini-2.5-flash");
    assert.deepEqual(calls[0].body.response_format, { type: "json_object" });

    // 同一任务也写入了 appreciate_jobs，刷新后查询仍可直接取回。
    const polled = await json(
      await call(db, `/v1/appreciate-jobs/${result.data.jobId}?pageId=${id}`, { token }),
    );
    assert.equal(polled.status, 200);
    assert.equal(polled.data.status, "done");
    assert.equal(polled.data.draft.title, "把判断留在手里");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Beichen cloud API retries once without response_format when provider rejects it", async () => {
  const db = createMemoryDb();
  const { id, token } = await makePage(db);
  const beichen = {
    url: "https://example.com/v1",
    apiKey: "secret-key",
    model: "custom-free-model",
  };
  const payloads = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    payloads.push(body);
    if (payloads.length === 1) {
      return new Response(
        JSON.stringify({ error: { message: "response_format json_object is unsupported" } }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: SAMPLE_DRAFT_JSON } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const result = await json(
      await call(db, "/v1/appreciate", {
        method: "POST",
        token,
        beichen,
        body: { pageId: id, text: SAMPLE_ARTICLE, engine: "grok" },
      }),
    );
    assert.equal(result.status, 200);
    assert.equal(payloads.length, 2);
    assert.ok(payloads[0].response_format);
    assert.equal(payloads[1].response_format, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Beichen cloud API errors stay in Chinese and never leak the API key", async () => {
  const db = createMemoryDb();
  const { id, token } = await makePage(db);
  const secretKey = "AIza-super-secret-value-999";
  const beichen = { apiKey: secretKey, model: "gemini-2.5-flash" };

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: `Quota exceeded for ${secretKey}` } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      });
    const quota = await json(
      await call(db, "/v1/appreciate", {
        method: "POST",
        token,
        beichen,
        body: { pageId: id, text: SAMPLE_ARTICLE, engine: "grok" },
      }),
    );
    assert.equal(quota.status, 429);
    assert.match(quota.data.error, /免费额度|请求频率/);
    assert.equal(JSON.stringify(quota.data).includes(secretKey), false);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: `Invalid key ${secretKey}` } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    const auth = await json(
      await call(db, "/v1/appreciate", {
        method: "POST",
        token,
        beichen,
        body: { pageId: id, text: SAMPLE_ARTICLE, engine: "grok" },
      }),
    );
    assert.equal(auth.status, 502);
    assert.match(auth.data.error, /密钥无效/);
    assert.equal(JSON.stringify(auth.data).includes(secretKey), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("frontend copy distinguishes cloud API mode from legacy Grok fallback mode", () => {
  assert.match(beichenChoiceHint("", "api"), /云端大模型直连/);
  assert.match(beichenChoiceHint("", "api"), /半分钟到两分钟/);
  assert.match(beichenChoiceHint("", "grok"), /Grok Bot/);
  assert.match(beichenOwnerHint("", "api"), /半分钟到两分钟/);
  assert.match(beichenOwnerHint("", "grok"), /约 8 分钟/);
  assert.match(appreciationWaitCopy("grok", "starting", "", "api").summary, /云端模型/);
  assert.match(appreciationWaitCopy("grok", "starting", "", "grok").summary, /正在请北辰开始撰写/);
});
