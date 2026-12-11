import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";
import { mountEssayExport } from "../js/export-doc.js";
import { renderEntry } from "../js/render.js";
import {
  TRANSFER_MARK,
  catalogEssayFile,
  entryFromArticle,
  essayReturnPath,
  essayTransferTarget,
  mountEssayTransfer,
} from "../js/transfer.js";
import { validateEntry } from "../worker/src/validate.js";

const root = new URL("../", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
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

function sampleArticle() {
  return parseHTML(`<!DOCTYPE html><html><body><main><article>
    <header class="article-head">
      <h1>公开的一则</h1>
      <p class="read-status"><span class="badge full">已读原文</span></p>
      <p class="alt-title">笔记曾用作标题：短名</p>
      <div class="source-box">
        <p><strong>来源：</strong>中国科学报 <span class="date">2026-10-09</span>，记者孙滔。</p>
        <p>原文：<a href="https://example.com/original">https://example.com/original</a></p>
        <p>已读原文全文。</p>
        <p><strong>整理：</strong>初记于 <span class="date">2026-11-06</span>。</p>
        <p>组别：短组别。</p>
        <p>本期还有<a href="../hedu/20261024.html">三则同题共读</a>。</p>
      </div>
    </header>
    <section class="section"><h2>核心观点</h2><p>人要负得了责。</p></section>
    <section class="section"><h2>叙述要点</h2><ol><li>第一点。</li><li>第二点。</li></ol></section>
    <section class="section"><h2>可背句</h2><blockquote><p>「工作不是变少了。」</p><p>——罗博深</p></blockquote></section>
    <section class="section"><h2>写法提示</h2><p>把责任写在能力前面。</p></section>
    <section class="section"><h2>这一则可以怎么用</h2><p>适合讨论人还留下什么。</p></section>
    <div class="deep">
      <h2>写作上怎么用（补充角度）</h2>
      <h3>时代接口</h3><p>可接电网与银行。</p>
      <h3>今日一问</h3><p>人还该不该留下？</p>
    </div>
  </article></main></body></html>`).document;
}

const catalog = "https://shieldselizabeth171.github.io/shiwen1/essays/demo.html";

function pageLocation(search = "") {
  const href = `https://shieldselizabeth171.github.io/shiwen1/essays/demo.html${search}`;
  return { href, pathname: "/shiwen1/essays/demo.html", search, hash: "" };
}

async function settle() {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

test("return targets stay inside the public catalog", () => {
  assert.equal(essayReturnPath("essays/gongzuo-tai-duo.html"), "essays/gongzuo-tai-duo.html");
  assert.equal(essayReturnPath("essays/../p.html"), "");
  assert.equal(essayReturnPath("https://evil.example/phish"), "");
  assert.equal(essayReturnPath("essays/Demo.html"), "");
  assert.equal(essayTransferTarget("?return=essays/kewen.html"), "essays/kewen.html?transfer=1");
  assert.equal(essayTransferTarget("?return=https://evil.example"), "");
  assert.equal(essayTransferTarget("?return=essays/%2e%2e/x.html"), "");
  assert.equal(catalogEssayFile("/shiwen1/essays/kewen.html"), "kewen.html");
  assert.equal(catalogEssayFile("/shiwen1/hedu/20261024.html"), "");
});

test("a catalog note keeps the page fields and a link back, without a full article", () => {
  const document = sampleArticle();
  const entry = validateEntry(entryFromArticle(document.querySelector("article"), catalog, "2026-12-04"));
  assert.equal(entry.title, "公开的一则");
  assert.equal(entry.badge, "full");
  assert.equal(entry.compiledAt, "2026-11-06");
  assert.equal(entry.groupLabel, "短组别。");
  assert.equal(entry.source.media, "中国科学报 2026-10-09，记者孙滔");
  assert.equal(entry.source.url, "https://example.com/original");
  assert.equal(entry.body, "");
  assert.match(entry.core, /人要负得了责/);
  assert.match(entry.points, /1\. 第一点/);
  assert.match(entry.points, /2\. 第二点/);
  assert.match(entry.quotes, /工作不是变少了/);
  assert.match(entry.quotes, /罗博深/);
  assert.equal(entry.deep.era, "可接电网与银行。");
  assert.match(entry.source.note, /短名/);
  assert.match(entry.source.note, new RegExp(TRANSFER_MARK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(entry.source.note, /https:\/\/shieldselizabeth171\.github\.io\/shiwen1\/essays\/demo\.html/);
  assert.match(entry.source.note, /https:\/\/shieldselizabeth171\.github\.io\/shiwen1\/hedu\/20261024\.html/);
  assert.equal(entry.source.note.includes("https://example.com/original"), false);
});

test("every public essay already exports, and transfer sits with those buttons", () => {
  const names = readdirSync(new URL("essays/", root)).filter((name) => name.endsWith(".html")).sort();
  assert.equal(names.length, 27);
  const index = read("index.html");
  const css = read("css/style.css");
  assert.match(css, /\.export-actions \.btn \{[^}]*min-height:\s*44px/);
  assert.match(css, /\.export-actions \.transfer-choices label \{[^}]*min-height:\s*44px/);
  assert.match(css, /\.export-actions \.transfer-panel \{[^}]*var\(--ink\)/);
  const print = css.slice(css.lastIndexOf("@media print"));
  assert.match(print, /\.export-actions/);
  assert.match(read("js/site.js"), /mountEssayExport\(document\);\s*mountEssayTransfer\(document\);/);
  assert.match(read("js/transfer.js"), /import\("\.\/config\.js"\)/);
  for (const name of names) {
    const html = read(`essays/${name}`);
    assert.match(index, new RegExp(`essays/${name}`));
    assert.equal(html.includes("导出 PDF"), false);
    assert.equal(html.includes("导出 Word"), false);
    assert.equal(html.includes("转存到自留文库"), false);
    assert.match(html, /<h3>时代接口<\/h3>/);
    const nav = html.match(/<nav[\s\S]*?<\/nav>/)[0];
    assert.equal(nav.includes("自留文库"), false);
    assert.equal(nav.includes("p.html"), false);
    const { document } = parseHTML(html);
    const catalogUrl = `https://shieldselizabeth171.github.io/shiwen1/essays/${name}`;
    const entry = entryFromArticle(document.querySelector("article"), catalogUrl, "2026-12-04");
    assert.equal(entry.title, document.querySelector("h1").textContent.trim(), name);
    assert.equal(entry.body, "", name);
    assert.ok(entry.core.trim(), name);
    assert.match(entry.points, /^1\. /);
    assert.ok(entry.deep.era.trim(), name);
    assert.equal(entry.deep.era.includes("时代接口"), false);
    assert.match(entry.source.note, /转存自时文细读站公开目录/);
    assert.match(entry.source.note, new RegExp(catalogUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    let original = "";
    for (const para of document.querySelectorAll(".source-box p")) {
      if (para.textContent.trim().startsWith("原文")) original = para.querySelector("a")?.getAttribute("href") || "";
    }
    assert.equal(entry.source.url, original, name);
    assert.doesNotThrow(() => validateEntry(entry), name);
    const badge = document.querySelector(".badge");
    assert.equal(entry.badge, badge.classList.contains("partial") ? "partial" : "full", name);
    const location = {
      href: catalogUrl,
      pathname: `/shiwen1/essays/${name}`,
      search: "",
      hash: "",
    };
    mountEssayExport(document);
    const button = mountEssayTransfer(document, { location, storage: memoryStorage() });
    assert.ok(button, name);
    assert.equal(mountEssayTransfer(document, { location, storage: memoryStorage() }), null, name);
    const bar = document.querySelector("#essay-export-actions");
    assert.equal(bar.querySelectorAll("#essay-export-pdf").length, 1, name);
    assert.equal(bar.querySelectorAll("#essay-export-docx").length, 1, name);
    assert.equal(bar.querySelectorAll("#essay-transfer").length, 1, name);
    assert.equal(button.parentNode, bar);
    assert.equal(button.textContent, "转存到自留文库");
  }
  const luo = read("essays/gongzuo-tai-duo.html");
  const luoDoc = parseHTML(luo).document;
  const luoEntry = entryFromArticle(
    luoDoc.querySelector("article"),
    "https://shieldselizabeth171.github.io/shiwen1/essays/gongzuo-tai-duo.html",
    "2026-12-04",
  );
  assert.equal(luoEntry.title, "对话数学家罗博深：未来，工作不是变少了，而是太多了");
  assert.equal(luoEntry.source.url, "https://paper.sciencenet.cn/htmlnews/2026/10/572654.shtm");
  assert.match(luoEntry.core, /罗博深/);
  assert.match(luoEntry.source.note, /笔记曾用作标题/);
  assert.equal(luoEntry.compiledAt, "2026-11-06");
  const partial = entryFromArticle(
    parseHTML(read("essays/juexue.html")).document.querySelector("article"),
    "https://shieldselizabeth171.github.io/shiwen1/essays/juexue.html",
    "2026-12-04",
  );
  assert.equal(partial.badge, "partial");
  assert.equal(partial.source.url, "");
  assert.match(partial.source.media, /云南网/);
});

test("同题共读 pages do not gain transfer or a second export", () => {
  const html = read("hedu/20261024.html");
  assert.equal(html.includes("<article"), false);
  const { document } = parseHTML(html);
  const location = {
    href: "https://shieldselizabeth171.github.io/shiwen1/hedu/20261024.html",
    pathname: "/shiwen1/hedu/20261024.html",
    search: "",
    hash: "",
  };
  assert.equal(mountEssayExport(document), null);
  assert.equal(mountEssayTransfer(document, { location, storage: memoryStorage() }), null);
  assert.equal(document.querySelector("#essay-export-pdf"), null);
  assert.equal(document.querySelector("#essay-transfer"), null);
  const nav = html.match(/<nav[\s\S]*?<\/nav>/)[0];
  assert.equal(nav.includes("自留文库"), false);
});

test("the saved note renders the catalog address as a link", () => {
  const { window, document } = parseHTML("<!DOCTYPE html><html><body></body></html>");
  const previous = globalThis.document;
  globalThis.document = document;
  globalThis.window = window;
  try {
    const entry = entryFromArticle(sampleArticle().querySelector("article"), catalog, "2026-12-04");
    const view = renderEntry(validateEntry(entry));
    const link = [...view.querySelectorAll("a")].find((node) => node.getAttribute("href") === catalog);
    assert.ok(link);
    assert.equal(link.textContent, catalog);
    assert.equal(view.textContent.includes(TRANSFER_MARK), true);
    assert.equal([...view.querySelectorAll("a")].some((node) => node.getAttribute("href") === "https://example.com/original"), true);
  } finally {
    globalThis.document = previous;
  }
});

function installApi(pages) {
  const calls = [];
  const previous = { window: globalThis.window, fetch: globalThis.fetch };
  globalThis.window = { SHIWEN_API_BASE: "https://example.test" };
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push({ url: target, method, body: options.body || "", headers: options.headers || {} });
    if (/\/v1\/appreciate|\/v1\/fetch/.test(target)) throw new Error(`unexpected ${method} ${target}`);
    const page = pages.find((item) => target.includes(`/v1/pages/${item.id}`));
    if (!page) throw new Error(`unexpected ${method} ${target}`);
    if (method === "GET") {
      return jsonResponse({ ok: true, page: { id: page.id, name: page.name, canEdit: page.canEdit !== false, entries: page.entries || [] } });
    }
    if (method === "POST" && target.endsWith("/entries")) {
      const entry = JSON.parse(options.body).entry;
      return jsonResponse({ ok: true, entry: { ...entry, id: "33333333-3333-4333-8333-333333333333" } });
    }
    throw new Error(`unexpected ${method} ${target}`);
  };
  return {
    calls,
    restore() {
      globalThis.window = previous.window;
      globalThis.fetch = previous.fetch;
    },
  };
}

function mountSample(document, storage, location) {
  mountEssayExport(document);
  return mountEssayTransfer(document, { location, storage });
}

test("one remembered library is named and saved only after confirmation", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const api = installApi([{ id, name: "新的文库名", entries: [] }]);
  const document = sampleArticle();
  const storage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({ tokens: { [id]: "edit-password" }, names: { [id]: "旧名" } }),
  });
  try {
    const button = mountSample(document, storage, pageLocation());
    assert.equal(api.calls.length, 0);
    button.click();
    await settle();
    const text = document.querySelector("#essay-transfer-destination").textContent;
    assert.match(text, /新的文库名/);
    assert.equal(text.includes("旧名"), false);
    assert.match(text, /不会另外抓取原文/);
    assert.match(text, /不会自动运行启明、辅星或北辰/);
    assert.equal(api.calls.some((call) => call.method === "POST"), false);
    document.querySelector("#essay-transfer-confirm").click();
    await settle();
    const posts = api.calls.filter((call) => call.method === "POST");
    assert.equal(posts.length, 1);
    assert.match(posts[0].url, new RegExp(`/v1/pages/${id}/entries$`));
    assert.equal(posts[0].headers.Authorization, `Bearer ${encodeURIComponent("edit-password")}`);
    const saved = JSON.parse(posts[0].body).entry;
    assert.equal(saved.title, "公开的一则");
    assert.equal(saved.body, "");
    assert.equal(saved.source.url, "https://example.com/original");
    assert.match(saved.source.note, /转存自时文细读站公开目录/);
    assert.match(saved.source.note, /essays\/demo\.html/);
    assert.equal(saved.deep.era, "可接电网与银行。");
    assert.equal(api.calls.some((call) => call.method === "PUT" || call.method === "DELETE"), false);
    assert.match(document.querySelector("#essay-transfer-panel").textContent, /已转入文库「新的文库名」/);
    assert.match(document.querySelector("#essay-transfer-open").getAttribute("href"), new RegExp(`id=${id}`));
    assert.match(document.querySelector("#essay-transfer-open").getAttribute("href"), /e=33333333-3333-4333-8333-333333333333/);
    assert.equal(document.querySelector("#auto-appreciate"), null);
  } finally {
    api.restore();
  }
});

test("the same title is kept and a second copy is saved only when asked", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const api = installApi([{ id, name: "小满的笔记", entries: [{ id: "old-entry", title: "公开的一则" }] }]);
  const document = sampleArticle();
  const storage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({ tokens: { [id]: "edit-password" }, names: { [id]: "小满的笔记" } }),
  });
  try {
    mountSample(document, storage, pageLocation()).click();
    await settle();
    document.querySelector("#essay-transfer-confirm").click();
    await settle();
    assert.match(document.querySelector("#essay-transfer-duplicate").textContent, /另存一份/);
    assert.match(document.querySelector("#essay-transfer-duplicate").textContent, /不会替换或删除/);
    assert.equal(api.calls.some((call) => call.method === "POST"), false);
    document.querySelector("#essay-transfer-cancel").click();
    assert.equal(document.querySelector("#essay-transfer-panel").hidden, true);
    assert.equal(api.calls.some((call) => call.method === "POST"), false);
    mountSample(document, storage, pageLocation());
    document.querySelector("#essay-transfer").click();
    await settle();
    document.querySelector("#essay-transfer-confirm").click();
    await settle();
    document.querySelector("#essay-transfer-copy").click();
    await settle();
    const posts = api.calls.filter((call) => call.method === "POST");
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url.endsWith("/entries"), true);
    assert.equal(posts[0].url.includes("old-entry"), false);
    assert.equal(api.calls.some((call) => call.method === "PUT" || call.method === "DELETE"), false);
  } finally {
    api.restore();
  }
});

test("several libraries can be chosen, and a locked one is not offered", async () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  const locked = "44444444-4444-4444-8444-444444444444";
  const api = installApi([
    { id: first, name: "甲的笔记", entries: [] },
    { id: second, name: "乙的笔记", entries: [] },
    { id: locked, name: "不能改的笔记", canEdit: false, entries: [] },
  ]);
  const document = sampleArticle();
  const storage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({
      tokens: { [first]: "pw-1", [second]: "pw-2", [locked]: "pw-3" },
      names: { [first]: "甲的笔记", [second]: "乙的笔记", [locked]: "不能改的笔记" },
    }),
  });
  try {
    mountSample(document, storage, pageLocation()).click();
    await settle();
    const labels = [...document.querySelectorAll(".transfer-choices label")].map((node) => node.textContent);
    assert.deepEqual(labels.slice().sort(), ["乙的笔记", "甲的笔记"].sort());
    document.querySelector("#essay-transfer-confirm").click();
    await settle();
    assert.match(document.querySelector(".transfer-status").textContent, /请先选择/);
    assert.equal(api.calls.some((call) => call.method === "POST"), false);
    const input = [...document.querySelectorAll('input[name="transfer-library"]')].find((node) => node.value === second);
    input.checked = true;
    document.querySelector("#essay-transfer-confirm").click();
    await settle();
    const posts = api.calls.filter((call) => call.method === "POST");
    assert.equal(posts.length, 1);
    assert.match(posts[0].url, new RegExp(`/v1/pages/${second}/entries$`));
    assert.equal(posts[0].headers.Authorization, `Bearer ${encodeURIComponent("pw-2")}`);
  } finally {
    api.restore();
  }
});

test("no editable library explains the next step and does not save", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const document = sampleArticle();
  const previous = globalThis.fetch;
  let called = 0;
  globalThis.fetch = () => {
    called += 1;
    throw new Error("should not fetch");
  };
  try {
    const storage = memoryStorage();
    mountSample(document, storage, pageLocation()).click();
    await settle();
    assert.match(document.querySelector("#essay-transfer-panel").textContent, /还没有记住可以编辑的文库/);
    assert.match(document.querySelector("#essay-transfer-login").getAttribute("href"), /return=essays%2Fdemo\.html/);
    assert.equal(called, 0);
    document.querySelector("#essay-transfer-panel").replaceChildren();
    const locked = installApi([{ id, name: "只读文库", canEdit: false, entries: [] }]);
    globalThis.window = { SHIWEN_API_BASE: "https://example.test" };
    const again = memoryStorage({
      "shiwen.personal.v1": JSON.stringify({ tokens: { [id]: "edit-password" }, names: { [id]: "只读文库" } }),
    });
    document.querySelector("#essay-transfer").remove();
    document.querySelector("#essay-export-actions").remove();
    mountSample(document, again, pageLocation()).click();
    await settle();
    assert.match(document.querySelector("#essay-transfer-panel").textContent, /目前不能编辑/);
    assert.equal(locked.calls.some((call) => call.method === "POST"), false);
    locked.restore();
  } finally {
    globalThis.fetch = previous;
  }
});

test("a network failure is explained and nothing is saved", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const previous = { window: globalThis.window, fetch: globalThis.fetch };
  globalThis.window = { SHIWEN_API_BASE: "https://example.test" };
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const document = sampleArticle();
  const storage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({ tokens: { [id]: "edit-password" }, names: { [id]: "小满的笔记" } }),
  });
  try {
    mountSample(document, storage, pageLocation()).click();
    await settle();
    assert.match(document.querySelector("#essay-transfer-panel").textContent, /暂时无法连接保存服务/);
    assert.equal(document.querySelector("#essay-transfer-confirm"), null);
    assert.equal(document.querySelector("#essay-transfer-login"), null);
  } finally {
    globalThis.window = previous.window;
    globalThis.fetch = previous.fetch;
  }
});

test("a return query opens the confirmation again and does not save by itself", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const api = installApi([{ id, name: "小满的笔记", entries: [] }]);
  const document = sampleArticle();
  const location = pageLocation("?transfer=1");
  const storage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({ tokens: { [id]: "edit-password" }, names: { [id]: "小满的笔记" } }),
  });
  try {
    mountSample(document, storage, location);
    await settle();
    assert.equal(location.search.includes("transfer=1"), false);
    assert.match(document.querySelector("#essay-transfer-destination").textContent, /小满的笔记/);
    assert.equal(api.calls.some((call) => call.method === "POST"), false);
  } finally {
    api.restore();
  }
});

test("login and create send the reader back to finish the transfer", async () => {
  const { window, document } = parseHTML(
    '<!DOCTYPE html><html><body><main id="main"></main></body></html>',
  );
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.focus = () => {};
  const location = {
    href: "http://127.0.0.1:8091/p.html?return=essays/gongzuo-tai-duo.html",
    search: "?return=essays/gongzuo-tai-duo.html",
    hash: "",
    reload() {},
  };
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    location: globalThis.location,
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
  };
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Event = window.Event;
  globalThis.location = location;
  globalThis.localStorage = memoryStorage({
    "shiwen.personal.v1": JSON.stringify({ tokens: {}, names: { "11111111-1111-4111-8111-111111111111": "已记住的笔记" } }),
  });
  globalThis.sessionStorage = memoryStorage();
  window.SHIWEN_API_BASE = "https://example.test";
  const pageId = "55555555-5555-4555-8555-555555555555";
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith("/v1/health")) return jsonResponse({ ok: true, grok: false });
    if (target.endsWith("/v1/login") && options.method === "POST") {
      return jsonResponse({ ok: true, id: pageId, name: "小满的笔记" });
    }
    if (target.endsWith("/v1/pages") && options.method === "POST") {
      return jsonResponse({ ok: true, id: pageId, name: "新建的笔记" });
    }
    throw new Error(`unexpected ${target}`);
  };
  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const { boot } = await import("../js/personal.js");
    await boot();
    assert.match(document.querySelector("#transfer-return").textContent, /回到刚才的公开赏析/);
    assert.equal(document.querySelector("#transfer-return-link").getAttribute("href"), "essays/gongzuo-tai-duo.html?transfer=1");
    const known = [...document.querySelectorAll("a")].find((node) => node.textContent === "已记住的笔记");
    assert.match(known.getAttribute("href"), /return=essays%2Fgongzuo-tai-duo\.html/);
    document.querySelector("#login-name").value = "小满的笔记";
    document.querySelector("#login-password").value = "secret1";
    document.querySelector("#login-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    assert.equal(location.href, "essays/gongzuo-tai-duo.html?transfer=1");

    location.href = "http://127.0.0.1:8091/p.html?return=https://evil.example/phish";
    location.search = "?return=https://evil.example/phish";
    await boot();
    document.querySelector("#login-name").value = "小满的笔记";
    document.querySelector("#login-password").value = "secret1";
    document.querySelector("#login-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    assert.equal(location.href.includes("evil.example"), false);
    assert.match(location.href, new RegExp(`id=${pageId}`));

    location.href = "http://127.0.0.1:8091/p.html?return=essays/kewen.html";
    location.search = "?return=essays/kewen.html";
    await boot();
    document.querySelector("#tab-create").click();
    document.querySelector("#page-name").value = "新建的笔记";
    document.querySelector("#page-password").value = "secret1";
    document.querySelector("#create-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    assert.equal(location.href, "essays/kewen.html?transfer=1");
  } finally {
    delete globalThis.SHIWEN_NO_BOOT;
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Event = previous.Event;
    globalThis.location = previous.location;
    globalThis.localStorage = previous.localStorage;
    globalThis.sessionStorage = previous.sessionStorage;
    globalThis.fetch = previous.fetch;
  }
});
