import { AUTO_NOTE } from "./fields.js";

const PAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_KEY = "shiwen.owner.catalog.v1";
const CATALOG_ADDED_ID = "catalog-added";

export const APPRECIATION_FIELDS = ["core", "points", "quotes", "writingTips", "howToUse"];
export const DEEP_FIELDS = ["split", "paragraph", "era", "sentence", "themes", "question"];
export const MIN_ARTICLE_CHARS = 80;
export const MAX_ARTICLE_CHARS = 16000;
export const ARTICLE_TOO_SHORT = "这篇文章太短，无法生成自动赏析。请更换一篇完整文章，或改为按小标题整理。";
export const ARTICLE_TOO_LONG = "这篇文章过长，自动赏析无法读完。请删至一万六千字以内再试，或改为按小标题整理。";
export const BEICHEN_FAILED = "北辰未能将赏析回传到网页。";
export const BEICHEN_NO_JOB = "北辰未能开始。";
export const BEICHEN_WAIT_CAP_MS = 8 * 60 * 1000;
export const BEICHEN_LONG_WAIT_CAP_MS = 10 * 60 * 1000;
// 四千字大约是两篇以上拼在一起。约六千八百字的合集算长文；单篇时评通常更短，不提示。
export const BEICHEN_LONG_TEXT_CHARS = 4000;
export const QIMING_USUAL = "通常大约一两分钟内。";
export const FUXING_USUAL = "用时取决于你自己的模型和电脑，没有固定时长。";
export const QIMING_CHOICE_HINT = `由本站自带的模型撰写。速度较快，深度略逊于北辰。${QIMING_USUAL}`;
export const FUXING_CHOICE_HINT = `用你自己的 AI 写赏析。${FUXING_USUAL}`;
export const BEICHEN_STILL_WAITING = "刚才查询，保存服务仍显示为等待，尚未写回。";
export const APPRECIATE_UNSAVED = "当前尚未保存。";
export const BEICHEN_OWNER_PENDING = "写完后填入本则，供你核对。确认之前不会进入公开目录。";
export const BEICHEN_LONG_NOTICE =
  "这篇文章比较长，或是几篇放在一起，北辰可能要更久，也更容易用完等待时间。若这一页先停下来，刷新或稍后再打开，仍可取回已经写好的稿。";

export function beichenTextChars(text) {
  return [...String(text ?? "")].length;
}

export function isLongBeichenText(text) {
  return beichenTextChars(text) >= BEICHEN_LONG_TEXT_CHARS;
}

export function beichenCapMs(text = "") {
  return isLongBeichenText(text) ? BEICHEN_LONG_WAIT_CAP_MS : BEICHEN_WAIT_CAP_MS;
}

export function beichenUsualCopy(capMs = BEICHEN_WAIT_CAP_MS) {
  const minutes = Math.max(1, Math.round(Number(capMs) / 60000));
  return `通常大约 2 到 5 分钟。本页最多等待约 ${minutes} 分钟。`;
}

export const BEICHEN_USUAL = beichenUsualCopy(BEICHEN_WAIT_CAP_MS);
export const BEICHEN_API_USUAL = "通常大约半分钟到两分钟。";

export function beichenChoiceHint(text = "", mode = "grok") {
  if (mode === "api") {
    return `由云端大模型直连撰写。赏析更为深入，将使用管理员的云端模型额度。${BEICHEN_API_USUAL}`;
  }
  return `由「文章视频分析」撰写。赏析更为深入，完成较慢，将使用管理员的 Grok Bot 额度。${beichenUsualCopy(beichenCapMs(text))}`;
}

export function beichenOwnerHint(text = "", mode = "grok") {
  if (mode === "api") {
    return `${BEICHEN_API_USUAL}请北辰撰写后，本页会等待返回。确认之前不会进入公开目录。`;
  }
  return `${beichenUsualCopy(beichenCapMs(text))}请北辰撰写后，本页会等待写回。确认之前不会进入公开目录。`;
}

export const BEICHEN_CHOICE_HINT = beichenChoiceHint();
export const BEICHEN_OWNER_HINT = beichenOwnerHint();

export function formatWaitDuration(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safe / 1000);
  if (totalSeconds <= 0) return "不到 1 秒";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return `${seconds} 秒`;
  if (seconds === 0) return `${minutes} 分钟`;
  return `${minutes} 分 ${seconds} 秒`;
}

export function waitedLabel(ms) {
  const phrase = formatWaitDuration(ms);
  return phrase.startsWith("不到") ? `已等待${phrase}` : `已等待 ${phrase}`;
}

export function beichenTimeoutMessage(elapsedMs) {
  return `${waitedLabel(elapsedMs)}，这一页先停止等待。北辰可能还在写，也可能已经写好。刷新本页，或稍后再打开，仍可取回已经写好的稿。`;
}

export const BEICHEN_TIMEOUT = beichenTimeoutMessage(BEICHEN_WAIT_CAP_MS);

export class BeichenWaitEnded extends Error {
  constructor(elapsedMs) {
    super(beichenTimeoutMessage(elapsedMs));
    this.name = "BeichenWaitEnded";
    this.elapsedMs = elapsedMs;
  }
}

export function beichenWaitEnded(error) {
  return Boolean(error && error.name === "BeichenWaitEnded");
}

export function ownerJobAfterWait(state, error) {
  const current = state && typeof state === "object" ? state : {};
  if (beichenWaitEnded(error)) {
    return {
      jobId: String(current.jobId || ""),
      error: error.message,
      waitEnded: true,
      startedAt: Number(current.startedAt) || 0,
    };
  }
  return {
    jobId: "",
    error: error && error.message ? error.message : BEICHEN_FAILED,
    waitEnded: false,
    startedAt: 0,
  };
}

export function appreciationWaitCopy(engine, phase = "started", text = "", mode = "grok") {
  if (engine === "grok") {
    if (mode === "api") {
      return {
        summary: "已开始请北辰撰写。请求已发往云端模型，写完或失败才会回到本页。",
        usual: BEICHEN_API_USUAL,
      };
    }
    const usual = beichenUsualCopy(beichenCapMs(text));
    if (phase === "accepted") {
      return {
        summary: "已通知北辰开始撰写。这只表示已经开始，尚未完成。本页正在等待回传。",
        usual,
      };
    }
    return {
      summary: "正在请北辰开始撰写。要等保存服务接下，才算已经开始。",
      usual,
    };
  }
  if (engine === "local") {
    return {
      summary: "已开始请辅星撰写。请求已经发到你自己的模型，写完或连不上才会回到本页。中间没有更细的进度。",
      usual: FUXING_USUAL,
    };
  }
  return {
    summary: "已开始请启明撰写。请求已经发出，写完或失败才会回到本页。中间没有更细的进度。",
    usual: QIMING_USUAL,
  };
}

export function beichenTimeoutMs(text = "") {
  const value = Number(globalThis.SHIWEN_BEICHEN_TIMEOUT_MS);
  if (Number.isFinite(value) && value >= 0) return value;
  return beichenCapMs(text);
}

export const PUBLISH_INSTRUCTIONS =
  "这只是准备好的文件，网站还没有改。请另开拉取请求，不要直接推送到 main，也不要自动合并。站长核对并同意之前，不要合并。公开页面不要放「正文」全文，只保留短引和原文链接。不要新建同题共读。不需要新的密钥，也不用重新部署保存服务。";

const BADGES = {
  full: ["已读原文", "full"],
  partial: ["暂按摘录", "partial"],
  own: ["手写录入", "own"],
  upload: ["文档导入", "own"],
  url: ["已读原文", "full"],
};

const FOOTER =
  "赏析笔记按 <a href=\"../LICENSE\">CC BY 4.0</a> 开源。原文版权归原作者和原媒体，请点击各则中的链接阅读全文。本项目不转载原文，也不收录英文内容或社交平台上的英文帖文。";

export function normalizePageId(value) {
  const id = String(value || "").trim();
  return PAGE_ID.test(id) ? id.toLowerCase() : "";
}

export function ownerLibraryId() {
  if (typeof window === "undefined") return "";
  return normalizePageId(window.SHIWEN_OWNER_LIBRARY_ID);
}

export function isOwnerLibrary(pageId, configured = ownerLibraryId()) {
  const expected = normalizePageId(configured);
  if (!expected) return false;
  return normalizePageId(pageId) === expected;
}

export function appreciationComplete(entry) {
  if (!entry || typeof entry !== "object") return false;
  const deep = entry.deep && typeof entry.deep === "object" ? entry.deep : {};
  return (
    APPRECIATION_FIELDS.every((key) => String(entry[key] || "").trim()) &&
    DEEP_FIELDS.every((key) => String(deep[key] || "").trim())
  );
}

export function shouldAutoStartBeichen({ pageId, entry, firstSave, canEdit, configuredId } = {}) {
  if (!firstSave || !canEdit) return false;
  if (!isOwnerLibrary(pageId, configuredId)) return false;
  if (appreciationComplete(entry)) return false;
  return true;
}

export function beichenSourceText(entry) {
  return String(entry?.body || "").replace(/\u0000/g, "").trim();
}

export function beichenStartBlock(entry) {
  const count = [...beichenSourceText(entry)].length;
  if (count < MIN_ARTICLE_CHARS) return ARTICLE_TOO_SHORT;
  if (count > MAX_ARTICLE_CHARS) return ARTICLE_TOO_LONG;
  return "";
}

export function beichenPollInterval() {
  const value = Number(globalThis.SHIWEN_BEICHEN_POLL_MS);
  if (Number.isFinite(value) && value >= 0) return value;
  return 4000;
}

export async function pollBeichenJob(readJob, options = {}) {
  const timeoutMs = options.timeoutMs ?? beichenTimeoutMs();
  const intervalMs = options.intervalMs ?? beichenPollInterval();
  const now = options.now || (() => Date.now());
  const wait = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : null;
  const started = now();
  const clockStart = Number.isFinite(options.startedAt) && options.startedAt > 0 ? options.startedAt : started;
  let elapsedMs = 0;
  for (;;) {
    const job = await readJob();
    if (job?.status === "done" && job.draft && job.draft.core) return job.draft;
    if (job?.status === "failed") throw new Error(job.error || BEICHEN_FAILED);
    elapsedMs = Math.max(0, now() - started);
    if (elapsedMs >= timeoutMs) break;
    if (onStatus) onStatus({ status: String(job?.status || ""), elapsedMs });
    await wait(intervalMs);
    elapsedMs = Math.max(0, now() - started);
    if (elapsedMs >= timeoutMs) break;
  }
  throw new BeichenWaitEnded(Math.max(0, elapsedMs + (started - clockStart)));
}

export function readOwnerCatalogState(storage) {
  try {
    const data = JSON.parse(storage.getItem(STATE_KEY) || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return data;
  } catch {
    return {};
  }
}

export function writeOwnerCatalogEntry(storage, entryId, patch) {
  const data = readOwnerCatalogState(storage);
  const current = data[entryId] && typeof data[entryId] === "object" ? data[entryId] : {};
  data[entryId] = { ...current, ...patch };
  storage.setItem(STATE_KEY, JSON.stringify(data));
  return data[entryId];
}

const PENDING_KEY = "shiwen.beichen.pending.v1";

export function readPendingBeichen(storage, pageId = "") {
  try {
    const data = JSON.parse(storage.getItem(PENDING_KEY) || "null");
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (!data.jobId) return null;
    if (pageId && data.pageId !== pageId) return null;
    return data;
  } catch {
    return null;
  }
}

export function writePendingBeichen(storage, record) {
  const extras = record && record.extras && typeof record.extras === "object" && !Array.isArray(record.extras) ? record.extras : {};
  const next = {
    pageId: String(record?.pageId || ""),
    jobId: String(record?.jobId || ""),
    startedAt: Number(record?.startedAt) || 0,
    waitEnded: Boolean(record?.waitEnded),
    text: String(record?.text || ""),
    extras,
  };
  storage.setItem(PENDING_KEY, JSON.stringify(next));
  return next;
}

export function clearPendingBeichen(storage) {
  storage.removeItem(PENDING_KEY);
}

export function publicEssayFile(entry) {
  const compiled = String(entry?.compiledAt || "").trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(compiled) ? compiled.replace(/-/g, "") : "undated";
  const raw = String(entry?.id || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const suffix = raw.slice(0, 8) || "note";
  return `essays/${date}-${suffix}.html`;
}

export function catalogBadge(entry) {
  return BADGES[entry?.badge] || BADGES.own;
}

export function catalogItemFromEntry(entry) {
  const [badgeLabel, badgeClass] = catalogBadge(entry);
  const compiled = String(entry?.compiledAt || "").trim();
  return {
    href: publicEssayFile(entry),
    title: String(entry?.title || "").trim() || "未命名",
    badgeLabel,
    badgeClass,
    date: /^\d{4}-\d{2}-\d{2}$/.test(compiled) ? compiled : "",
  };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineHtml(text) {
  return escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function safeHttpUrl(url) {
  try {
    const parsed = new URL(String(url || "").trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.toString();
  } catch {
    return "";
  }
  return "";
}

function paragraphsHtml(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const lines = raw.split(/\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length >= 2 && lines.every((line) => /^\d+[.、)]\s+/.test(line))) {
    const items = lines.map((line) => `<li>${inlineHtml(line.replace(/^\d+[.、)]\s+/, ""))}</li>`).join("");
    return `<ol>${items}</ol>`;
  }
  if (lines.length >= 2 && lines.every((line) => /^[-*]\s+/.test(line))) {
    const items = lines.map((line) => `<li>${inlineHtml(line.replace(/^[-*]\s+/, ""))}</li>`).join("");
    return `<ul>${items}</ul>`;
  }
  const blocks = raw.includes("\n\n") ? raw.split(/\n{2,}/) : [raw];
  return blocks
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const quote = block.replace(/^(?:>\s?)+/, "");
      if (quote !== block) return `<blockquote><p>${inlineHtml(quote)}</p></blockquote>`;
      return `<p>${inlineHtml(block)}</p>`;
    })
    .join("");
}

function quotesHtml(text) {
  const blocks = String(text || "")
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks
    .map((block) => {
      const lines = block
        .split(/\n/)
        .map((line) => line.replace(/^>\s?/, "").trim())
        .filter(Boolean);
      let cite = "";
      if (lines.length > 1 && /^[—–-]{1,2}/.test(lines[lines.length - 1])) cite = lines.pop();
      const body = `<p>${inlineHtml(lines.join(""))}</p>`;
      const cited = cite ? `<p>${inlineHtml(cite)}</p>` : "";
      return `<blockquote>${body}${cited}</blockquote>`;
    })
    .join("\n");
}

function sentenceHtml(text) {
  const lines = String(text || "").split(/\n/);
  const index = lines.findIndex((line) => line.trim().startsWith("思维招式"));
  if (index <= 0) return paragraphsHtml(text);
  const quote = lines.slice(0, index).join("").trim();
  const method = lines.slice(index).join("").trim();
  return `<blockquote><p>${inlineHtml(quote)}</p></blockquote>\n  <p>${inlineHtml(method)}</p>`;
}

function themesHtml(text) {
  const blocks = String(text || "")
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  const items = [];
  for (const block of blocks) {
    const lines = block.split(/\n/).map((line) => line.trim()).filter(Boolean);
    const numbered = (lines[0] || "").match(/^\d+[.、)]\s+([\s\S]+)$/);
    if (!numbered) return paragraphsHtml(text);
    const rest = lines.slice(1).map((line) => inlineHtml(line)).join("<br>");
    items.push(`<li>${inlineHtml(numbered[1])}${rest ? `<br>${rest}` : ""}</li>`);
  }
  if (!items.length) return paragraphsHtml(text);
  return `<ol>${items.join("")}</ol>`;
}

function sectionHtml(title, inner) {
  if (!String(inner || "").trim()) return "";
  return `<section class="section"><h2>${title}</h2>${inner}</section>\n`;
}

function publicNote(entry) {
  const body = String(entry?.body || "").trim();
  return String(entry?.source?.note || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && line !== AUTO_NOTE && line !== body);
}

function textWithLinks(text) {
  const raw = String(text || "");
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  let html = "";
  let match = pattern.exec(raw);
  while (match) {
    html += escapeHtml(raw.slice(last, match.index));
    const clean = match[0].replace(/[)\]）】。，、；：！？,.]+$/u, "");
    const trailing = match[0].slice(clean.length);
    const href = safeHttpUrl(clean);
    html += href
      ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(href)}</a>`
      : escapeHtml(match[0]);
    html += escapeHtml(trailing);
    last = match.index + match[0].length;
    match = pattern.exec(raw);
  }
  return html + escapeHtml(raw.slice(last));
}

function sourceBoxHtml(entry) {
  const source = entry?.source && typeof entry.source === "object" ? entry.source : {};
  const parts = [];
  const bits = [source.media, source.date, source.author].map((bit) => String(bit || "").trim()).filter(Boolean);
  if (bits.length) {
    const rendered = bits
      .map((bit) => (/^\d{4}-\d{2}-\d{2}$/.test(bit) ? `<span class="date">${escapeHtml(bit)}</span>` : escapeHtml(bit)))
      .join("，");
    parts.push(`<p><strong>来源：</strong>${rendered}。</p>`);
  }
  const href = safeHttpUrl(source.url);
  if (href) parts.push(`<p>原文：<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(href)}</a></p>`);
  for (const line of publicNote(entry)) parts.push(`<p>${textWithLinks(line)}</p>`);
  const compiled = String(entry?.compiledAt || "").trim();
  if (compiled) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(compiled) ? `<span class="date">${escapeHtml(compiled)}</span>` : escapeHtml(compiled);
    parts.push(`<p><strong>整理：</strong>${date}（北京时间）。</p>`);
  }
  const group = String(entry?.groupLabel || "").trim();
  if (group) parts.push(`<p>组别：${escapeHtml(group)}</p>`);
  if (!parts.length) parts.push("<p>本则由作者自行整理。</p>");
  return `<div class="source-box">\n        ${parts.join("\n        ")}\n      </div>`;
}

function pagerHtml({ prev, next } = {}) {
  const prevHtml = prev?.href
    ? `<a class="prev" href="${escapeHtml(prev.href)}">上一则：${escapeHtml(prev.title || "")}</a>`
    : "<span></span>";
  const nextHtml = next?.href
    ? `<a class="next" href="${escapeHtml(next.href)}">下一则：${escapeHtml(next.title || "")}</a>`
    : "<span></span>";
  return `<div class="pager">${prevHtml}${nextHtml}</div>`;
}

function deepHtml(entry) {
  const deep = entry?.deep && typeof entry.deep === "object" ? entry.deep : {};
  const blocks = [
    ["对口拆题", paragraphsHtml(deep.split)],
    ["素材入段", paragraphsHtml(deep.paragraph)],
    ["时代接口", paragraphsHtml(deep.era)],
    ["可迁移的思辨句", sentenceHtml(deep.sentence)],
    ["可用主题", themesHtml(deep.themes)],
    ["今日一问", paragraphsHtml(deep.question)],
  ].filter(([, html]) => String(html || "").trim());
  if (!blocks.length) return "";
  const inner = blocks.map(([title, html]) => `  <h3>${title}</h3>\n  ${html}`).join("\n");
  return `<div class="deep">\n  <h2>写作上怎么用（补充角度）</h2>\n${inner}\n</div>\n`;
}

export function renderPublicEssay(entry, neighbors = {}) {
  const title = String(entry?.title || "").trim() || "未命名";
  const [badgeLabel, badgeClass] = catalogBadge(entry);
  const article = [
    sectionHtml("核心观点", paragraphsHtml(entry?.core)),
    sectionHtml("叙述要点", paragraphsHtml(entry?.points)),
    sectionHtml("可背句", quotesHtml(entry?.quotes)),
    sectionHtml("写法提示", paragraphsHtml(entry?.writingTips)),
    sectionHtml("这一则可以怎么用", paragraphsHtml(entry?.howToUse)),
    deepHtml(entry),
  ].join("");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<script src="../js/theme-boot.js"></script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · 时文细读站</title>
<link rel="stylesheet" href="../css/style.css">

</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<nav class="site-nav" aria-label="站点导航">
  <div class="nav-inner">
    <a class="brand" href="../index.html">时文细读站<span class="brand-hint">回首页</span></a>
    <ul>
      <li><a href="../index.html">目录</a></li>
      <li><a href="../timu.html">按题找</a></li>
      <li><a href="../about.html">关于</a></li>
    </ul>
  </div>
</nav>
<main id="main" class="wrap">
  <article>
    <header class="article-head">
      <h1>${escapeHtml(title)}</h1>
      <p class="read-status"><span class="badge ${badgeClass}">${escapeHtml(badgeLabel)}</span></p>
      ${sourceBoxHtml(entry)}
    </header>
    ${article}
  </article>
  ${pagerHtml(neighbors)}
</main>

<footer class="site-foot">
  <p>${FOOTER}</p>
  <p class="friend-links">友情链接：<a href="https://gxwtf.cn" target="_blank" rel="noopener noreferrer">广学社</a></p>
</footer>
<script type="module" src="../js/site.js"></script>
</body>
</html>
`;
}

function itemLi(item) {
  return `<li><a href="${escapeHtml(item.href)}">${escapeHtml(item.title)}</a> <span class="badge ${item.badgeClass}">${escapeHtml(item.badgeLabel)}</span></li>`;
}

export function catalogSectionHtml(item) {
  const heading = item.date
    ? `<h3>续收（<span class="date">${escapeHtml(item.date)}</span>）</h3>`
    : "<h3>续收</h3>";
  return `<section class="issue" id="${CATALOG_ADDED_ID}">\n  ${heading}\n  <p class="issue-desc">另行收入的赏析。每则只作短引，并给出原文链接。</p>\n  <ol>${itemLi(item)}</ol>\n</section>\n`;
}

export function catalogLinks(indexHtml) {
  const found = [];
  const pattern = /<a href="(essays\/[a-z0-9-]+\.html)">([^<]*)<\/a>/g;
  let match = pattern.exec(indexHtml);
  while (match) {
    found.push({ href: match[1], title: match[2] });
    match = pattern.exec(indexHtml);
  }
  return found;
}

function uniqueLinks(indexHtml) {
  const links = [];
  for (const item of catalogLinks(indexHtml)) {
    if (!links.some((existing) => existing.href === item.href)) links.push(item);
  }
  return links;
}

export function previousCatalogItem(indexHtml, href) {
  const links = uniqueLinks(indexHtml);
  const at = links.findIndex((item) => item.href === href);
  if (at > 0) return links[at - 1];
  if (at === 0) return null;
  return links.at(-1) || null;
}

function withCatalogCount(html) {
  const count = uniqueLinks(html).length;
  return html.replace(/目前收录 \d+ 则/, `目前收录 ${count} 则`);
}

export function insertCatalogEntry(indexHtml, item) {
  let html = String(indexHtml || "");
  const href = String(item?.href || "");
  if (!href) return html;
  const existing = new RegExp(`<li><a href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">[\\s\\S]*?</li>`);
  if (existing.test(html)) {
    html = html.replace(existing, itemLi(item));
  } else if (html.includes(`id="${CATALOG_ADDED_ID}"`)) {
    const start = html.indexOf(`id="${CATALOG_ADDED_ID}"`);
    const close = html.indexOf("</ol>", start);
    if (close >= 0) html = html.slice(0, close) + itemLi(item) + html.slice(close);
    else html += catalogSectionHtml(item);
  } else {
    const at = html.lastIndexOf("</main>");
    const section = catalogSectionHtml(item);
    html = at < 0 ? `${html}\n${section}` : `${html.slice(0, at)}${section}${html.slice(at)}`;
  }
  return withCatalogCount(html);
}

export function patchNextPager(html, next) {
  const link = `<a class="next" href="${escapeHtml(next?.href || "")}">下一则：${escapeHtml(next?.title || "")}</a>`;
  if (!/<div class="pager">/.test(html)) {
    const at = html.lastIndexOf("</main>");
    const pager = `<div class="pager"><span></span>${link}</div>\n`;
    return at < 0 ? `${html}\n${pager}` : `${html.slice(0, at)}${pager}${html.slice(at)}`;
  }
  return html.replace(/<div class="pager">([\s\S]*?)<\/div>/, (_full, inner) => {
    if (/class="next"/.test(inner)) {
      return `<div class="pager">${inner.replace(/<a class="next" href="[^"]*">[\s\S]*?<\/a>/, link)}</div>`;
    }
    if (/<span><\/span>\s*$/.test(inner)) {
      return `<div class="pager">${inner.replace(/<span><\/span>\s*$/, link)}</div>`;
    }
    return `<div class="pager">${inner}${link}</div>`;
  });
}

export function buildPublishBundle({ entry, indexHtml = "", previousHtml = "" } = {}) {
  const file = publicEssayFile(entry);
  const item = catalogItemFromEntry(entry);
  const warnings = [];
  const files = [];
  if (indexHtml) {
    const earlier = previousCatalogItem(indexHtml, file);
    const prev = earlier ? { href: `../${earlier.href}`, title: earlier.title } : null;
    files.push({ path: file, contents: renderPublicEssay(entry, { prev }) });
    files.push({ path: "index.html", contents: insertCatalogEntry(indexHtml, item) });
    if (earlier && previousHtml) {
      files.push({
        path: earlier.href,
        contents: patchNextPager(previousHtml, { href: `../${file}`, title: item.title }),
      });
    } else if (earlier) {
      warnings.push("没有读到上一则页面。拉取请求里还要给它补上「下一则」链接。");
    }
  } else {
    files.push({ path: file, contents: renderPublicEssay(entry, {}) });
    files.push({ path: "catalog-snippet.html", contents: catalogSectionHtml(item) });
    warnings.push("没有读到首页目录。请把 catalog-snippet.html 放进 index.html 的目录末尾，并把「目前收录」的则数加一。");
  }
  return {
    essayPath: file,
    files,
    warnings,
    instructions: PUBLISH_INSTRUCTIONS,
  };
}

export function publishRequestPayload(bundle) {
  return {
    kind: "shiwen-public-catalog-request",
    instructions: bundle.instructions,
    warnings: bundle.warnings || [],
    files: bundle.files,
  };
}
