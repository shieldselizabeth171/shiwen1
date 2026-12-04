const CANONICAL_SECTIONS = [
  ["核心观点", "core"],
  ["叙述要点", "points"],
  ["可背句", "quotes"],
  ["写法提示", "writingTips"],
  ["这一则可以怎么用", "howToUse"],
  ["对口拆题", "split"],
  ["素材入段", "paragraph"],
  ["时代接口", "era"],
  ["可迁移的思辨句", "sentence"],
  ["可用主题", "themes"],
  ["今日一问", "question"],
  ["正文", "body"],
  ["原文", "body"],
  ["来源", "source"],
];

/**
 * 近义说法 → 栏目键。只收录会单独成行，或写在行首并紧跟冒号的小标题。
 * 以后增补时，在对应栏目下加一行即可；不要把正文里常见的普通词语收进来。
 * 规范名已在 CANONICAL_SECTIONS 中，此处不重复。
 */
const HEADING_ALIASES = {
  // 核心观点
  主要观点: "core",
  中心论点: "core",
  核心论点: "core",
  文章观点: "core",
  主旨: "core",
  中心思想: "core",
  // 叙述要点
  内容要点: "points",
  行文脉络: "points",
  文章结构: "points",
  论证思路: "points",
  要点梳理: "points",
  // 可背句
  好句: "quotes",
  佳句: "quotes",
  金句: "quotes",
  名句摘抄: "quotes",
  可背句子: "quotes",
  精彩语句: "quotes",
  // 写法提示
  写作手法: "writingTips",
  写作技巧: "writingTips",
  写法分析: "writingTips",
  表达技巧: "writingTips",
  写作借鉴: "writingTips",
  // 这一则可以怎么用
  素材运用: "howToUse",
  适用话题: "howToUse",
  作文运用: "howToUse",
  // 正文（「正文」「原文」已是规范名）
  全文: "body",
  // 来源（「来源」已是规范名）
  出处: "source",
};

const HEADING_INDEX = new Map(CANONICAL_SECTIONS);
for (const [name, key] of Object.entries(HEADING_ALIASES)) {
  if (!HEADING_INDEX.has(name)) HEADING_INDEX.set(name, key);
}
const HEADING_NAMES = [...HEADING_INDEX.keys()].sort((a, b) => b.length - a.length);

const APPRECIATION_LABEL = {
  core: "核心观点",
  points: "叙述要点",
  quotes: "可背句",
  writingTips: "写法提示",
  howToUse: "这一则可以怎么用",
  split: "对口拆题",
  paragraph: "素材入段",
  era: "时代接口",
  sentence: "可迁移的思辨句",
  themes: "可用主题",
  question: "今日一问",
};

const BRACKET_PAIRS = [
  ["【", "】"],
  ["〔", "〕"],
  ["［", "］"],
  ["[", "]"],
];

const HEADING_MAX_CHARS = 20;

const DEEP_KEYS = ["split", "paragraph", "era", "sentence", "themes", "question"];

export function todayShanghai(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function emptyDraft(extras = {}) {
  return {
    title: extras.title || "",
    badge: extras.badge || "own",
    compiledAt: extras.compiledAt || todayShanghai(),
    groupLabel: extras.groupLabel || "",
    core: "",
    points: "",
    quotes: "",
    writingTips: "",
    howToUse: "",
    body: "",
    source: {
      media: extras.media || "",
      date: extras.date || "",
      author: extras.author || "",
      url: extras.url || "",
      note: extras.note || "",
    },
    deep: {
      split: "",
      paragraph: "",
      era: "",
      sentence: "",
      themes: "",
      question: "",
    },
  };
}

function stripLeadingIndex(text) {
  let current = text.trim();
  const patterns = [
    /^[（(][一二三四五六七八九十百零〇两0-9]{1,4}[）)]\s*/,
    /^[一二三四五六七八九十百零〇两]{1,4}[、.．]\s*/,
    /^\d{1,3}[、.．]\s*/,
    /^第[一二三四五六七八九十百零〇两0-9]{1,4}(?:部分|章|节|篇)\s*[：:、.．]?\s*/,
  ];
  for (let pass = 0; pass < 2; pass += 1) {
    const next = patterns.reduce((value, pattern) => value.replace(pattern, ""), current).trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

function unwrapBrackets(text) {
  const trimmed = text.trim();
  for (const [open, close] of BRACKET_PAIRS) {
    if (
      trimmed.startsWith(open) &&
      trimmed.endsWith(close) &&
      trimmed.length > open.length + close.length
    ) {
      return trimmed.slice(open.length, -close.length).trim();
    }
  }
  return trimmed;
}

function unwrapBold(text) {
  const trimmed = text.trim();
  const unwrapped = trimmed.replace(/^\*\*(.+)\*\*$/, "$1").trim();
  return unwrapped || trimmed;
}

function normalizeLabel(text) {
  let current = unwrapBold(text);
  current = stripLeadingIndex(current);
  current = unwrapBold(current);
  current = unwrapBrackets(current);
  current = unwrapBold(current);
  current = stripLeadingIndex(current);
  current = unwrapBrackets(current);
  return current.replace(/[：:]\s*$/, "").trim();
}

function headingNameAtStart(text) {
  for (const name of HEADING_NAMES) {
    if (text.startsWith(name)) return name;
  }
  return "";
}

function matchInline(text) {
  let current = text.trim();
  let openedBold = false;
  if (current.startsWith("**")) {
    current = current.slice(2);
    openedBold = true;
  }
  current = stripLeadingIndex(current);
  if (!openedBold && current.startsWith("**")) {
    current = current.slice(2);
    openedBold = true;
  }
  let closeBracket = "";
  for (const [open, close] of BRACKET_PAIRS) {
    if (current.startsWith(open)) {
      current = current.slice(open.length);
      closeBracket = close;
      break;
    }
  }
  const name = headingNameAtStart(current);
  if (!name) return null;
  let rest = current.slice(name.length);
  if (closeBracket) {
    if (!rest.startsWith(closeBracket)) return null;
    rest = rest.slice(closeBracket.length);
  }
  if (openedBold && rest.startsWith("**")) {
    rest = rest.slice(2);
    openedBold = false;
  }
  if (!rest.startsWith("：") && !rest.startsWith(":")) return null;
  let content = rest.slice(1).replace(/^\s+/, "");
  if (openedBold && content.startsWith("**")) content = content.slice(2);
  if (openedBold && content.endsWith("**")) content = content.slice(0, -2);
  return { key: HEADING_INDEX.get(name), content: content.trim() };
}

function matchHeading(line) {
  const text = String(line || "")
    .trim()
    .replace(/^#{1,6}\s+/, "");
  if (!text) return null;
  const inline = matchInline(text);
  if (inline) return inline;
  const bare = unwrapBold(text);
  if ([...bare].length > HEADING_MAX_CHARS) return null;
  const key = HEADING_INDEX.get(normalizeLabel(bare));
  if (!key) return null;
  return { key, content: "" };
}

function appendLine(bucket, line) {
  if (!bucket) return line;
  return `${bucket}\n${line}`;
}

export function textToDraft(text, extras = {}) {
  const draft = emptyDraft(extras);
  const source = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!source) return draft;

  const lines = source.split("\n");
  const buckets = {
    core: "",
    points: "",
    quotes: "",
    writingTips: "",
    howToUse: "",
    body: "",
    source: "",
    split: "",
    paragraph: "",
    era: "",
    sentence: "",
    themes: "",
    question: "",
  };
  const preamble = [];
  let current = null;
  let recognized = 0;
  let title = extras.title || "";

  for (const line of lines) {
    const hit = matchHeading(line);
    if (hit) {
      recognized += 1;
      current = hit.key;
      if (hit.content) buckets[current] = appendLine(buckets[current], hit.content);
      continue;
    }
    if (!current) {
      if (!title && /^#\s+\S/.test(line.trim())) title = line.trim().replace(/^#\s+/, "").trim();
      else preamble.push(line);
    } else {
      buckets[current] = appendLine(buckets[current], line);
    }
  }

  if (recognized < 2) return looseDraft(draft, source, extras);

  const pre = preamble.join("\n").trim();
  if (!title) {
    const first = pre.split("\n").find((line) => line.trim());
    if (first && [...first.trim()].length <= 48 && !/[。！？!?]$/.test(first.trim())) {
      title = first.trim().replace(/^#\s+/, "");
    }
  }
  const leftover = pre
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line.replace(/^#\s+/, "") !== title)
    .join("\n")
    .trim();
  draft.title = title;
  draft.core = buckets.core.trim();
  draft.points = buckets.points.trim();
  draft.quotes = buckets.quotes.trim();
  draft.writingTips = buckets.writingTips.trim();
  draft.howToUse = buckets.howToUse.trim();
  draft.body = [leftover, buckets.body.trim()].filter(Boolean).join("\n\n");
  if (buckets.source.trim()) draft.source.note = joinNote(draft.source.note, buckets.source.trim());
  for (const key of DEEP_KEYS) draft.deep[key] = buckets[key].trim();
  return draft;
}

/** 赏析栏目的识别结果。正文、来源不计入；至少两个不同栏目时 auto 为 true。 */
export function headingArrangement(text) {
  const source = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const seen = new Set();
  const labels = [];
  for (const line of source.split("\n")) {
    const hit = matchHeading(line);
    if (!hit || !APPRECIATION_LABEL[hit.key] || seen.has(hit.key)) continue;
    seen.add(hit.key);
    labels.push(APPRECIATION_LABEL[hit.key]);
  }
  return { labels, auto: labels.length >= 2 };
}

function joinNote(current, extra) {
  if (!current) return extra;
  if (current.includes(extra)) return current;
  return `${current}\n${extra}`;
}

export const AUTO_NOTE = "栏目由自动赏析生成，请核对可背句是否出自原文，修改后再保存。";

export function applyAppreciation(base, generated) {
  const sourceIn = base?.source && typeof base.source === "object" ? base.source : {};
  const deepIn = generated?.deep && typeof generated.deep === "object" ? generated.deep : {};
  const generatedTitle = String(generated?.title || "").trim();
  let title = String(base?.title || "").trim();
  if ((base?.replaceTitle || !title) && generatedTitle) title = generatedTitle;
  const deep = {};
  for (const key of DEEP_KEYS) deep[key] = String(deepIn[key] || "").trim();
  // 启明和北辰的回传都不含正文。已有正文保持原样，不用更短或另写的一段换掉；
  // 套用后若仍是空的，放回读入时记下的原文。
  const existingBody = String(base?.body || "").trim();
  const ingested = String(base?.articleText || "").trim();
  const body = existingBody || ingested;
  return {
    title,
    badge: base?.badge || "own",
    compiledAt: base?.compiledAt || "",
    groupLabel: base?.groupLabel || "",
    core: String(generated?.core || "").trim(),
    points: String(generated?.points || "").trim(),
    quotes: String(generated?.quotes || "").trim(),
    writingTips: String(generated?.writingTips || "").trim(),
    howToUse: String(generated?.howToUse || "").trim(),
    body,
    source: {
      media: sourceIn.media || "",
      date: sourceIn.date || "",
      author: sourceIn.author || "",
      url: sourceIn.url || "",
      note: joinNote(String(sourceIn.note || "").trim(), AUTO_NOTE),
    },
    deep,
  };
}

function looseDraft(draft, source, extras) {
  const lines = source.split("\n");
  let index = 0;
  while (index < lines.length && !lines[index].trim()) index += 1;
  let title = (extras.title || "").trim();
  const first = (lines[index] || "").trim().replace(/^#\s+/, "");
  const hasMore = lines.slice(index + 1).some((line) => line.trim());
  if (!title && hasMore && first && [...first].length <= 48 && !/[。！？!?]$/.test(first)) {
    title = first;
    index += 1;
  } else if (title && first === title) {
    index += 1;
  }
  draft.title = title;
  draft.body = lines.slice(index).join("\n").trim();
  return draft;
}
