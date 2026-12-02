const BADGES = new Set(["full", "partial", "own", "upload", "url"]);
const MAIN_LIMITS = {
  title: 120,
  badge: 20,
  compiledAt: 40,
  groupLabel: 80,
  core: 20000,
  points: 30000,
  quotes: 20000,
  writingTips: 20000,
  howToUse: 20000,
  body: 60000,
};
const DEEP_KEYS = ["split", "paragraph", "era", "sentence", "themes", "question"];
const SOURCE_KEYS = ["media", "date", "author", "url", "note"];

export class PublicError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function asText(value) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").replace(/\r\n/g, "\n") : "";
}

function limited(value, max, label) {
  const text = asText(value);
  if ([...text].length > max) {
    throw new PublicError(`${label}太长，没有保存。`);
  }
  return text;
}

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 40;

export function cleanPassword(password) {
  const text = asText(password).replace(/[\u0000-\u001f]/g, "").trim();
  const length = [...text].length;
  if (!text) throw new PublicError("请设置一个编辑密码。");
  if (length < PASSWORD_MIN) throw new PublicError("编辑密码至少要 6 个字。");
  if (length > PASSWORD_MAX) throw new PublicError("编辑密码请控制在 40 个字以内。");
  return text;
}

export function cleanName(name) {
  const text = asText(name).replace(/[\u0000-\u001f]/g, "").trim();
  if (!text) throw new PublicError("请给这个页面起个名字。");
  if ([...text].length > 40) throw new PublicError("页面名称请控制在 40 个字以内。");
  return text;
}

export function validateEntry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new PublicError("这一则的格式不对。");
  }
  const entry = {};
  for (const [key, max] of Object.entries(MAIN_LIMITS)) {
    entry[key] = limited(input[key], max, "这一栏");
  }
  entry.title = entry.title.trim();
  if (!entry.title) throw new PublicError("请先写标题。");
  if ([...entry.title].length > 120) throw new PublicError("标题请控制在 120 个字以内。");
  if (!BADGES.has(entry.badge)) entry.badge = "own";

  const sourceIn = input.source && typeof input.source === "object" ? input.source : {};
  entry.source = {};
  for (const key of SOURCE_KEYS) entry.source[key] = limited(sourceIn[key], 2000, "来源");
  entry.source.media = entry.source.media.trim();
  entry.source.date = entry.source.date.trim();
  entry.source.author = entry.source.author.trim();
  entry.source.url = entry.source.url.trim();
  entry.source.note = entry.source.note.trim();
  if (entry.source.url && !/^https?:\/\//i.test(entry.source.url)) {
    throw new PublicError("原文链接需要以 http:// 或 https:// 开头。");
  }

  const deepIn = input.deep && typeof input.deep === "object" ? input.deep : {};
  entry.deep = {};
  for (const key of DEEP_KEYS) entry.deep[key] = limited(deepIn[key], 20000, "补充角度");

  const parts = [
    entry.core,
    entry.points,
    entry.quotes,
    entry.writingTips,
    entry.howToUse,
    entry.body,
    ...Object.values(entry.deep),
  ];
  if (!parts.some((part) => part.trim())) {
    throw new PublicError("请至少写下正文或一个栏目。");
  }
  if (JSON.stringify(entry).length > 80000) {
    throw new PublicError("这一则太长，没有保存。请删掉一些文字再试。");
  }
  return entry;
}
