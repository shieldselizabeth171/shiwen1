const SECTIONS = [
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

function matchHeading(line) {
  const text = line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\*\*(.+)\*\*$/, "$1")
    .replace(/[：:]\s*$/, "")
    .trim();
  for (const [name, key] of SECTIONS) {
    if (text === name) return key;
  }
  return null;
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
    const key = matchHeading(line);
    if (key) {
      recognized += 1;
      current = key;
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

function joinNote(current, extra) {
  if (!current) return extra;
  if (current.includes(extra)) return current;
  return `${current}\n${extra}`;
}

const AUTO_NOTE = "栏目由自动赏析生成，请核对可背句是否出自原文，修改后再保存。";

export function applyAppreciation(base, generated) {
  const sourceIn = base?.source && typeof base.source === "object" ? base.source : {};
  const deepIn = generated?.deep && typeof generated.deep === "object" ? generated.deep : {};
  const generatedTitle = String(generated?.title || "").trim();
  let title = String(base?.title || "").trim();
  if ((base?.replaceTitle || !title) && generatedTitle) title = generatedTitle;
  const deep = {};
  for (const key of DEEP_KEYS) deep[key] = String(deepIn[key] || "").trim();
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
    body: "",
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
