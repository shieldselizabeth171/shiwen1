import assert from "node:assert/strict";
import test from "node:test";
import { handle } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";

function call(db, path, { method = "GET", token = "", body, ip = "203.0.113.8" } = {}) {
  return handle(
    new Request(`http://local${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    { db, ip, allowPrivate: false },
  );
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
  const { id, editToken } = created.data;
  assert.ok(editToken);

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
      token: other.data.editToken,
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
  const token = created.data.editToken;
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

test("returns fetched html bytes only to the owner", async () => {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name: "读取试验" } }));
  const html = "<html><body><p>全文在这里。</p></body></html>";
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  try {
    const response = await call(db, "/v1/fetch", {
      method: "POST",
      token: created.data.editToken,
      body: { pageId: created.data.id, url: "https://example.com/story" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Fetch-Kind"), "html");
    assert.equal(new TextDecoder().decode(await response.arrayBuffer()), html);
    const stranger = await json(
      await call(db, "/v1/fetch", { method: "POST", body: { pageId: created.data.id, url: "https://example.com/story" } }),
    );
    assert.equal(stranger.status, 401);
  } finally {
    globalThis.fetch = original;
  }
});
