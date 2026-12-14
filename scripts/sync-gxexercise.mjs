import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DEFAULT_BASE_URL = "https://ti.gxwtf.cn";
const REQUEST_TIMEOUT_MS = 25000;
const DETAIL_DELAY_MS = 40;
const MAX_RETRIES = 3;

export const BEIJING_DISTRICT_META = [
  ["北京卷", "beijing"],
  ["海淀", "haidian"],
  ["西城", "xicheng"],
  ["东城", "dongcheng"],
  ["朝阳", "chaoyang"],
  ["丰台", "fengtai"],
  ["石景山", "shijingshan"],
  ["通州", "tongzhou"],
  ["昌平", "changping"],
  ["大兴", "daxing"],
  ["顺义", "shunyi"],
  ["房山", "fangshan"],
  ["门头沟", "mentougou"],
  ["延庆", "yanqing"],
  ["怀柔", "huairou"],
  ["平谷", "pinggu"],
  ["密云", "miyun"],
  ["燕山", "yanshan"],
];

const DISTRICT_SLUG_MAP = new Map(BEIJING_DISTRICT_META);
const NON_BEIJING_RE = /(?:全国(?:卷|[一二甲乙ⅠⅡI])|新课标|新高考|上海|天津|浙江|江苏|广东|山东|河北|河南|湖北|湖南|四川|重庆|安徽|福建|江西|辽宁|吉林|黑龙江|陕西|山西|甘肃|云南|贵州|广西|海南|宁夏|青海|新疆|西藏|内蒙古)/;
const EXAM_PRIORITY = [
  "高考真题",
  "二模",
  "一模",
  "上期末",
  "下期末",
  "期末",
  "上期中",
  "期中",
  "模拟",
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function todayBeijing() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
}

export function isBeijingEssayGroup(item, meta = {}) {
  if (!item || typeof item !== "object") return false;
  const subject = String(item.subject || "").trim();
  const category = String(item.category || "").trim();
  if (subject !== "语文" || category !== "作文") return false;

  const title = String(item.title || "");
  const source = String(item.source || "");
  const text = `${title} ${source}`.trim();
  if (!text) return false;

  if (NON_BEIJING_RE.test(text) && !text.includes("北京")) return false;
  if (text.includes("北京")) return true;

  const districts = Array.isArray(meta.districts) && meta.districts.length
    ? meta.districts
    : BEIJING_DISTRICT_META.slice(1).map(([name]) => name);
  if (districts.some((district) => text.includes(district))) return true;

  const zhenti = String(meta.districtZhenti || "真题").trim();
  if (zhenti && text.includes(zhenti) && text.includes("北京")) return true;

  return false;
}

export function sanitizePromptText(raw) {
  let text = String(raw ?? "");
  text = text
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<QImg\b[^>]*\/?>/gi, "")
    .replace(/<Input\b[^>]*\/?>/gi, "")
    .replace(/<AnswerBox\b[^>]*\/?>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/\r\n?/g, "\n");

  const lines = text.split("\n").map((line) => line.trim());
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function normalizeDistrict(item, districts = []) {
  const title = String(item?.title || "");
  const source = String(item?.source || "");
  const tags = Array.isArray(item?.tags) ? item.tags.map((tag) => String(tag || "")) : [];
  const text = `${title} ${source}`;

  if (text.includes("高考真题") || tags.includes("真题")) {
    return { district: "北京卷", districtId: "beijing" };
  }

  const list = Array.isArray(districts) && districts.length
    ? districts
    : BEIJING_DISTRICT_META.slice(1).map(([name]) => name);
  for (const name of list) {
    if (text.includes(name)) {
      return {
        district: name,
        districtId: DISTRICT_SLUG_MAP.get(name) || "beijing-other",
      };
    }
  }
  return { district: "北京其他", districtId: "beijing-other" };
}

export function normalizeExamType(item) {
  const title = String(item?.title || "");
  const source = String(item?.source || "");
  const tags = Array.isArray(item?.tags) ? item.tags.map((tag) => String(tag || "")) : [];
  const text = `${title} ${source}`;

  if (text.includes("高考真题") || tags.includes("真题")) return "高考真题";
  for (const candidate of ["二模", "一模", "上期末", "下期末", "期末", "上期中", "期中"]) {
    if (tags.includes(candidate) || text.includes(candidate)) return candidate;
  }
  if (text.includes("（上）期末") || text.includes("(上)期末")) return "上期末";
  if (text.includes("（下）期末") || text.includes("(下)期末")) return "下期末";
  if (text.includes("（上）期中") || text.includes("(上)期中")) return "上期中";
  if (text.includes("（下）期中") || text.includes("(下)期中")) return "期中";
  return "模拟";
}

export function extractPromptTitles(promptText) {
  const text = sanitizePromptText(promptText);
  const found = [];
  const pattern = /(?:请)?以\s*[“"「]([^”"」\n]{1,28})[”"」]\s*为题目?/g;
  let match = pattern.exec(text);
  while (match) {
    const clean = match[1].replace(/\s+/g, " ").trim();
    if (clean && !clean.includes("……") && !found.includes(clean)) {
      found.push(clean);
      if (found.length >= 2) break;
    }
    match = pattern.exec(text);
  }
  return found;
}

export function compareGxEssays(a, b, districtOrder = []) {
  const yearDiff = Number(b.year || 0) - Number(a.year || 0);
  if (yearDiff) return yearDiff;

  const examA = EXAM_PRIORITY.indexOf(a.examType);
  const examB = EXAM_PRIORITY.indexOf(b.examType);
  const rankA = examA === -1 ? EXAM_PRIORITY.length : examA;
  const rankB = examB === -1 ? EXAM_PRIORITY.length : examB;
  if (rankA !== rankB) return rankA - rankB;

  const order = ["北京卷", ...(districtOrder.length ? districtOrder : BEIJING_DISTRICT_META.slice(1).map(([n]) => n)), "北京其他"];
  const distA = order.indexOf(a.district);
  const distB = order.indexOf(b.district);
  const dRankA = distA === -1 ? order.length : distA;
  const dRankB = distB === -1 ? order.length : distB;
  if (dRankA !== dRankB) return dRankA - dRankB;

  return String(a.id || "").localeCompare(String(b.id || ""));
}

export function buildEssayRecord(detail, meta = {}, baseUrl = DEFAULT_BASE_URL) {
  const id = String(detail?.id || "").trim();
  const { district, districtId } = normalizeDistrict(detail, meta.districts);
  const examType = normalizeExamType(detail);
  const groupContent = sanitizePromptText(detail?.content || "");
  const questionContents = Array.isArray(detail?.questions)
    ? detail.questions.map((question) => sanitizePromptText(question?.content || "")).filter(Boolean)
    : [];
  const promptText = [groupContent, ...questionContents].filter(Boolean).join("\n\n");
  const promptTitles = extractPromptTitles(promptText);
  const yearMatch = String(detail?.year || detail?.title || "").match(/\d{4}/);
  const year = yearMatch ? yearMatch[0] : "";

  return {
    id,
    title: String(detail?.title || "").trim(),
    source: String(detail?.source || "").trim(),
    year,
    district,
    districtId,
    examType,
    grade: String(detail?.grade || "高三").trim(),
    promptTitles,
    promptText,
    url: `${baseUrl.replace(/\/+$/, "")}/question/${encodeURIComponent(id)}`,
  };
}

export function formatDataModule({ essays, syncedAt, bankUrl = `${DEFAULT_BASE_URL}/`, siteUrl = "https://gxwtf.cn" }) {
  const sourceInfo = {
    name: "广学题库",
    orgName: "广学社",
    siteUrl,
    bankUrl,
    syncedAt,
    scope: "北京高三语文作文",
  };
  return `// 本文件由 scripts/sync-gxexercise.mjs 从广学题库开放 API 静态同步生成。
// 仅保留北京语文作文题干与公开元信息，不含参考答案、解析或任何接口密钥。

export const GXEXERCISE_SOURCE = ${JSON.stringify(sourceInfo, null, 2)};

export const GXEXERCISE_ESSAYS = ${JSON.stringify(essays, null, 2)};
`;
}

async function fetchJson(baseUrl, path, key) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 120)}`);
      }
      const json = await response.json();
      if (!json?.success) {
        throw new Error(json?.error || `接口返回异常: ${path}`);
      }
      return json;
    } catch (error) {
      if (attempt === MAX_RETRIES) throw error;
      await sleep(1000 * (attempt + 1));
    }
  }
}

async function main() {
  const key = String(process.env.GXEXERCISE_API_KEY || "").trim();
  if (!key) {
    console.error("缺少环境变量 GXEXERCISE_API_KEY。请先设置后再运行：GXEXERCISE_API_KEY=... node scripts/sync-gxexercise.mjs");
    process.exit(1);
  }
  const baseUrl = (process.env.GXEXERCISE_API_BASE || DEFAULT_BASE_URL).replace(/\/+$/, "");

  const metaRes = await fetchJson(baseUrl, "/api/v1/meta", key);
  const meta = metaRes.data || {};
  const chineseSubject = (meta.subjects || []).find((subject) => subject.name === "语文" || subject.route === "chinese");
  if (!chineseSubject) {
    throw new Error("未在 /api/v1/meta 中找到语文学科。");
  }
  const essayCategory = (chineseSubject.categories || []).find((category) => category.name === "作文" || category.route === "essay");
  if (!essayCategory) {
    throw new Error("未在 /api/v1/meta 中找到语文作文类别。");
  }

  const subjectRoute = encodeURIComponent(chineseSubject.route || chineseSubject.name);
  const categoryRoute = encodeURIComponent(essayCategory.route || essayCategory.name);

  const groups = [];
  for (let page = 1; ; page += 1) {
    const listRes = await fetchJson(
      baseUrl,
      `/api/v1/questions?subject=${subjectRoute}&category=${categoryRoute}&page=${page}&pageSize=100`,
      key,
    );
    groups.push(...(listRes.data || []));
    const totalPages = Number(listRes.pagination?.totalPages || 0);
    if (page >= totalPages || totalPages === 0) break;
  }

  const filtered = groups.filter((item) => isBeijingEssayGroup(item, meta));
  const essays = [];
  for (let index = 0; index < filtered.length; index += 1) {
    const group = filtered[index];
    const detailRes = await fetchJson(baseUrl, `/api/v1/questions/${encodeURIComponent(group.id)}`, key);
    const record = buildEssayRecord(detailRes.data, meta, baseUrl);
    if (record.id && record.promptText) essays.push(record);
    if (index + 1 < filtered.length) await sleep(DETAIL_DELAY_MS);
  }

  essays.sort((a, b) => compareGxEssays(a, b, meta.districts || []));

  const syncedAt = todayBeijing();
  const outputPath = new URL("../js/gxexercise-data.js", import.meta.url);
  writeFileSync(outputPath, formatDataModule({ essays, syncedAt, bankUrl: `${baseUrl}/` }), "utf8");
  console.log(`已同步 ${essays.length} 道北京语文作文题至 js/gxexercise-data.js（同步日期：${syncedAt}）。`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("同步广学题库失败：", error?.message || error);
    process.exit(1);
  });
}
