import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import {
  blocksFromArticle,
  blocksFromEntries,
  buildDocxBlob,
  docxText,
  layoutDocument,
  mountEssayExport,
  pdfFromJpegs,
  safeFileBase,
  wrapText,
  exportRuntime,
} from "../js/export-doc.js";

const entry = {
  title: "手上的活",
  compiledAt: "2026-12-04",
  core: "账要算完，手艺要守住。",
  points: "1. 先把细账算完。",
  quotes: "「账要算完。」\n——原文",
  writingTips: "",
  howToUse: "",
  body: "正文留在导出的文件里。",
  source: { media: "中国科学报", date: "2026-12-02", author: "记者", url: "https://example.com/a", note: "" },
  deep: { split: "2026《做规划与下功夫》", question: "还要把哪一段留在自己手里？" },
};

test("Word export keeps Chinese headings and does not need a conversion service", async () => {
  const blob = buildDocxBlob(blocksFromEntries([entry, { ...entry, title: "第二则" }]));
  assert.match(blob.type, /wordprocessingml/);
  const text = await docxText(blob);
  assert.match(text, /手上的活/);
  assert.match(text, /核心观点/);
  assert.match(text, /账要算完，手艺要守住/);
  assert.match(text, /做规划与下功夫/);
  assert.match(text, /第二则/);
  assert.equal(safeFileBase("a/b:手上的活"), "a b 手上的活");
});

test("PDF bytes carry a Chinese title and the page image", () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const bytes = pdfFromJpegs([{ jpeg, width: 4, height: 4 }], "赏析导出");
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /%%EOF/);
  assert.match(text, /DCTDecode/);
  assert.match(text, /8D4F/);
  assert.ok(bytes.includes(jpeg[0]) && bytes.includes(0xd8));
  const pages = layoutDocument(
    [{ type: "text", text: "账要算完手艺要守住今天的句子" }],
    (text) => [...String(text)].length * 10,
    { cssWidth: 80, cssHeight: 40, margin: 10, title: 16, heading: 14, body: 12, meta: 12, line: 1 },
  );
  assert.ok(pages.length >= 2);
  assert.ok(pages[0].every((line) => [...line.text].length <= 6));
  assert.equal(wrapText("甲乙丙", 20, (value) => [...value].length * 10).length, 2);
  const punctuated = wrapText("甲乙。丙」", 20, (value) => [...value].length * 10);
  assert.equal(punctuated.some((line) => /^[。，」]/.test(line)), false);
  assert.match(punctuated.join(""), /甲乙。/);
});

test("a public essay can be exported from its article", () => {
  const { document } = parseHTML(`<!DOCTYPE html><html><body><main><article>
    <header class="article-head"><h1>公开的一则</h1></header>
    <section class="section"><h2>核心观点</h2><p>先把文章读完。</p></section>
    <section class="section"><h2>正文</h2><p>这里是正文。</p></section>
  </article></main></body></html>`);
  const blocks = blocksFromArticle(document.querySelector("article"));
  assert.equal(blocks[0].text, "公开的一则");
  assert.ok(blocks.some((block) => block.text === "核心观点"));
  assert.ok(blocks.some((block) => block.text.includes("先把文章读完")));
  mountEssayExport(document);
  assert.ok(document.querySelector("#essay-export-docx"));
  assert.equal(mountEssayExport(document), null);
});

test("personal export buttons build a file for one entry and the whole library", async () => {
  const { window, document } = parseHTML('<!DOCTYPE html><html><body><main id="main" class="wrap personal"></main></body></html>');
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.focus = () => {};
  const downloads = [];
  const previous = { document: globalThis.document, window: globalThis.window, HTMLElement: globalThis.HTMLElement, Node: globalThis.Node, Event: globalThis.Event, fetch: globalThis.fetch, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage, location: globalThis.location, createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.location = { href: "http://127.0.0.1:8091/p.html?id=11111111-1111-4111-8111-111111111111", search: "?id=11111111-1111-4111-8111-111111111111", hash: "", protocol: "http:" };
  const store = new Map();
  globalThis.localStorage = globalThis.sessionStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return "blob:export";
  };
  URL.revokeObjectURL = () => {};
  const pageId = "11111111-1111-4111-8111-111111111111";
  globalThis.localStorage.setItem("shiwen.personal.v1", JSON.stringify({ tokens: { [pageId]: "test-token" }, names: {} }));
  window.SHIWEN_API_BASE = "http://127.0.0.1:8787";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push(`${options.method || "GET"} ${url}`);
    const target = String(url);
    if (target.endsWith("/v1/health")) {
      return new Response(JSON.stringify({ ok: true, grok: false }), { headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      ok: true,
      page: {
        id: pageId,
        name: "小满的私人笔记",
        canEdit: true,
        tokenStatus: "ok",
        entries: [{ ...entry, id: "22222222-2222-4222-8222-222222222222" }],
      },
    }), { headers: { "content-type": "application/json" } });
  };
  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const { boot } = await import("../js/personal.js");
    await boot();
    assert.ok(document.querySelector("#export-library-docx"));
    document.querySelector("#export-library-docx").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(downloads.length, 1);
    assert.match(downloads[0].type, /wordprocessingml/);
    assert.match(await docxText(downloads[0]), /核心观点/);
    assert.equal(calls.some((call) => /convert|export|pdf|docx/i.test(call) && !call.includes("/v1/")), false);
    const pdfCalls = [];
    exportRuntime.pdf = async (blocks) => {
      pdfCalls.push(blocks);
      return new Blob([Uint8Array.from([1])], { type: "application/pdf" });
    };
    document.querySelector("#export-library-pdf").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(pdfCalls.length, 1);
    assert.ok(pdfCalls[0].some((block) => block.text === "核心观点"));
    assert.equal(downloads.length, 2);
    assert.equal(downloads[1].type, "application/pdf");
    const entryId = "22222222-2222-4222-8222-222222222222";
    globalThis.location.search = `?id=${pageId}&e=${entryId}`;
    globalThis.location.href = `http://127.0.0.1:8091/p.html${globalThis.location.search}`;
    await boot();
    assert.ok(document.querySelector("#export-entry-docx"));
    document.querySelector("#export-entry-docx").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.match(await docxText(downloads.at(-1)), /正文留在导出的文件里/);
  } finally {
    delete globalThis.SHIWEN_NO_BOOT;
    globalThis.document = previous.document;
    globalThis.window = previous.window;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    globalThis.Event = previous.Event;
    globalThis.fetch = previous.fetch;
    globalThis.localStorage = previous.localStorage;
    globalThis.sessionStorage = previous.sessionStorage;
    globalThis.location = previous.location;
    URL.createObjectURL = previous.createObjectURL;
    URL.revokeObjectURL = previous.revokeObjectURL;
  }
});
