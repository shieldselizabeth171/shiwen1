import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser } from "linkedom";
import { interpretFetchResult } from "../js/api.js";
import { headingArrangement, textToDraft } from "../js/fields.js";
import { preparedFetched } from "../js/files.js";
import { handle, MAX_FETCH_SOURCE_BYTES } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";

function call(db, path, { method = "GET", token = "", body, ip = "203.0.113.8" } = {}) {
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
    { db, ip, allowPrivate: false },
  );
}

function pageSecret(name) {
  return `pw-${name}`;
}

async function json(response) {
  return { status: response.status, data: await response.json(), raw: "" };
}

async function owner(name) {
  const db = createMemoryDb();
  const created = await json(await call(db, "/v1/pages", { method: "POST", body: { name } }));
  assert.equal(created.status, 200);
  return { db, id: created.data.id, token: pageSecret(created.data.name) };
}

const ARTICLE = `<!doctype html><html><head>
<title>手里那一下 - 纸上</title>
<meta property="og:site_name" content="纸上">
<meta property="og:title" content="手里那一下">
<meta name="author" content="林深">
<meta property="article:published_time" content="2026-12-02T08:00:00+08:00">
<meta name="description" content="这只是摘要，后面还有很长的正文。">
</head><body>
<nav><a href="/map">网站地图</a><a href="/about">关于我们</a></nav>
<article>
<h1>手里那一下</h1>
<p>口号、证书和效率工具，都替不了手里那一下。第一段要把这句话讲清楚，不能只停在态度。</p>
<p>三十五项卡脖子技术八年挪动，靠的是一炉钢、一只轴承地往下理。账要算完，不能用一句不怕卡把过程抹平。</p>
<p>一只烧麦两秒包好，皮薄到零点六毫米，是每天四十斤面粉练出来的手劲。手艺教出去，才算真的留住。</p>
<p>技术把每件事都变快之后，人手里剩下的日常反而成了要紧的东西。省下来的时间也要有地方放。</p>
<p>作文时可以把这几层拧成一句：批评要换成做法。结尾停在手上，不升到空泛的时代口号。</p>
</article>
<footer>版权所有 网站地图</footer>
</body></html>`;

function bulkyArticle() {
  const script = `<script>SCRIPTSHOULDNOTRETURN${"A".repeat(1_300_000)}</script>`;
  const style = "<style>STYLESHOULDNOTRETURN body{color:red}</style>";
  const base64 = `data:image/png;base64,${"QUJD".repeat(40)}BASE64SHOULDNOTRETURN`;
  const media = [
    `<img alt="配图" src="${base64}">`,
    `<img src="https://cdn.example/photo-should-not-fetch.png">`,
    `<video src="https://cdn.example/video-should-not-fetch.mp4"><source src="https://cdn.example/video-should-not-fetch.mp4"></video>`,
    `<audio src="https://cdn.example/audio-should-not-fetch.mp3"></audio>`,
    `<picture><source srcset="https://cdn.example/photo-should-not-fetch.png"><img src="https://cdn.example/photo-should-not-fetch.png"></picture>`,
    `<iframe src="https://cdn.example/frame-should-not-fetch.html"></iframe>`,
    `<svg><image href="${base64}"></image></svg>`,
    `<div style="background:url(${base64})"></div>`,
  ].join("");
  return ARTICLE.replace("</body>", `${script}${style}${media}</body>`);
}

test("HTML over the old limit returns article text without scripts or media", async () => {
  assert.equal(MAX_FETCH_SOURCE_BYTES, 5_000_000);
  const page = await owner("读取正文");
  const html = bulkyArticle();
  assert.ok(html.length > 1_200_000);
  assert.ok(html.length < MAX_FETCH_SOURCE_BYTES);
  const original = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
  try {
    const response = await call(page.db, "/v1/fetch", {
      method: "POST",
      token: page.token,
      body: { pageId: page.id, url: "https://example.com/story" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Fetch-Kind"), "article");
    assert.match(response.headers.get("content-type") || "", /json/);
    const raw = new TextDecoder().decode(await response.arrayBuffer());
    assert.ok(raw.length < 20_000);
    const payload = JSON.parse(raw);
    assert.equal(payload.ok, true);
    assert.equal(payload.kind, "article");
    assert.equal(payload.title, "手里那一下");
    assert.equal(payload.author, "林深");
    assert.equal(payload.date, "2026-12-02");
    assert.equal(payload.siteName, "纸上");
    assert.equal(payload.url, "https://example.com/story");
    assert.match(payload.text, /批评要换成做法/);
    assert.doesNotMatch(payload.text, /网站地图/);
    for (const marker of [
      "SCRIPTSHOULDNOTRETURN",
      "STYLESHOULDNOTRETURN",
      "BASE64SHOULDNOTRETURN",
      "photo-should-not-fetch",
      "video-should-not-fetch",
      "audio-should-not-fetch",
      "frame-should-not-fetch",
      "data:image",
      "<script",
      "<style",
      "<img",
      "<video",
    ]) {
      assert.equal(raw.includes(marker), false, marker);
    }
    assert.deepEqual(requested, ["https://example.com/story"]);

    const stranger = await json(
      await call(page.db, "/v1/fetch", { method: "POST", body: { pageId: page.id, url: "https://example.com/story" } }),
    );
    assert.equal(stranger.status, 401);
    assert.equal(requested.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("source over the new limit is refused in Chinese", async () => {
  const page = await owner("过大页面");
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("small", {
      status: 200,
      headers: { "content-type": "text/html", "content-length": String(MAX_FETCH_SOURCE_BYTES + 1) },
    });
  try {
    const declared = await json(
      await call(page.db, "/v1/fetch", {
        method: "POST",
        token: page.token,
        body: { pageId: page.id, url: "https://example.com/big" },
      }),
    );
    assert.equal(declared.status, 400);
    assert.match(declared.data.error, /源代码过大/);
    assert.match(declared.data.error, /粘贴/);
    assert.equal(declared.data.text, undefined);

    const filler = new Uint8Array(64 * 1024);
    filler.fill(97);
    let sent = 0;
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (sent > MAX_FETCH_SOURCE_BYTES) {
              controller.close();
              return;
            }
            controller.enqueue(filler);
            sent += filler.byteLength;
          },
        }),
        { status: 200, headers: { "content-type": "text/html" } },
      );
    const streamed = await json(
      await call(page.db, "/v1/fetch", {
        method: "POST",
        token: page.token,
        body: { pageId: page.id, url: "https://example.com/streamed" },
      }),
    );
    assert.equal(streamed.status, 400);
    assert.match(streamed.data.error, /源代码过大/);
    assert.match(streamed.data.error, /上传/);
  } finally {
    globalThis.fetch = original;
  }
});

test("a login wall, a short excerpt, and a script shell are not returned as the full text", async () => {
  const page = await owner("残缺正文");
  const original = globalThis.fetch;
  const cases = [
    {
      html: `<html><body><article><p>${"文章开头写了场景和判断，后面的论证没有出现。".repeat(4)}</p><p>请登录后继续阅读全文。登录墙摘录不应被保存为全文。</p></article></body></html>`,
      pattern: /登录|付费/,
      leaked: "登录墙摘录不应被保存为全文",
    },
    {
      html: "<html><body><p>只有一句。</p></body></html>",
      pattern: /很短/,
      leaked: "只有一句",
    },
    {
      html: `<html><body><div id="app">加载中</div><script>${"var x=1;".repeat(4000)}</script></body></html>`,
      pattern: /脚本/,
      leaked: "var x=1",
    },
  ];
  try {
    for (const item of cases) {
      globalThis.fetch = async () =>
        new Response(item.html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
      const response = await call(page.db, "/v1/fetch", {
        method: "POST",
        token: page.token,
        body: { pageId: page.id, url: "https://example.com/partial" },
      });
      const raw = await response.text();
      assert.equal(response.status, 400, raw);
      const data = JSON.parse(raw);
      assert.equal(data.ok, false);
      assert.equal(data.text, undefined);
      assert.match(data.error, item.pattern);
      assert.match(data.error, /粘贴|上传/);
      assert.equal(raw.includes(item.leaked), false);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("PDF and plain text stay as raw bytes for the browser", async () => {
  const page = await owner("文档链接");
  const original = globalThis.fetch;
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  try {
    globalThis.fetch = async () => new Response(pdf, { status: 200, headers: { "content-type": "application/pdf" } });
    const pdfResponse = await call(page.db, "/v1/fetch", {
      method: "POST",
      token: page.token,
      body: { pageId: page.id, url: "https://example.com/file.pdf" },
    });
    assert.equal(pdfResponse.status, 200);
    assert.equal(pdfResponse.headers.get("X-Fetch-Kind"), "pdf");
    assert.match(pdfResponse.headers.get("content-type") || "", /octet-stream/);
    assert.deepEqual(new Uint8Array(await pdfResponse.arrayBuffer()), pdf);

    const text = `${"账要算完，手艺要守住。".repeat(20)}\n`;
    globalThis.fetch = async () =>
      new Response(text, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    const textResponse = await call(page.db, "/v1/fetch", {
      method: "POST",
      token: page.token,
      body: { pageId: page.id, url: "https://example.com/notes.txt" },
    });
    assert.equal(textResponse.status, 200);
    assert.equal(textResponse.headers.get("X-Fetch-Kind"), "text");
    assert.equal(new TextDecoder().decode(await textResponse.arrayBuffer()), text);

    const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    globalThis.fetch = async () =>
      new Response(docx, {
        status: 200,
        headers: { "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
      });
    const docxResponse = await call(page.db, "/v1/fetch", {
      method: "POST",
      token: page.token,
      body: { pageId: page.id, url: "https://example.com/file.docx" },
    });
    assert.equal(docxResponse.status, 200);
    assert.equal(docxResponse.headers.get("X-Fetch-Kind"), "docx");
    assert.deepEqual(new Uint8Array(await docxResponse.arrayBuffer()), docx);
  } finally {
    globalThis.fetch = original;
  }
});

test("the page accepts extracted text and still reads a legacy raw HTML response", async () => {
  const article = {
    ok: true,
    kind: "article",
    text: ["核心观点", "账要算完，手艺要守住。", "", "叙述要点", "一只烧麦两秒包好。", "", "补充句子，让这段文字足够长。".repeat(8)].join(
      "\n",
    ),
    title: "手里那一下",
    author: "林深",
    date: "2026-12-02",
    siteName: "纸上",
    url: "https://example.com/story",
  };
  const extracted = await interpretFetchResult(article, "https://example.com/fallback");
  assert.equal(extracted.kind, "article");
  const loaded = await preparedFetched(extracted);
  assert.equal(loaded.extras.badge, "url");
  assert.equal(loaded.extras.media, "纸上");
  assert.equal(loaded.extras.author, "林深");
  assert.equal(loaded.extras.date, "2026-12-02");
  assert.equal(loaded.extras.url, "https://example.com/story");
  assert.equal(loaded.extras.note, "提取自网页全文。");
  assert.equal(headingArrangement(loaded.text).auto, true);
  const draft = textToDraft(loaded.text, loaded.extras);
  assert.match(draft.core, /账要算完/);
  assert.match(draft.points, /烧麦/);
  assert.equal(draft.source.url, "https://example.com/story");

  await assert.rejects(
    () => preparedFetched({ kind: "article", finalUrl: "https://example.com/short", article: { text: "太短" } }),
    /全文|粘贴/,
  );

  const legacy = {
    headers: new Headers({
      "Content-Type": "application/octet-stream",
      "X-Fetch-Kind": "html",
      "X-Final-Url": "https://example.com/legacy",
      "X-Upstream-Content-Type": "text/html; charset=utf-8",
    }),
    async arrayBuffer() {
      const bytes = new TextEncoder().encode(ARTICLE);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
  const bytesPayload = await interpretFetchResult(legacy, "https://example.com/legacy");
  assert.equal(bytesPayload.kind, "html");
  assert.ok(bytesPayload.bytes instanceof Uint8Array);
  globalThis.DOMParser = DOMParser;
  const fromLegacy = await preparedFetched(bytesPayload);
  assert.match(fromLegacy.text, /批评要换成做法/);
  assert.equal(fromLegacy.extras.url, "https://example.com/legacy");
  assert.equal(fromLegacy.extras.title, "手里那一下");
});
