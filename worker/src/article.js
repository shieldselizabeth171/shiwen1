import { parseHTML } from "linkedom/worker";
import { extractArticleFromDocument } from "../../js/article.js";
import { stripDataImages, stripNonArticleHtml } from "../../js/htmltext.js";

const ALT = "请改用上传文档，或直接粘贴正文。";
// 与浏览器端 assess() 的 htmlLength 阈值一致：脚本很大而可见文字很少时，视为脚本壳。
const SCRIPT_HEAVY_CHARS = 20_000;

function fail(error) {
  return { ok: false, error };
}

/**
 * 复用浏览器端的 extractArticleFromDocument。先去掉脚本、样式和媒体，再解析。
 * 不请求 img、video 等外部地址。
 */
export function articleFromHtml(html) {
  const stripped = stripNonArticleHtml(html);
  let doc;
  try {
    doc = parseHTML(stripped.html).document;
  } catch {
    return fail(`未能从该网页中读出正文。${ALT}`);
  }
  if (!doc || !doc.documentElement) return fail(`未能从该网页中读出正文。${ALT}`);
  const article = extractArticleFromDocument(
    doc,
    stripped.scriptLength > SCRIPT_HEAVY_CHARS ? { htmlLength: stripped.originalLength } : {},
  );
  if (!article.ok) return article;
  const text = stripDataImages(article.text).trim();
  if ([...text].length < 80) return fail(`未能读到全文，只获取到很短的一段。${ALT}`);
  return { ...article, text };
}
