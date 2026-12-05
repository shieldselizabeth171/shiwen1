import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";
import { assertAppreciable } from "../worker/src/appreciate.js";
import {
  appreciationComplete,
  ARTICLE_TOO_LONG,
  ARTICLE_TOO_SHORT,
  beichenStartBlock,
  buildPublishBundle,
  catalogItemFromEntry,
  insertCatalogEntry,
  isOwnerLibrary,
  normalizePageId,
  ownerLibraryId,
  patchNextPager,
  appreciationWaitCopy,
  BeichenWaitEnded,
  beichenCapMs,
  beichenChoiceHint,
  beichenOwnerHint,
  beichenTimeoutMs,
  beichenUsualCopy,
  BEICHEN_CHOICE_HINT,
  BEICHEN_LONG_NOTICE,
  BEICHEN_LONG_TEXT_CHARS,
  BEICHEN_LONG_WAIT_CAP_MS,
  BEICHEN_OWNER_HINT,
  BEICHEN_STILL_WAITING,
  BEICHEN_USUAL,
  BEICHEN_WAIT_CAP_MS,
  beichenTimeoutMessage,
  isLongBeichenText,
  ownerJobAfterWait,
  readPendingBeichen,
  writePendingBeichen,
  clearPendingBeichen,
  FUXING_CHOICE_HINT,
  FUXING_USUAL,
  formatWaitDuration,
  pollBeichenJob,
  previousCatalogItem,
  publicEssayFile,
  QIMING_CHOICE_HINT,
  QIMING_USUAL,
  renderPublicEssay,
  shouldAutoStartBeichen,
  waitedLabel,
} from "../js/owner-catalog.js";

const root = new URL("../", import.meta.url);
const ownerId = "33333333-3333-4333-8333-333333333333";
const otherId = "11111111-1111-4111-8111-111111111111";
const entryId = "22222222-2222-4222-8222-222222222222";
const savedId = "44444444-4444-4444-8444-444444444444";
const jobId = "55555555-5555-4555-8555-555555555555";
const bodyMarker = "全文标记甲乙丙不应出现在公开页。";
const rateLimit = "今日全站请求北辰撰写的次数已用完，以免用尽管理员的额度。请明日再试，或改用启明、按小标题整理。";

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function serverLengthMessage(text) {
  try {
    assertAppreciable(text);
  } catch (error) {
    return error.message;
  }
  return "";
}

const completeEntry = {
  id: entryId,
  title: "手里的光",
  badge: "url",
  compiledAt: "2026-12-04",
  groupLabel: "",
  core: "真正要写的是责任从哪里开始，而不是再责备人变薄了。",
  points: "1. 先看见轻的合理。\n2. 再问深的部分为什么仍不可少。",
  quotes: "「短引一句，不是全文。」\n——原文",
  writingTips: "先承认，再转到不能随时退出的部分。",
  howToUse: "用来写自由和责任怎样同时成立。",
  body: `${bodyMarker}${"正".repeat(120)}`,
  source: {
    media: "中国青年报",
    date: "2026-12-01",
    author: "许子威",
    url: "https://example.com/article",
    note: "栏目由自动赏析生成，请核对可背句是否出自原文，修改后再保存。",
  },
  deep: {
    split: "对口一道题，两端和关系都写到。",
    paragraph: "- **概念界定段：** 界定责任。\n- **核心思辨段：** 正用与反用。",
    era: "接到一类公共问题上，不是某份文件的原文。",
    sentence: "边界保护的是人不被耗尽，责任才让关系成立。\n思维招式：理关系",
    themes: "1. **责任训练**：不能随时退出。\n可迁移句：深度不是接触次数。",
    question: "退出越容易，责任从哪一句开始算？",
  },
};

test("the owner library is recognized only by the configured page id", () => {
  assert.equal(normalizePageId(""), "");
  assert.equal(normalizePageId("公共文章"), "");
  assert.equal(normalizePageId("not-a-page"), "");
  assert.equal(isOwnerLibrary(ownerId, ""), false);
  assert.equal(isOwnerLibrary(ownerId, "公共文章"), false);
  assert.equal(isOwnerLibrary(otherId, ownerId), false);
  assert.equal(isOwnerLibrary(ownerId.toUpperCase(), ownerId), true);
  assert.equal(ownerLibraryId(), "");
});

test("北辰 starts only for a new incomplete entry in the owner library", () => {
  const incomplete = { ...completeEntry, core: "", deep: { ...completeEntry.deep, split: "" } };
  assert.equal(appreciationComplete(completeEntry), true);
  assert.equal(appreciationComplete(incomplete), false);
  assert.equal(shouldAutoStartBeichen({ pageId: ownerId, entry: incomplete, firstSave: true, canEdit: true, configuredId: ownerId }), true);
  assert.equal(shouldAutoStartBeichen({ pageId: ownerId, entry: completeEntry, firstSave: true, canEdit: true, configuredId: ownerId }), false);
  assert.equal(shouldAutoStartBeichen({ pageId: ownerId, entry: incomplete, firstSave: false, canEdit: true, configuredId: ownerId }), false);
  assert.equal(shouldAutoStartBeichen({ pageId: otherId, entry: incomplete, firstSave: true, canEdit: true, configuredId: ownerId }), false);
  assert.equal(shouldAutoStartBeichen({ pageId: ownerId, entry: incomplete, firstSave: true, canEdit: false, configuredId: ownerId }), false);
  assert.equal(shouldAutoStartBeichen({ pageId: ownerId, entry: incomplete, firstSave: true, canEdit: true, configuredId: "" }), false);
});

test("length errors match the save service", () => {
  assert.equal(beichenStartBlock({ body: "太短" }), serverLengthMessage("太短"));
  assert.equal(beichenStartBlock({ body: "字".repeat(16001) }), serverLengthMessage("字".repeat(16001)));
  assert.equal(beichenStartBlock({ body: "字".repeat(80) }), "");
  assert.equal(ARTICLE_TOO_SHORT, serverLengthMessage("短"));
  assert.equal(ARTICLE_TOO_LONG, serverLengthMessage("字".repeat(16001)));
});

test("polling surfaces the existing 北辰 error and timeout", async () => {
  await assert.rejects(
    pollBeichenJob(async () => ({ status: "failed", error: rateLimit }), { intervalMs: 1 }),
    (error) => error.message === rateLimit,
  );
  let ticks = 0;
  await assert.rejects(
    pollBeichenJob(async () => ({ status: "waiting" }), {
      timeoutMs: 1000,
      intervalMs: 1000,
      now: () => ticks++ * 1000,
      sleep: async () => {},
    }),
    (error) => error.message === beichenTimeoutMessage(1000),
  );
  const seen = [];
  let reads = 0;
  const draft = await pollBeichenJob(async () => {
    reads += 1;
    if (reads < 3) return { status: "waiting" };
    return { status: "done", draft: { core: "已经写好。" } };
  }, {
    intervalMs: 1,
    timeoutMs: 10000,
    now: () => 0,
    sleep: async () => {},
    onStatus(info) { seen.push(info.status); },
  });
  assert.equal(draft.core, "已经写好。");
  assert.deepEqual(seen, ["waiting", "waiting"]);
  const late = await pollBeichenJob(async () => ({ status: "done", draft: { core: "晚到的稿。" } }), { timeoutMs: 0, intervalMs: 1 });
  assert.equal(late.core, "晚到的稿。");
  const kept = ownerJobAfterWait({ jobId, startedAt: 5, error: "" }, new BeichenWaitEnded(BEICHEN_WAIT_CAP_MS));
  assert.equal(kept.jobId, jobId);
  assert.equal(kept.waitEnded, true);
  assert.equal(kept.startedAt, 5);
  assert.match(kept.error, /可能还在写/);
  const dropped = ownerJobAfterWait({ jobId, startedAt: 5 }, new Error(rateLimit));
  assert.equal(dropped.jobId, "");
  assert.equal(dropped.waitEnded, false);
  const storage = memoryStorage();
  writePendingBeichen(storage, { pageId: ownerId, jobId, startedAt: 8, waitEnded: true, text: "保留的正文", extras: { badge: "own" } });
  assert.equal(readPendingBeichen(storage, ownerId).jobId, jobId);
  assert.equal(readPendingBeichen(storage, ownerId).waitEnded, true);
  assert.equal(readPendingBeichen(storage, otherId), null);
  clearPendingBeichen(storage);
  assert.equal(readPendingBeichen(storage, ownerId), null);
});

test("duration labels stay approximate and the timeout names the elapsed wait", () => {
  assert.equal(formatWaitDuration(0), "不到 1 秒");
  assert.equal(formatWaitDuration(999), "不到 1 秒");
  assert.equal(formatWaitDuration(1000), "1 秒");
  assert.equal(formatWaitDuration(61000), "1 分 1 秒");
  assert.equal(formatWaitDuration(6 * 60 * 1000), "6 分钟");
  assert.equal(waitedLabel(0), "已等待不到 1 秒");
  assert.equal(waitedLabel(6 * 60 * 1000), "已等待 6 分钟");
  assert.match(QIMING_USUAL, /大约一两分钟内/);
  assert.equal(QIMING_USUAL.includes("秒"), false);
  assert.equal(QIMING_CHOICE_HINT.includes("通常比北辰快"), false);
  assert.match(QIMING_CHOICE_HINT, /通常大约一两分钟内/);
  assert.match(BEICHEN_USUAL, /2 到 5 分钟/);
  assert.equal(BEICHEN_WAIT_CAP_MS, 8 * 60 * 1000);
  assert.equal(BEICHEN_LONG_WAIT_CAP_MS, 10 * 60 * 1000);
  assert.equal(BEICHEN_USUAL, beichenUsualCopy(BEICHEN_WAIT_CAP_MS));
  assert.match(BEICHEN_USUAL, /最多等待约 8 分钟/);
  assert.equal(BEICHEN_CHOICE_HINT.includes(BEICHEN_USUAL), true);
  assert.equal(beichenChoiceHint("").includes(BEICHEN_USUAL), true);
  assert.equal(BEICHEN_OWNER_HINT.includes(BEICHEN_USUAL), true);
  assert.equal(beichenOwnerHint("").includes(BEICHEN_USUAL), true);
  assert.equal(beichenTimeoutMs(), BEICHEN_WAIT_CAP_MS);
  assert.equal(isLongBeichenText("字".repeat(BEICHEN_LONG_TEXT_CHARS - 1)), false);
  assert.equal(isLongBeichenText("字".repeat(BEICHEN_LONG_TEXT_CHARS)), true);
  assert.equal(isLongBeichenText("字".repeat(6832)), true);
  const longText = "字".repeat(BEICHEN_LONG_TEXT_CHARS);
  assert.equal(beichenCapMs(longText), BEICHEN_LONG_WAIT_CAP_MS);
  assert.equal(beichenTimeoutMs(longText), BEICHEN_LONG_WAIT_CAP_MS);
  assert.equal(beichenChoiceHint(longText).includes(beichenUsualCopy(BEICHEN_LONG_WAIT_CAP_MS)), true);
  assert.equal(beichenOwnerHint(longText).includes(beichenUsualCopy(BEICHEN_LONG_WAIT_CAP_MS)), true);
  assert.equal(appreciationWaitCopy("grok", "accepted", longText).usual, beichenUsualCopy(BEICHEN_LONG_WAIT_CAP_MS));
  assert.equal(appreciationWaitCopy("grok", "starting", longText).usual, beichenUsualCopy(BEICHEN_LONG_WAIT_CAP_MS));
  assert.match(FUXING_USUAL, /没有固定时长/);
  assert.match(FUXING_CHOICE_HINT, /没有固定时长/);
  assert.match(BEICHEN_OWNER_HINT, /等待写回/);
  assert.match(BEICHEN_LONG_NOTICE, /几篇放在一起/);
  assert.match(BEICHEN_LONG_NOTICE, /刷新/);
  const timeout = beichenTimeoutMessage(BEICHEN_WAIT_CAP_MS);
  assert.match(timeout, /已等待 8 分钟/);
  assert.match(timeout, /这一页先停止等待/);
  assert.match(timeout, /可能还在写/);
  assert.match(timeout, /已经写好/);
  assert.match(timeout, /刷新本页/);
  assert.match(timeout, /稍后再打开/);
  assert.equal(timeout.includes("无法接收"), false);
  const started = appreciationWaitCopy("grok", "starting");
  const accepted = appreciationWaitCopy("grok", "accepted");
  assert.match(started.summary, /正在请北辰开始撰写/);
  assert.match(accepted.summary, /已通知北辰开始撰写/);
  assert.match(accepted.summary, /正在等待回传/);
  assert.equal(accepted.usual, BEICHEN_USUAL);
  assert.match(appreciationWaitCopy("workers").summary, /已开始请启明撰写/);
  assert.match(appreciationWaitCopy("local").summary, /已开始请辅星撰写/);
  assert.match(BEICHEN_STILL_WAITING, /仍显示为等待/);
  assert.equal(accepted.summary.includes("%"), false);
});

test("the public essay matches the catalog page and omits the full text", () => {
  const html = renderPublicEssay(completeEntry, {
    prev: { href: "../essays/fangbian-pibei.html", title: "当生活越来越方便，我们为什么还是感到疲惫？" },
  });
  const nav = html.match(/<nav[\s\S]*?<\/nav>/)[0];
  assert.match(nav, />目录</);
  assert.match(nav, />按题找</);
  assert.match(nav, />关于</);
  assert.equal(nav.includes("自留文库"), false);
  assert.equal(nav.includes("p.html"), false);
  assert.match(html, /href="\.\.\/css\/style\.css"/);
  assert.match(html, /<h2>核心观点<\/h2>/);
  assert.match(html, /<h2>叙述要点<\/h2>/);
  assert.match(html, /<h2>可背句<\/h2>/);
  assert.match(html, /<h2>写法提示<\/h2>/);
  assert.match(html, /<h2>这一则可以怎么用<\/h2>/);
  assert.match(html, /<h2>写作上怎么用（补充角度）<\/h2>/);
  assert.match(html, /<blockquote><p>「短引一句，不是全文。」<\/p><p>——原文<\/p><\/blockquote>/);
  assert.match(html, /href="https:\/\/example.com\/article"/);
  assert.equal(html.includes("<h2>正文</h2>"), false);
  assert.equal(html.includes(bodyMarker), false);
  assert.equal(html.includes("hedu/"), false);
  assert.equal(html.includes("发布到公开目录"), false);
  assert.equal(html.includes("修改后再保存"), false);
  assert.match(html, /上一则：当生活越来越方便/);
  assert.match(html, /<span><\/span>/);
});

test("catalog files add one essay without a 同题共读 page", () => {
  const index = read("index.html");
  const previous = read("essays/fangbian-pibei.html");
  const item = catalogItemFromEntry(completeEntry);
  assert.equal(item.href, publicEssayFile(completeEntry));
  const next = insertCatalogEntry(index, item);
  assert.equal(read("index.html"), index);
  assert.match(next, /目前收录 27 则/);
  assert.match(next, new RegExp(`href="${item.href}"`));
  assert.match(next, /id="catalog-added"/);
  assert.equal((next.match(/hedu\//g) || []).length, (index.match(/hedu\//g) || []).length);
  assert.equal(next.includes("公共文章"), false);
  const again = insertCatalogEntry(next, { ...item, title: "改过的标题" });
  assert.equal((again.match(new RegExp(item.href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length, 1);
  assert.match(again, /改过的标题/);
  assert.match(again, /目前收录 27 则/);
  const patched = patchNextPager(previous, { href: `../${item.href}`, title: completeEntry.title });
  assert.equal(read("essays/fangbian-pibei.html"), previous);
  assert.match(patched, /下一则：手里的光/);
  assert.match(patched, /上一则：/);
  assert.equal(patched.includes("<span></span>"), false);
  const bundle = buildPublishBundle({ entry: completeEntry, indexHtml: index, previousHtml: previous });
  assert.equal(read("index.html"), index);
  assert.deepEqual(bundle.files.map((file) => file.path), [
    item.href,
    "index.html",
    "essays/manping-dajieguo.html",
  ]);
  assert.equal(bundle.files[0].contents.includes(bodyMarker), false);
  assert.match(bundle.files[0].contents, /短引一句/);
  assert.match(bundle.files[1].contents, /目前收录 27 则/);
  assert.match(bundle.files[2].contents, /下一则：手里的光/);
  assert.match(bundle.instructions, /不要合并/);
  assert.match(bundle.instructions, /不要直接推送/);
  assert.equal(bundle.instructions.includes("hedu/"), false);
  const missing = buildPublishBundle({ entry: completeEntry, indexHtml: "" });
  assert.equal(missing.files.some((file) => file.path === "catalog-snippet.html"), true);
  assert.equal(missing.files.some((file) => file.path === "index.html"), false);
  assert.equal(previousCatalogItem(index, item.href).href, "essays/manping-dajieguo.html");
});

test("the owner library id is filled in and public pages do not advertise the tool", () => {
  const config = read("js/config.js");
  assert.match(config, /window\.SHIWEN_OWNER_LIBRARY_ID = "76ede3ef-8115-45a5-aaf7-6a41bd3a18e6";/);
  assert.match(config, /window\.SHIWEN_API_BASE = "https:\/\/shiwen-pages\.shiwen-pages\.workers\.dev";/);
  assert.doesNotMatch(config, /api[_-]?key|secret|BEGIN |sk-|service_role|editToken|ghp_|github_pat_/i);
  assert.doesNotMatch(read("js/owner-catalog.js"), /api[_-]?key|secret|BEGIN |sk-|service_role|editToken|ghp_|github_pat_/i);
  for (const name of ["index.html", "about.html", "p.html"]) {
    const html = read(name);
    assert.equal(html.includes("发布到公开目录"), false);
    assert.equal(html.includes("SHIWEN_OWNER_LIBRARY_ID"), false);
    assert.equal(html.includes("公共文章"), false);
  }
  assert.match(read("README.md"), /window\.SHIWEN_OWNER_LIBRARY_ID/);
  assert.match(read("README.md"), /不需要重新部署/);
});

const origin = "http://127.0.0.1:8091/p.html";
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
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] || null;
    },
  };
}

const locationState = { href: origin, search: "", hash: "" };
const location = {
  get href() {
    return locationState.href;
  },
  set href(value) {
    const url = new URL(value, origin);
    locationState.href = url.toString();
    locationState.search = url.search;
    locationState.hash = url.hash;
  },
  get search() {
    return locationState.search;
  },
  set search(value) {
    locationState.search = value;
    locationState.href = origin + value;
  },
  get hash() {
    return locationState.hash;
  },
  set hash(value) {
    locationState.hash = value;
  },
  reload() {},
};

const previousGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  HTMLElement: globalThis.HTMLElement,
  Node: globalThis.Node,
  Event: globalThis.Event,
  location: globalThis.location,
  localStorage: globalThis.localStorage,
  sessionStorage: globalThis.sessionStorage,
  fetch: globalThis.fetch,
  confirm: globalThis.confirm,
};

const ui = {
  canEdit: true,
  pageId: ownerId,
  entries: [],
  appreciate: "limit",
  confirm: false,
  confirms: [],
  jobWaits: 0,
  holdMs: 0,
};
const calls = [];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textResponse(text) {
  return new Response(text, { status: 200, headers: { "content-type": "text/html" } });
}

function pagePayload() {
  return {
    ok: true,
    page: {
      id: ui.pageId,
      name: ui.pageId === ownerId ? "公共文章" : "别人的文库",
      createdAt: "2026-12-04T00:00:00.000Z",
      updatedAt: "2026-12-04T00:00:00.000Z",
      canEdit: ui.canEdit,
      tokenStatus: ui.canEdit ? "ok" : "absent",
      entries: ui.entries,
    },
  };
}

function installEnvironment() {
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
    JSON.stringify({ tokens: { [ownerId]: "browser-token", [otherId]: "browser-token" }, names: {} }),
  );
  window.SHIWEN_API_BASE = "http://127.0.0.1:8787";
  window.SHIWEN_OWNER_LIBRARY_ID = ownerId;
  window.confirm = (text) => {
    ui.confirms.push(String(text));
    return ui.confirm;
  };
  globalThis.confirm = window.confirm;
  globalThis.SHIWEN_OPTIONAL_LOADERS = {
    export: async () => {
      throw new Error("skip");
    },
    "local-ai": async () => {
      throw new Error("skip");
    },
    ocr: async () => {
      throw new Error("skip");
    },
  };
  ui.canEdit = true;
  ui.pageId = ownerId;
  ui.entries = [];
  ui.appreciate = "limit";
  ui.confirm = false;
  ui.confirms = [];
  ui.jobWaits = 0;
  ui.holdMs = 0;
  calls.length = 0;
  document.getElementById("main").replaceChildren();
}

function restoreEnvironment() {
  globalThis.window = previousGlobals.window;
  globalThis.document = previousGlobals.document;
  globalThis.HTMLElement = previousGlobals.HTMLElement;
  globalThis.Node = previousGlobals.Node;
  globalThis.Event = previousGlobals.Event;
  globalThis.location = previousGlobals.location;
  globalThis.localStorage = previousGlobals.localStorage;
  globalThis.sessionStorage = previousGlobals.sessionStorage;
  globalThis.fetch = previousGlobals.fetch;
  globalThis.confirm = previousGlobals.confirm;
  delete globalThis.SHIWEN_OPTIONAL_LOADERS;
  delete globalThis.SHIWEN_NO_BOOT;
  delete globalThis.SHIWEN_BEICHEN_POLL_MS;
  delete globalThis.SHIWEN_BEICHEN_TIMEOUT_MS;
}

function installFetch() {
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push({ method, target, body: options.body || "" });
    if (target.endsWith("/v1/health")) return jsonResponse({ ok: true, grok: true });
    if (target.endsWith("/index.html") || target.endsWith("index.html")) {
      return textResponse("<main><p>目前收录 1 则中文时文。</p><ol><li><a href=\"essays/fangbian-pibei.html\">上一篇</a></li></ol></main>");
    }
    if (target.includes("essays/fangbian-pibei.html")) {
      return textResponse("<div class=\"pager\"><a class=\"prev\" href=\"../essays/zhongcan-shenyi.html\">上一则：中餐</a><span></span></div>");
    }
    if (method === "GET" && target.includes("/v1/pages/")) return jsonResponse(pagePayload());
    if (method === "POST" && target.includes("/entries")) {
      const posted = JSON.parse(options.body).entry;
      const saved = { ...posted, id: savedId, deep: posted.deep || {} };
      ui.entries.push(saved);
      return jsonResponse({ ok: true, entry: saved });
    }
    if (method === "PUT" && target.includes("/entries/")) {
      const posted = JSON.parse(options.body).entry;
      const id = decodeURIComponent(target.split("/entries/")[1]);
      const saved = { ...posted, id };
      ui.entries = ui.entries.map((item) => (item.id === id ? saved : item));
      if (!ui.entries.some((item) => item.id === id)) ui.entries.push(saved);
      return jsonResponse({ ok: true, entry: saved });
    }
    if (method === "POST" && target.includes("/v1/appreciate")) {
      if (ui.appreciate === "hold") {
        await new Promise((resolve) => setTimeout(resolve, ui.holdMs || 0));
        return jsonResponse({ ok: true, draft: { core: "已经写好。", title: "手里的光" } });
      }
      if (ui.appreciate === "limit") return jsonResponse({ ok: false, error: rateLimit }, 429);
      if (ui.appreciate === "job") {
        return jsonResponse({ ok: true, status: "waiting", jobId, note: "已通知北辰开始撰写。" });
      }
      return jsonResponse({ ok: false, error: "北辰未能开始。" }, 502);
    }
    if (method === "GET" && target.includes("/v1/appreciate-jobs/")) {
      if (ui.jobWaits > 0) {
        ui.jobWaits -= 1;
        return jsonResponse({ ok: true, status: "waiting", error: "", draft: null });
      }
      return jsonResponse({
        ok: true,
        status: "done",
        error: "",
        draft: {
          title: completeEntry.title,
          core: completeEntry.core,
          points: completeEntry.points,
          quotes: completeEntry.quotes,
          writingTips: completeEntry.writingTips,
          howToUse: completeEntry.howToUse,
          deep: completeEntry.deep,
        },
      });
    }
    return jsonResponse({ ok: false, error: "未预期的请求。" }, 500);
  };
}

function setPageUrl(search) {
  location.search = search;
  location.hash = "";
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function loadBoot() {
  globalThis.SHIWEN_NO_BOOT = true;
  const mod = await import("../js/personal.js");
  return mod.boot;
}

function appreciatePosts() {
  return calls.filter((call) => call.method === "POST" && call.target.includes("/v1/appreciate"));
}

test("other libraries and visitors do not get auto-北辰 or publish", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.pageId = otherId;
    ui.entries = [{ ...completeEntry, id: entryId }];
    setPageUrl(`?id=${otherId}&e=${entryId}`);
    await boot();
    assert.equal(document.querySelector("#publish-catalog"), null);
    assert.equal(document.querySelector("#owner-beichen"), null);
    assert.equal(document.querySelector("#owner-catalog"), null);
    assert.equal(appreciatePosts().length, 0);

    ui.pageId = ownerId;
    ui.canEdit = false;
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    assert.equal(document.querySelector("#owner-catalog"), null);
    assert.equal(document.querySelector("#publish-catalog"), null);
    assert.equal(document.querySelector("#owner-beichen"), null);
    assert.equal(document.querySelector("#owner-beichen-duration"), null);
    assert.equal(document.querySelector("#owner-beichen-wait"), null);
    assert.equal(document.querySelector("#appreciate-wait"), null);
    assert.equal(document.body.textContent.includes("仅供阅读"), true);

    window.SHIWEN_OWNER_LIBRARY_ID = "";
    ui.canEdit = true;
    await boot();
    assert.equal(document.querySelector("#publish-catalog"), null);
    window.SHIWEN_OWNER_LIBRARY_ID = ownerId;
  } finally {
    restoreEnvironment();
  }
});

test("a first save in the owner library starts 北辰 once and shows the service error", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    setPageUrl(`?id=${ownerId}&new=1`);
    await boot();
    assert.equal(document.querySelector("#publish-catalog"), null);
    document.querySelector("[name=title]").value = "手里的光";
    document.querySelector("[name=body]").value = `${bodyMarker}${"正".repeat(80)}`;
    document.querySelector("#entry-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    const posts = appreciatePosts();
    assert.equal(posts.length, 1);
    assert.equal(JSON.parse(posts[0].body).engine, "grok");
    assert.equal(location.search, `?id=${encodeURIComponent(ownerId)}&e=${savedId}`);
    await boot();
    assert.equal(document.body.textContent.includes(rateLimit), true);
    assert.equal(document.querySelector("#publish-catalog").disabled, true);
    assert.equal(appreciatePosts().length, 1);

    setPageUrl(`?id=${ownerId}&e=${savedId}&edit=1`);
    await boot();
    document.querySelector("[name=title]").value = "手里的光（小改）";
    document.querySelector("#entry-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(appreciatePosts().length, 1);
    assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
  } finally {
    restoreEnvironment();
  }
});

test("a complete appreciation is not overwritten, and confirm prepares a pull-request bundle", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.entries = [{ ...completeEntry, id: entryId }];
    setPageUrl(`?id=${ownerId}&new=1`);
    await boot();
    const form = document.querySelector("#entry-form");
    form.querySelector("[name=title]").value = completeEntry.title;
    form.querySelector("[name=body]").value = completeEntry.body;
    for (const key of ["core", "points", "quotes", "writingTips", "howToUse"]) {
      form.querySelector(`[name=${key}]`).value = completeEntry[key];
    }
    for (const [key, value] of Object.entries(completeEntry.deep)) {
      form.querySelector(`[name=deep_${key}]`).value = value;
    }
    form.querySelector("[name=sourceUrl]").value = completeEntry.source.url;
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(appreciatePosts().length, 0);

    setPageUrl(`?id=${ownerId}&e=${savedId}`);
    ui.entries = [{ ...completeEntry, id: savedId }];
    await boot();
    const publish = document.querySelector("#publish-catalog");
    assert.equal(publish.disabled, false);
    assert.equal(publish.closest(".pager"), null);
    const before = calls.length;
    publish.click();
    await flush();
    assert.match(ui.confirms.at(-1), /同意之前不要合并/);
    assert.equal(calls.length, before);
    assert.equal(document.querySelector("#publish-request"), null);

    ui.confirm = true;
    publish.click();
    await flush();
    const request = JSON.parse(document.querySelector("#publish-request").value);
    assert.match(request.instructions, /不要合并/);
    assert.match(request.instructions, /不要直接推送/);
    const essay = request.files.find((file) => file.path.startsWith("essays/20261204-"));
    assert.ok(essay);
    assert.equal(essay.contents.includes(bodyMarker), false);
    assert.equal(essay.contents.includes("<h2>正文</h2>"), false);
    assert.match(essay.contents, /短引一句/);
    assert.match(essay.contents, /href="https:\/\/example.com\/article"/);
    assert.equal(essay.contents.includes("hedu/"), false);
    const nav = essay.contents.match(/<nav[\s\S]*?<\/nav>/)[0];
    assert.equal(nav.includes("自留文库"), false);
    assert.match(request.files.find((file) => file.path === "index.html").contents, /目前收录 2 则/);
    assert.equal(read("index.html").includes("catalog-added"), false);
    assert.equal(document.body.textContent.includes("公开目录尚未更新"), true);

    ui.confirm = false;
    document.querySelector("#owner-beichen").click();
    await flush();
    assert.match(ui.confirms.at(-1), /已有完整赏析/);
    assert.equal(appreciatePosts().length, 0);
  } finally {
    restoreEnvironment();
  }
});

test("a finished 北辰 draft waits when the appreciation is already complete", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.entries = [{ ...completeEntry, id: entryId }];
    localStorage.setItem(
      "shiwen.owner.catalog.v1",
      JSON.stringify({ [entryId]: { autoStarted: true, jobId, error: "", pendingDraft: null } }),
    );
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    await flush();
    assert.equal(calls.filter((call) => call.method === "PUT").length, 0);
    assert.equal(appreciatePosts().length, 0);
    assert.ok(document.querySelector("#keep-appreciation"));
    assert.ok(document.querySelector("#use-beichen-draft"));
    assert.equal(document.querySelector("#publish-catalog"), null);
    document.querySelector("#keep-appreciation").click();
    assert.equal(document.querySelector("#publish-catalog").disabled, false);
    assert.equal(calls.filter((call) => call.method === "PUT").length, 0);
  } finally {
    restoreEnvironment();
  }
});

test("an article that is too short shows the existing message and does not call 北辰", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    setPageUrl(`?id=${ownerId}&new=1`);
    await boot();
    document.querySelector("[name=title]").value = "太短的一则";
    document.querySelector("[name=body]").value = "只有几个字。";
    document.querySelector("#entry-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(appreciatePosts().length, 0);
    await boot();
    assert.equal(document.body.textContent.includes(ARTICLE_TOO_SHORT), true);
    assert.equal(document.querySelector("#publish-catalog").disabled, true);
  } finally {
    restoreEnvironment();
  }
});

test("北辰's finished draft is saved into an incomplete entry and keeps the article text", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.appreciate = "job";
    setPageUrl(`?id=${ownerId}&new=1`);
    await boot();
    document.querySelector("[name=title]").value = "手里的光";
    document.querySelector("[name=body]").value = `${bodyMarker}${"正".repeat(80)}`;
    document.querySelector("#entry-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(JSON.parse(appreciatePosts()[0].body).engine, "grok");
    await boot();
    await flush();
    const puts = calls.filter((call) => call.method === "PUT");
    assert.equal(puts.length, 1);
    const saved = JSON.parse(puts[0].body).entry;
    assert.equal(saved.core, completeEntry.core);
    assert.equal(saved.body.includes(bodyMarker), true);
    assert.equal(saved.deep.question, completeEntry.deep.question);
    ui.entries = [{ ...saved, id: savedId }];
    await boot();
    assert.equal(document.querySelector("#publish-catalog").disabled, false);
    assert.equal(appreciatePosts().length, 1);
  } finally {
    restoreEnvironment();
  }
});

const plainArticle = `账要算完，手艺要守住。把日子过成可以回看的句子，批评要换成做法。${"再补一句，让篇幅超过自动赏析的下限。".repeat(3)}`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForTextChange(read, previous, timeout = 2500) {
  const start = Date.now();
  let current = previous;
  while (Date.now() - start < timeout) {
    await delay(50);
    current = read();
    if (current && current !== previous) return current;
  }
  return current;
}

async function waitForMatch(read, pattern, timeout = 2500) {
  const start = Date.now();
  let current = "";
  while (Date.now() - start < timeout) {
    current = read() || "";
    if (pattern.test(current)) return current;
    await delay(40);
  }
  return current;
}

async function openChoices(boot) {
  setPageUrl(`?id=${ownerId}&new=1`);
  await boot();
  await flush();
  document.querySelector("#paste-text").value = plainArticle;
  document.querySelector("#use-paste").click();
  assert.equal(document.querySelector("#read-ready").hidden, false);
}

test("choice hints say how long each engine usually takes before it starts", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    await openChoices(boot);
    assert.equal(document.querySelector("#qiming-choice-hint").textContent, QIMING_CHOICE_HINT);
    assert.equal(document.querySelector("#local-choice-hint").textContent, FUXING_CHOICE_HINT);
    assert.equal(document.querySelector("#grok-appreciate").disabled, false);
    assert.equal(document.querySelector("#grok-hint").textContent, BEICHEN_CHOICE_HINT);
    assert.equal(document.querySelector("#appreciate-wait"), null);
    assert.ok(document.querySelector("#auto-appreciate"));
    assert.equal(document.querySelector("#owner-beichen"), null);
  } finally {
    restoreEnvironment();
  }
});

test("启明 shows a moving wait and then the finished draft", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.appreciate = "hold";
    ui.holdMs = 1300;
    await openChoices(boot);
    document.querySelector("#auto-appreciate").click();
    await delay(180);
    const wait = document.querySelector("#appreciate-wait");
    assert.match(wait.textContent, /已开始请启明撰写/);
    assert.match(wait.textContent, /大约一两分钟内/);
    assert.match(wait.textContent, /已等待不到 1 秒/);
    assert.match(wait.textContent, /当前尚未保存/);
    assert.equal(wait.textContent.includes("%"), false);
    assert.equal(document.querySelector("#auto-appreciate").textContent, "正在请启明撰写…");
    const first = document.querySelector(".appreciate-wait-elapsed-text").textContent;
    const next = await waitForTextChange(
      () => document.querySelector(".appreciate-wait-elapsed-text")?.textContent || "",
      first,
    );
    assert.match(next, /已等待 1 秒/);
    await delay(500);
    assert.equal(document.querySelector("#appreciate-wait"), null);
    assert.match(document.querySelector("[name=core]").value, /已经写好/);
    assert.equal(document.querySelector("#auto-appreciate").textContent, "启明");
  } finally {
    restoreEnvironment();
  }
});

test("辅星 shows a moving wait that depends on the reader's own model", async () => {
  installEnvironment();
  installFetch();
  globalThis.SHIWEN_OPTIONAL_LOADERS["local-ai"] = async () => ({
    readLocalAiSettings() {
      return { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b", apiKey: "" };
    },
    writeLocalAiSettings(_storage, settings) {
      return settings;
    },
    isHandheld() {
      return false;
    },
    localDeviceHint() {
      return "如果连不上，用「复制提示词」，再把回复贴回来。";
    },
    localResultNote() {
      return "辅星已写好。请核对可背句是不是原文里的话，改完再保存。现在还没有保存。";
    },
    promptForCopy() {
      return "提示词";
    },
    parseLocalReply() {
      return { draft: { core: "已经写好。" }, via: "json" };
    },
    callLocalModel() {
      return new Promise((resolve) => {
        setTimeout(() => resolve({ draft: { core: "已经写好。" }, via: "json" }), 1300);
      });
    },
  });
  const boot = await loadBoot();
  try {
    await openChoices(boot);
    document.querySelector("#local-appreciate").click();
    await delay(180);
    const wait = document.querySelector("#local-appreciate-wait");
    assert.match(wait.textContent, /已开始请辅星撰写/);
    assert.match(wait.textContent, /没有固定时长/);
    assert.match(wait.textContent, /已等待不到 1 秒/);
    assert.equal(wait.textContent.includes("%"), false);
    assert.equal(document.querySelector("#local-settings").hidden, false);
    const first = document.querySelector(".appreciate-wait-elapsed-text").textContent;
    const next = await waitForTextChange(
      () => document.querySelector(".appreciate-wait-elapsed-text")?.textContent || "",
      first,
    );
    assert.match(next, /已等待 1 秒/);
    await delay(500);
    assert.equal(document.querySelector("#local-appreciate-wait"), null);
    assert.match(document.querySelector("[name=core]").value, /已经写好/);
    assert.equal(document.querySelector("#local-appreciate").textContent, "辅星");
  } finally {
    restoreEnvironment();
  }
});

test("北辰's composer wait names the write-back and then the real timeout", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.appreciate = "job";
    ui.jobWaits = 500;
    globalThis.SHIWEN_BEICHEN_POLL_MS = 40;
    globalThis.SHIWEN_BEICHEN_TIMEOUT_MS = 1700;
    await openChoices(boot);
    document.querySelector("#grok-appreciate").click();
    await delay(200);
    const wait = document.querySelector("#appreciate-wait");
    assert.match(wait.textContent, /已通知北辰开始撰写/);
    assert.match(wait.textContent, /正在等待回传/);
    assert.match(wait.textContent, /2 到 5 分钟/);
    assert.match(wait.textContent, /最多等待约 8 分钟/);
    assert.match(wait.textContent, /已等待不到 1 秒/);
    assert.match(document.querySelector(".appreciate-wait-observed").textContent, /仍显示为等待/);
    assert.equal(wait.textContent.includes("%"), false);
    const first = document.querySelector(".appreciate-wait-elapsed-text").textContent;
    const next = await waitForTextChange(
      () => document.querySelector(".appreciate-wait-elapsed-text")?.textContent || "",
      first,
    );
    assert.match(next, /已等待 1 秒/);
    await delay(1200);
    const status = document.querySelector("#appreciate-status").textContent;
    assert.match(status, /可能还在写/);
    assert.match(status, /已经写好/);
    assert.match(status, /刷新/);
    assert.match(status, /已等待/);
    assert.equal(document.querySelector("#appreciate-wait"), null);
    assert.equal(document.querySelector("#grok-appreciate").textContent, "北辰");
  } finally {
    restoreEnvironment();
  }
});

test("the owner library shows 北辰's duration before asking and while a saved job is writing", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    const incomplete = { ...completeEntry, id: entryId, core: "", deep: { ...completeEntry.deep, split: "" } };
    ui.entries = [incomplete];
    ui.appreciate = "job";
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    await flush();
    assert.equal(document.querySelector("#owner-beichen").textContent, "请北辰撰写");
    assert.equal(document.querySelector("#owner-beichen-duration").textContent, BEICHEN_OWNER_HINT);
    assert.equal(document.querySelector("#owner-beichen-wait"), null);

    const startedAt = Date.now() - 65000;
    localStorage.setItem(
      "shiwen.owner.catalog.v1",
      JSON.stringify({ [entryId]: { autoStarted: true, jobId, error: "", pendingDraft: null, startedAt } }),
    );
    ui.jobWaits = 80;
    globalThis.SHIWEN_BEICHEN_POLL_MS = 40;
    globalThis.SHIWEN_BEICHEN_TIMEOUT_MS = 1800;
    await boot();
    const waiting = document.querySelector("#owner-beichen-wait");
    assert.match(waiting.textContent, /已通知北辰开始撰写/);
    assert.match(waiting.textContent, /正在等待回传/);
    assert.match(waiting.textContent, /2 到 5 分钟/);
    assert.match(waiting.textContent, /8 分钟/);
    assert.match(waiting.textContent, /已等待 1 分/);
    assert.match(waiting.textContent, /确认之前不会进入公开目录/);
    assert.equal(document.querySelector("#owner-beichen"), null);
    const first = document.querySelector(".appreciate-wait-elapsed-text").textContent;
    const moved = await waitForTextChange(
      () => document.querySelector(".appreciate-wait-elapsed-text")?.textContent || "",
      first,
    );
    assert.match(moved, /已等待 1 分/);
    await delay(1200);
    assert.equal(document.querySelector("#owner-beichen-wait"), null);
    const reported = document.querySelector("#owner-catalog-status").textContent;
    assert.match(reported, /可能还在写/);
    assert.match(reported, /已经写好/);
    assert.match(reported, /刷新/);
    assert.match(reported, /已等待 1 分/);
    assert.equal(document.querySelector("#owner-beichen-duration").textContent, BEICHEN_OWNER_HINT);
    const stored = JSON.parse(localStorage.getItem("shiwen.owner.catalog.v1"));
    assert.equal(stored[entryId].jobId, jobId);
    assert.equal(stored[entryId].waitEnded, true);
  } finally {
    restoreEnvironment();
  }
});

test("reopening an entry after the wait still fills a finished 北辰 draft", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    const incomplete = { ...completeEntry, id: entryId, core: "", deep: { ...completeEntry.deep, split: "" } };
    ui.entries = [incomplete];
    ui.appreciate = "job";
    ui.jobWaits = 0;
    localStorage.setItem(
      "shiwen.owner.catalog.v1",
      JSON.stringify({
        [entryId]: {
          autoStarted: true,
          jobId,
          error: beichenTimeoutMessage(BEICHEN_WAIT_CAP_MS),
          pendingDraft: null,
          startedAt: Date.now() - BEICHEN_WAIT_CAP_MS,
          waitEnded: true,
        },
      }),
    );
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    await flush();
    const puts = calls.filter((call) => call.method === "PUT");
    assert.equal(puts.length, 1);
    const saved = JSON.parse(puts[0].body).entry;
    assert.equal(saved.core, completeEntry.core);
    assert.equal(saved.body.includes(bodyMarker), true);
    assert.equal(appreciatePosts().length, 0);
    const stored = JSON.parse(localStorage.getItem("shiwen.owner.catalog.v1"));
    assert.equal(stored[entryId].jobId, "");
    assert.equal(stored[entryId].waitEnded, false);
  } finally {
    restoreEnvironment();
  }
});

test("reopening while 北辰 is still writing keeps the job id", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    const incomplete = { ...completeEntry, id: entryId, core: "", deep: { ...completeEntry.deep, split: "" } };
    ui.entries = [incomplete];
    ui.appreciate = "job";
    ui.jobWaits = 4;
    localStorage.setItem(
      "shiwen.owner.catalog.v1",
      JSON.stringify({
        [entryId]: {
          autoStarted: true,
          jobId,
          error: "",
          pendingDraft: null,
          startedAt: Date.now() - BEICHEN_WAIT_CAP_MS,
          waitEnded: true,
        },
      }),
    );
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    await flush();
    assert.equal(appreciatePosts().length, 0);
    assert.equal(document.querySelector("#owner-beichen-wait"), null);
    const reported = document.querySelector("#owner-catalog-status").textContent;
    assert.match(reported, /可能还在写/);
    assert.match(reported, /已经写好/);
    assert.match(reported, /刷新/);
    const stored = JSON.parse(localStorage.getItem("shiwen.owner.catalog.v1"));
    assert.equal(stored[entryId].jobId, jobId);
    assert.equal(stored[entryId].waitEnded, true);
    assert.equal(calls.filter((call) => call.method === "GET" && call.target.includes("/v1/appreciate-jobs/")).length, 1);
  } finally {
    restoreEnvironment();
  }
});

test("a manual 北辰 job can still fill the draft after the page wait", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    ui.appreciate = "job";
    ui.jobWaits = 40;
    globalThis.SHIWEN_BEICHEN_POLL_MS = 20;
    globalThis.SHIWEN_BEICHEN_TIMEOUT_MS = 400;
    await openChoices(boot);
    assert.equal(document.querySelector("#beichen-long-notice").hidden, true);
    document.querySelector("#grok-appreciate").click();
    const timedOut = await waitForMatch(() => document.querySelector("#appreciate-status")?.textContent, /可能还在写/);
    assert.match(timedOut, /已经写好/);
    assert.match(timedOut, /刷新/);
    const pending = readPendingBeichen(localStorage, ownerId);
    assert.equal(pending.jobId, jobId);
    assert.equal(pending.waitEnded, true);
    assert.equal(appreciatePosts().length, 1);
    ui.jobWaits = 0;
    await boot();
    assert.match(document.querySelector("[name=core]").value, /真正要写的/);
    assert.equal(appreciatePosts().length, 1);
    assert.equal(readPendingBeichen(localStorage, ownerId), null);
  } finally {
    restoreEnvironment();
  }
});

test("a long text shows a short notice and still lets 北辰 start", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    await openChoices(boot);
    assert.equal(document.querySelector("#beichen-long-notice").hidden, true);
    assert.match(document.querySelector("#grok-hint").textContent, /约 8 分钟/);
    document.querySelector("#paste-text").value = `合在一起的几篇。${"正".repeat(BEICHEN_LONG_TEXT_CHARS)}`;
    document.querySelector("#use-paste").click();
    const notice = document.querySelector("#beichen-long-notice");
    assert.equal(notice.hidden, false);
    assert.equal(notice.textContent, BEICHEN_LONG_NOTICE);
    assert.match(document.querySelector("#grok-hint").textContent, /约 10 分钟/);
    assert.equal(document.querySelector("#grok-appreciate").disabled, false);
    ui.appreciate = "job";
    ui.jobWaits = 2;
    globalThis.SHIWEN_BEICHEN_POLL_MS = 20;
    globalThis.SHIWEN_BEICHEN_TIMEOUT_MS = 200;
    document.querySelector("#grok-appreciate").click();
    await flush();
    assert.equal(appreciatePosts().length, 1);
    await delay(400);
  } finally {
    restoreEnvironment();
  }
});

test("the owner library warns before an automatic 北辰 on a long text", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    setPageUrl(`?id=${ownerId}&new=1`);
    await boot();
    const notice = document.querySelector("#editor-beichen-long-notice");
    assert.ok(notice);
    assert.equal(notice.hidden, true);
    const body = document.querySelector("[name=body]");
    body.value = "字".repeat(BEICHEN_LONG_TEXT_CHARS);
    body.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(notice.hidden, false);
    assert.equal(notice.textContent, BEICHEN_LONG_NOTICE);
    body.value = "只有几个字。";
    body.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(notice.hidden, true);
  } finally {
    restoreEnvironment();
  }
});

test("请北辰撰写 shows the long-text notice without blocking", async () => {
  installEnvironment();
  installFetch();
  const boot = await loadBoot();
  try {
    const incomplete = {
      ...completeEntry,
      id: entryId,
      core: "",
      body: "字".repeat(BEICHEN_LONG_TEXT_CHARS),
      deep: { ...completeEntry.deep, split: "" },
    };
    ui.entries = [incomplete];
    ui.appreciate = "job";
    ui.jobWaits = 3;
    globalThis.SHIWEN_BEICHEN_POLL_MS = 20;
    globalThis.SHIWEN_BEICHEN_TIMEOUT_MS = 250;
    setPageUrl(`?id=${ownerId}&e=${entryId}`);
    await boot();
    await flush();
    const notice = document.querySelector("#owner-beichen-long-notice");
    assert.ok(notice);
    assert.equal(notice.textContent, BEICHEN_LONG_NOTICE);
    assert.match(document.querySelector("#owner-beichen-duration").textContent, /约 10 分钟/);
    assert.equal(document.querySelector("#owner-beichen").disabled, false);
    document.querySelector("#owner-beichen").click();
    await flush();
    assert.equal(appreciatePosts().length, 1);
    await delay(500);
  } finally {
    restoreEnvironment();
  }
});
