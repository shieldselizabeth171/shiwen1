import { Readability } from "./vendor/Readability.js";

const ALT = "请改用上传文档，或直接粘贴正文。";
const PAYWALL = /请登录|登录后继续|登录后阅读|登录查看全文|会员专享|付费内容|订阅后|试读结束|试读已结束|以下内容仅对|打开\s*App\s*阅读|剩余\s*\d+\s*%|subscribe to continue|sign in to read/i;

function fail(error) {
  return { ok: false, error };
}

function normalize(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function sentences(text) {
  return (text.match(/[。！？!?]/g) || []).length;
}

function chooseLonger(preferred, alternate) {
  const left = normalize(preferred);
  const right = normalize(alternate);
  if (
    right.length > left.length * 1.2 &&
    right.length - left.length > 180 &&
    sentences(right) >= Math.max(1, sentences(left))
  ) {
    return right;
  }
  return left;
}

function contentOf(doc, selector) {
  const node = doc.querySelector(selector);
  return node ? (node.getAttribute("content") || node.textContent || "").trim() : "";
}

function cleanDate(value) {
  const match = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(value || "");
  if (!match) return "";
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function cleanTitle(title, siteName) {
  let text = (title || "").replace(/\s+/g, " ").trim();
  if (siteName) {
    const parts = text.split(/\s*[-_|｜—–]\s*/);
    if (parts.length > 1 && parts[parts.length - 1].trim() === siteName.trim()) {
      text = parts.slice(0, -1).join("：").trim();
    }
  }
  return text;
}

function readMeta(doc) {
  return {
    siteName: contentOf(doc, 'meta[property="og:site_name"]'),
    title: contentOf(doc, 'meta[property="og:title"]') || (doc.querySelector("title")?.textContent || "").trim(),
    author: contentOf(doc, 'meta[name="author"]') || contentOf(doc, 'meta[property="article:author"]'),
    date: cleanDate(
      contentOf(doc, 'meta[property="article:published_time"]') || contentOf(doc, 'meta[itemprop="datePublished"]'),
    ),
    description: contentOf(doc, 'meta[name="description"]') || contentOf(doc, 'meta[property="og:description"]'),
    htmlLength: (doc.documentElement?.outerHTML || "").length,
  };
}

function visibleText(doc) {
  if (!doc.body) return "";
  const clone = doc.body.cloneNode(true);
  clone.querySelectorAll("script,style,noscript,template").forEach((node) => node.remove());
  return clone.textContent || "";
}

function regionName(node) {
  const className = typeof node.className === "string" ? node.className : "";
  return `${className} ${node.id || ""}`.toLowerCase();
}

function badRegion(node) {
  return /comment|footer|nav|menu|sidebar|related|recommend|share|breadcrumb|copyright|pagination|toolbar/.test(
    regionName(node),
  );
}

function linkDensity(node) {
  const all = (node.textContent || "").replace(/\s+/g, "").length || 1;
  let links = 0;
  node.querySelectorAll("a").forEach((anchor) => {
    links += (anchor.textContent || "").replace(/\s+/g, "").length;
  });
  return links / all;
}

function paragraphText(node) {
  return [...node.querySelectorAll("p")]
    .filter((paragraph) => !paragraph.closest("nav,footer,aside"))
    .map((paragraph) => (paragraph.textContent || "").replace(/\s+/g, " ").trim())
    .filter((text) => [...text].length > 25)
    .join("\n\n");
}

function bestBlock(doc) {
  let best = "";
  for (const node of doc.querySelectorAll("article, main, section, div")) {
    if (badRegion(node)) continue;
    const text = paragraphText(node);
    if (text.length > best.length && linkDensity(node) < 0.5) best = text;
  }
  return best;
}

function assess(input) {
  const text = normalize(input.text);
  const pageText = normalize(input.pageText);
  const description = normalize(input.description);
  if ((text.match(/\uFFFD/g) || []).length > 8) {
    return fail(`网页文字编码未能正确识别，正文为乱码。${ALT}`);
  }
  if ([...text].length < 80) {
    if ((input.htmlLength || 0) > 20000 && [...pageText].length < 250) {
      return fail(`该网页正文由脚本临时生成，此处无法读取全文。${ALT}`);
    }
    return fail(`未能读到全文，只获取到很短的一段。${ALT}`);
  }
  if ([...description].length > 40 && [...text].length < [...description].length * 1.35) {
    return fail(`网页只提供了摘要，没有提供全文。${ALT}`);
  }
  if (PAYWALL.test(text) && [...text].length < 1800) {
    return fail(`读到的正文中含有登录或付费提示，不能视为全文。${ALT}`);
  }
  if (PAYWALL.test(pageText) && [...text].length < 900) {
    return fail(`这篇文章可能需要登录或付费，此处未能获取全文。${ALT}`);
  }
  if (/展开全文|查看全文|阅读全文|剩余内容/.test(pageText) && [...text].length < 700 && sentences(text) < 5) {
    return fail(`只读到文章开头，后续正文未出现在页面中。${ALT}`);
  }
  if (sentences(text) < 2 && [...text].length < 280) {
    return fail(`读到的文字不像一篇完整的文章。${ALT}`);
  }
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const shortLines = lines.filter((line) => [...line].length < 16).length;
  if (lines.length > 8 && shortLines / lines.length > 0.62 && sentences(text) < 4) {
    return fail(`该页面更像目录或链接列表，未能读到一篇完整的文章。${ALT}`);
  }
  if ([...pageText].length > [...text].length * 2.4 && [...text].length < 650 && sentences(text) < 5) {
    return fail(`只读到文章开头，后续正文未出现在页面中。${ALT}`);
  }
  return {
    ok: true,
    title: input.title || "",
    text,
    author: input.author || "",
    date: input.date || "",
    siteName: input.siteName || "",
  };
}

export function extractArticleFromDocument(doc, options = {}) {
  const meta = readMeta(doc);
  let readabilityText = "";
  let readabilityTitle = "";
  try {
    const article = new Readability(doc.cloneNode(true), { charThreshold: 80 }).parse();
    if (article) {
      readabilityText = article.textContent || "";
      readabilityTitle = article.title || "";
    }
  } catch {
    readabilityText = "";
  }
  const text = chooseLonger(readabilityText, bestBlock(doc));
  const htmlLength = Number.isFinite(options.htmlLength) ? options.htmlLength : meta.htmlLength;
  return assess({
    title: cleanTitle(readabilityTitle || meta.title, meta.siteName),
    text,
    pageText: visibleText(doc),
    description: meta.description,
    htmlLength,
    author: meta.author,
    date: meta.date,
    siteName: meta.siteName,
  });
}

export function extractArticleFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return extractArticleFromDocument(doc);
}
