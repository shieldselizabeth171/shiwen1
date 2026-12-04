import { el } from "./dom.js";

const BADGES = {
  full: ["已读原文", "full"],
  partial: ["暂按摘录", "partial"],
  own: ["手写录入", "own"],
  upload: ["文档导入", "own"],
  url: ["已读原文", "full"],
};

export function badgeParts(badge) {
  return BADGES[badge] || BADGES.own;
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.toString();
  } catch {
    return "";
  }
  return "";
}

function appendInline(parent, text) {
  const pattern = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parent.append(text.slice(last, match.index));
    parent.append(el("strong", { text: match[1] }));
    last = match.index + match[0].length;
  }
  if (last < text.length) parent.append(text.slice(last));
}

function inline(text) {
  const span = el("span");
  appendInline(span, text);
  return span;
}

function blocksOf(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return [];
  if (trimmed.includes("\n\n")) return trimmed.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  return trimmed.split(/\n/).map((part) => part.trim()).filter(Boolean);
}

export function fillText(parent, text) {
  const raw = String(text || "").trim();
  if (!raw) return;
  const lines = raw
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length >= 2 && lines.every((line) => /^\d+[.、)]\s+/.test(line))) {
    parent.append(el("ol", {}, lines.map((line) => el("li", {}, [inline(line.replace(/^\d+[.、)]\s+/, ""))]))));
    return;
  }
  if (lines.length >= 2 && lines.every((line) => /^[-*]\s+/.test(line))) {
    parent.append(el("ul", {}, lines.map((line) => el("li", {}, [inline(line.replace(/^[-*]\s+/, ""))]))));
    return;
  }
  for (const block of blocksOf(raw)) {
    const quote = block.replace(/^(?:>\s?)+/, "");
    if (quote !== block) parent.append(el("blockquote", {}, [el("p", {}, [inline(quote)])]));
    else parent.append(el("p", {}, [inline(block)]));
  }
}

function fillQuotes(parent, text) {
  const blocks = String(text || "")
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  for (const block of blocks) {
    const lines = block
      .split(/\n/)
      .map((line) => line.replace(/^>\s?/, "").trim())
      .filter(Boolean);
    const quote = el("blockquote");
    const cite = lines.length > 1 && /^[—–-]{1,2}/.test(lines[lines.length - 1]) ? lines.pop() : "";
    quote.append(el("p", {}, [inline(lines.join("\n"))]));
    if (cite) quote.append(el("p", { text: cite }));
    parent.append(quote);
  }
}

function appendLinkedText(parent, text) {
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parent.append(text.slice(last, match.index));
    const raw = match[0];
    const trimmed = raw.replace(/[)\]）】。，、；：！？,.]+$/u, "");
    const href = safeUrl(trimmed);
    if (href) parent.append(el("a", { href, rel: "noopener noreferrer", target: "_blank", text: trimmed }));
    else parent.append(trimmed);
    const trailing = raw.slice(trimmed.length);
    if (trailing) parent.append(trailing);
    last = match.index + raw.length;
  }
  if (last < text.length) parent.append(text.slice(last));
}

function appendNote(parent, note) {
  const blocks = String(note || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const block of blocks) {
    const line = el("p");
    appendLinkedText(line, block);
    parent.append(line);
  }
}

function sourceBox(entry) {
  const source = entry.source || {};
  const box = el("div", { class: "source-box" });
  if (source.media || source.date || source.author) {
    const line = el("p");
    line.append(el("strong", { text: "来源：" }));
    line.append([source.media, source.date, source.author].filter(Boolean).join("，") + "。");
    box.append(line);
  }
  const href = safeUrl(source.url);
  if (href) {
    const line = el("p");
    line.append("原文：");
    line.append(el("a", { href, rel: "noopener noreferrer", target: "_blank", text: href }));
    box.append(line);
  }
  if (source.note) appendNote(box, source.note);
  if (entry.compiledAt) {
    const line = el("p");
    line.append(el("strong", { text: "整理：" }));
    line.append(`${entry.compiledAt}（北京时间）。`);
    box.append(line);
  }
  if (entry.groupLabel) box.append(el("p", { text: `组别：${entry.groupLabel}` }));
  if (!box.childNodes.length) box.append(el("p", { text: "本则由作者自行整理。" }));
  return box;
}

export function renderEntry(entry) {
  const [label, kind] = badgeParts(entry.badge);
  const article = el("article");
  const heading = el("h1");
  heading.append(entry.title || "未命名", " ");
  heading.append(el("span", { class: `badge ${kind}`, text: label }));
  article.append(el("header", { class: "article-head" }, [heading, sourceBox(entry)]));
  const sections = [
    ["核心观点", entry.core, "text"],
    ["叙述要点", entry.points, "text"],
    ["可背句", entry.quotes, "quotes"],
    ["写法提示", entry.writingTips, "text"],
    ["这一则可以怎么用", entry.howToUse, "text"],
    ["正文", entry.body, "text"],
  ];
  for (const [title, value, mode] of sections) {
    if (!String(value || "").trim()) continue;
    const section = el("section", { class: "section" });
    section.append(el("h2", { text: title }));
    if (mode === "quotes") fillQuotes(section, value);
    else fillText(section, value);
    article.append(section);
  }
  const deep = entry.deep || {};
  const extras = [
    ["对口拆题", deep.split],
    ["素材入段", deep.paragraph],
    ["时代接口", deep.era],
    ["可迁移的思辨句", deep.sentence],
    ["可用主题", deep.themes],
    ["今日一问", deep.question],
  ].filter(([, value]) => String(value || "").trim());
  if (extras.length) {
    const box = el("div", { class: "deep" });
    box.append(el("h2", { text: "写作上怎么用（补充角度）" }));
    for (const [title, value] of extras) {
      box.append(el("h3", { text: title }));
      fillText(box, value);
    }
    article.append(box);
  }
  return article;
}
