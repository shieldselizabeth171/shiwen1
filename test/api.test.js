import assert from "node:assert/strict";
import test from "node:test";
import { handle } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";
import { sha256hex } from "../worker/src/security.js";

function call(db, path, { method = "GET", token = "", body, ip = "203.0.113.8", ai, grok } = {}) {
  let payload = body;
  if (method === "POST" && path === "/v1/pages" && payload && payload.name && payload.password === undefined) {
    payload = { ...payload, password: `pw-${payload.name}` };
  }
  return handle(
    new Request(`http://local${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${encodeURIComponent(token)}` } : {}),
        ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    }),
    { db, ip, allowPrivate: false, ai, grok },
  );
}

function pageSecret(name) {
  return `pw-${name}`;
}

async function json(response) {
  return { status: response.status, data: await response.json() };
}

const entry = {
  title: "私人测试标题甲乙丙",
  badge: "own",
  body: "这句话只该出现在个人页面上，不该进公开目录。",
  source: { url: "https://example.com/post" },
};

test("only the owner can write, and the share response hides the key", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "小满的笔记" } }));
  assert.equal(created.status, 200);
  const { id, name } = created.data;
  const editToken = pageSecret(name);
  assert.equal(created.data.editToken, undefined);
  assert.equal(JSON.stringify(created.data).includes(editToken), false);

  const hidden = await json(await call(db, `/v1/pages/${id}`));
  assert.equal(hidden.data.page.canEdit, false);
  assert.equal(JSON.stringify(hidden.data).includes(editToken), false);
  assert.equal(JSON.stringify(hidden.data).includes("tokenHash"), false);

  const denied = await json(await call(db, `/v1/pages/${id}/entries`, { method: "POST", body: { entry } }));
  assert.equal(denied.status, 401);

  const wrong = await json(
    await call(db, `/v1/pages/${id}/entries`, {
      method: "POST",
      token: "not-the-real-edit-token-value",
      body: { entry },
    }),
  );
  assert.equal(wrong.status, 403);

  const saved = await json(await call(db, `/v1/pages/${id}/entries`, { method: "POST", token: editToken, body: { entry } }));
  assert.equal(saved.status, 200);

  const other = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "另一页" }, ip: "203.0.113.9" }));
  const crossed = await json(
    await call(db, `/v1/pages/${id}/entries/${saved.data.entry.id}`, {
      method: "DELETE",
      token: pageSecret(other.data.name),
    }),
  );
  assert.equal(crossed.status, 403);

  const readable = await json(await call(db, `/v1/pages/${id}`));
  assert.equal(readable.data.page.entries.length, 1);
  assert.equal(readable.data.page.entries[0].title, entry.title);

  const removed = await json(
    await call(db, `/v1/pages/${id}/entries/${saved.data.entry.id}`, { method: "DELETE", token: editToken }),
  );
  assert.equal(removed.status, 200);
  const after = await json(await call(db, `/v1/pages/${id}`));
  assert.equal(after.data.page.entries.length, 0);
});

test("refuses private and redirected targets", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "读取试验" } }));
  const token = pageSecret(created.data.name);
  const id = created.data.id;
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("secret", { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const blocked = await json(
      await call(db, "/v1/fetch", { method: "POST", token, body: { pageId: id, url: "http://127.0.0.1/secret" } }),
    );
    assert.equal(blocked.status, 400);
    assert.match(blocked.data.error, /不能读取|上传/);
    assert.equal(calls, 0);

    globalThis.fetch = async (url) => {
      calls += 1;
      if (String(url).includes("169.254.169.254")) return new Response("meta", { status: 200 });
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } });
    };
    const redirected = await json(
      await call(db, "/v1/fetch", { method: "POST", token, body: { pageId: id, url: "https://example.com/go" } }),
    );
    assert.notEqual(redirected.status, 200);
    assert.match(redirected.data.error, /不能读取|上传|跳转/);
  } finally {
    globalThis.fetch = original;
  }
});

test("fetch of a page still requires the owner", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "读取试验" } }));
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const stranger = await json(
      await call(db, "/v1/fetch", { method: "POST", body: { pageId: created.data.id, url: "https://example.com/story" } }),
    );
    assert.equal(stranger.status, 401);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

const article = "账要算完，手艺要守住。口号替不了手上的活，批评要换成做法。".repeat(3);

function aiOf(payload, capture) {
  return {
    async run(model, input) {
      if (capture) capture.model = model;
      if (capture) capture.input = input;
      if (payload instanceof Error) throw payload;
      return payload;
    },
  };
}

test("auto appreciation stays in the response until the owner saves", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "赏析试验" } }));
  const { id } = created.data;
  const editToken = pageSecret(created.data.name);
  const capture = {};
  const ai = aiOf(
    {
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "模型标题",
              core: "把判断落到谁来负责。",
              points: "1. 先写手上的活。",
              quotes: "「账要算完。」\n——原文",
              writingTips: "抓住对照。",
              howToUse: "换成做法。",
              split: "示例拆法：做到和说到。",
              question: "人还该把哪一段留在自己手里？",
            }),
          },
        },
      ],
    },
    capture,
  );
  const denied = await json(await call(db, "/v1/appreciate", { method: "POST", ai, body: { pageId: id, text: article } }));
  assert.equal(denied.status, 401);
  assert.equal(capture.model, undefined);

  const result = await json(
    await call(db, "/v1/appreciate", {
      method: "POST",
      token: editToken,
      ai,
      body: { pageId: id, text: article, title: "手里那一下" },
    }),
  );
  assert.equal(result.status, 200);
  assert.equal(capture.model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(capture.input.chat_template_kwargs.enable_thinking, false);
  assert.equal(capture.input.reasoning_effort, null);
  assert.equal(capture.input.max_completion_tokens, 4096);
  assert.match(capture.input.messages[0].content, /做规划与下功夫/);
  assert.match(capture.input.messages[0].content, /不要把样例里的判断/);
  assert.match(capture.input.messages[1].content, /手里那一下/);
  assert.equal(capture.input.messages[1].content.includes("罗博深"), false);
  assert.equal(result.data.draft.core, "把判断落到谁来负责。");
  assert.match(result.data.draft.deep.question, /留在自己手里/);
  const stored = await json(await call(db, `/v1/pages/${id}`));
  assert.equal(stored.data.page.entries.length, 0);
});

test("appreciation failure stays in Chinese and does not remove manual use", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "失败试验" } }));
  const { id } = created.data;
  const editToken = pageSecret(created.data.name);
  const missing = await json(
    await call(db, "/v1/appreciate", { method: "POST", token: editToken, body: { pageId: id, text: article } }),
  );
  assert.equal(missing.status, 503);
  assert.match(missing.data.error, /尚未配置/);
  assert.match(missing.data.error, /按小标题整理/);

  const quota = await json(
    await call(db, "/v1/appreciate", {
      method: "POST",
      token: editToken,
      ai: aiOf(new Error("3036: daily free allocation of 10,000 neurons")),
      body: { pageId: id, text: article },
    }),
  );
  assert.equal(quota.status, 429);
  assert.match(quota.data.error, /免费自动赏析额度已经用完/);
  assert.match(quota.data.error, /小标题整理/);

  const broken = await json(
    await call(db, "/v1/appreciate", {
      method: "POST",
      token: editToken,
      ai: aiOf({ response: "不是 JSON" }),
      body: { pageId: id, text: article },
    }),
  );
  assert.equal(broken.status, 400);
  assert.match(broken.data.error, /按小标题整理/);
});

test("short text does not spend the daily appreciation count", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "次数试验" } }));
  const { id } = created.data;
  const editToken = pageSecret(created.data.name);
  let calls = 0;
  const ai = {
    async run() {
      calls += 1;
      return { response: { core: "把判断落到谁来负责。", points: "1. 一件事。" } };
    },
  };
  const short = await json(
    await call(db, "/v1/appreciate", { method: "POST", token: editToken, ai, body: { pageId: id, text: "太短了" } }),
  );
  assert.equal(short.status, 400);
  assert.match(short.data.error, /太短/);
  assert.equal(calls, 0);
  for (let index = 0; index < 8; index += 1) {
    const ok = await json(
      await call(db, "/v1/appreciate", { method: "POST", token: editToken, ai, body: { pageId: id, text: article } }),
    );
    assert.equal(ok.status, 200, ok.data.error);
  }
  const blocked = await json(
    await call(db, "/v1/appreciate", { method: "POST", token: editToken, ai, body: { pageId: id, text: article } }),
  );
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.error, /本页今日/);
  assert.equal(calls, 8);
});

test("Grok path waits for a write-back and does not invent a draft", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "助手试验" } }));
  const { id } = created.data;
  const editToken = pageSecret(created.data.name);
  const health = await json(await call(db, "/v1/health"));
  assert.equal(health.data.grok, false);
  const closed = await json(
    await call(db, "/v1/appreciate", {
      method: "POST",
      token: editToken,
      body: { pageId: id, text: article, engine: "grok" },
    }),
  );
  assert.equal(closed.status, 503);
  assert.match(closed.data.error, /尚未配置/);
  assert.match(closed.data.error, /无法将赏析回传/);

  const grok = {
    url: "https://example.com/grok-routine",
    key: "routine-key",
    callbackSecret: "callback-secret-value",
  };
  let woken;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    woken = { url: String(url), body: JSON.parse(init.body), authorization: init.headers.Authorization };
    return new Response("ok", { status: 200 });
  };
  try {
    const started = await json(
      await call(db, "/v1/appreciate", {
        method: "POST",
        token: editToken,
        grok,
        body: { pageId: id, text: article, title: "手里那一下", engine: "grok" },
      }),
    );
    assert.equal(started.status, 200);
    assert.equal(started.data.status, "waiting");
    assert.equal(started.data.draft, undefined);
    assert.equal(woken.authorization, "Bearer routine-key");
    assert.equal(woken.body.text.includes(article.slice(0, 12)), true);
    assert.equal(JSON.stringify(woken.body).includes("callback-secret-value"), false);
    const pending = await json(
      await call(db, `/v1/appreciate-jobs/${started.data.jobId}?pageId=${id}`, { token: editToken }),
    );
    assert.equal(pending.data.status, "waiting");
    assert.equal(pending.data.draft, null);
    const stored = await json(await call(db, `/v1/pages/${id}`));
    assert.equal(stored.data.page.entries.length, 0);

    const denied = await json(
      await call(db, `/v1/appreciate-jobs/${started.data.jobId}`, {
        method: "POST",
        token: "not-the-callback-secret",
        grok,
        body: { draft: { core: "不该被收下的句子。" } },
      }),
    );
    assert.equal(denied.status, 401);

    const written = await json(
      await call(db, `/v1/appreciate-jobs/${started.data.jobId}`, {
        method: "POST",
        token: grok.callbackSecret,
        grok,
        body: { draft: { core: "把判断落到谁来负责。", points: "1. 一件事。", question: "还该留在谁手里？" } },
      }),
    );
    assert.equal(written.status, 200);
    const ready = await json(
      await call(db, `/v1/appreciate-jobs/${started.data.jobId}?pageId=${id}`, { token: editToken }),
    );
    assert.equal(ready.data.status, "done");
    assert.equal(ready.data.draft.core, "把判断落到谁来负责。");
    assert.match(ready.data.draft.deep.question, /留在谁手里/);
    const stillEmpty = await json(await call(db, `/v1/pages/${id}`));
    assert.equal(stillEmpty.data.page.entries.length, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("a password unlocks the hidden edit key, and a duplicate password creates nothing", async () => {
  const db = createMemoryDb();
  const password = "north-star";
  const first = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "甲页", password } }));
  assert.equal(first.status, 200);
  assert.equal(first.data.editToken, undefined);
  assert.equal(JSON.stringify(first.data).includes(password), false);
  assert.equal(JSON.stringify(db.snapshot()).includes(password), false);
  const opened = await json(await call(db, `/v1/pages/${first.data.id}`, { token: password }));
  assert.equal(opened.data.page.canEdit, true);

  const duplicate = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "乙页", password } }));
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error, /已被使用/);
  assert.equal(duplicate.data.id, undefined);

  const short = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "丙页", password: "12345" } }));
  assert.equal(short.status, 400);
  assert.match(short.data.error, /6 个字符/);
});

test("an older page still accepts its original random edit key", async () => {
  const db = createMemoryDb();
  const id = crypto.randomUUID();
  const token = "legacy-edit-token-0123456789abcd";
  await db.createPage({ id, name: "旧页", tokenHash: await sha256hex(token), now: new Date().toISOString() });
  const opened = await json(await call(db, `/v1/pages/${id}`, { token }));
  assert.equal(opened.data.page.canEdit, true);
  const denied = await json(await call(db, `/v1/pages/${id}`, { token: "not-the-legacy-key-value" }));
  assert.equal(denied.data.page.canEdit, false);
});

const LOGIN_FAILURE = "文库名称或编辑密码不正确。";

function assertLoginDenied(result) {
  assert.equal(result.status, 401);
  assert.equal(result.data.ok, false);
  assert.equal(result.data.error, LOGIN_FAILURE);
  assert.equal(result.data.id, undefined);
  assert.equal(result.data.name, undefined);
  assert.doesNotMatch(result.data.error, /请填写页面名称|请设置编辑密码|6 个字符|40 个/);
}

test("login requires the current name and the edit password together", async () => {
  const db = createMemoryDb();
  const password = "north-star";
  const otherPassword = "second-star";
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "甲页", password } }));
  assert.equal(created.status, 200);
  const id = created.data.id;

  const options = await call(db, "/v1/login", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("Access-Control-Allow-Origin"), "*");

  const okResponse = await call(db, "/v1/login", { method: "POST", body: { name: "  甲页  ", password } });
  const ok = await json(okResponse);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.id, id);
  assert.equal(ok.data.name, "甲页");
  assert.deepEqual(Object.keys(ok.data).sort(), ["id", "name", "ok"]);
  assert.equal(JSON.stringify(ok.data).includes(password), false);
  assert.equal(okResponse.headers.get("Access-Control-Allow-Origin"), "*");
  const opened = await json(await call(db, `/v1/pages/${ok.data.id}`, { token: password }));
  assert.equal(opened.data.page.canEdit, true);

  const wrongName = await json(await call(db, "/v1/login", { method: "POST", body: { name: "乙页", password } }));
  const wrongPassword = await json(
    await call(db, "/v1/login", { method: "POST", body: { name: "甲页", password: "other-pass" } }),
  );
  assertLoginDenied(wrongName);
  assertLoginDenied(wrongPassword);
  assert.equal(wrongName.data.error, wrongPassword.data.error);

  const sameName = await json(
    await call(db, "/v1/pages", { method: "POST", body: { name: "甲页", password: otherPassword }, ip: "203.0.113.21" }),
  );
  assert.equal(sameName.status, 200);
  assert.notEqual(sameName.data.id, id);
  const firstAgain = await json(await call(db, "/v1/login", { method: "POST", body: { name: "甲页", password } }));
  const second = await json(await call(db, "/v1/login", { method: "POST", body: { name: "甲页", password: otherPassword } }));
  assert.equal(firstAgain.data.id, id);
  assert.equal(second.data.id, sameName.data.id);

  for (const body of [
    { name: "", password },
    { name: "   ", password },
    { name: "文".repeat(41), password },
    { name: "甲页", password: "12345" },
    { name: "甲页", password: "" },
    { name: "甲页", password: "k".repeat(43) },
    {},
  ]) {
    assertLoginDenied(await json(await call(db, "/v1/login", { method: "POST", body })));
  }

  const renamed = await json(
    await call(db, `/v1/pages/${id}`, { method: "PATCH", token: password, body: { name: "甲页新名" } }),
  );
  assert.equal(renamed.status, 200);
  const oldName = await json(await call(db, "/v1/login", { method: "POST", body: { name: "甲页", password } }));
  assertLoginDenied(oldName);
  const newName = await json(await call(db, "/v1/login", { method: "POST", body: { name: "甲页新名", password } }));
  assert.equal(newName.status, 200);
  assert.equal(newName.data.id, id);
  assert.equal(newName.data.name, "甲页新名");
  assert.equal(JSON.stringify(newName.data).includes(password), false);
  const stillSecond = await json(
    await call(db, "/v1/login", { method: "POST", body: { name: "甲页", password: otherPassword } }),
  );
  assert.equal(stillSecond.data.id, sameName.data.id);

  const legacyId = crypto.randomUUID();
  const legacy = "legacy-edit-token-0123456789abcd";
  await db.createPage({ id: legacyId, name: "旧页", tokenHash: await sha256hex(legacy), now: new Date().toISOString() });
  assertLoginDenied(await json(await call(db, "/v1/login", { method: "POST", body: { name: "旧页", password: legacy } })));
  const legacyOpened = await json(await call(db, `/v1/pages/${legacyId}`, { token: legacy }));
  assert.equal(legacyOpened.data.page.canEdit, true);
});

test("repeated login attempts from one network are limited", async () => {
  const db = createMemoryDb();
  let last;
  for (let index = 0; index < 40; index += 1) {
    last = await json(await call(db, "/v1/login", { method: "POST", body: { name: "没有这家", password: "wrong-password" } }));
    assert.equal(last.status, 401);
    assert.equal(last.data.error, LOGIN_FAILURE);
  }
  last = await json(await call(db, "/v1/login", { method: "POST", body: { name: "没有这家", password: "wrong-password" } }));
  assert.equal(last.status, 429);
  assert.match(last.data.error, /次数已用完/);
});
