const PAIRED_TAGS = [
  ["script", true],
  ["style", true],
  ["video", false],
  ["audio", false],
  ["picture", false],
  ["iframe", false],
  ["svg", false],
];

function stripPairedTag(html, tag, eatRest) {
  const pattern = `<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`;
  let removed = 0;
  let current = html;
  for (let guard = 0; guard < 50; guard += 1) {
    let changed = false;
    const next = current.replace(new RegExp(pattern, "gi"), (match) => {
      removed += match.length;
      changed = true;
      return "";
    });
    current = next;
    if (!changed) break;
  }
  if (eatRest) {
    current = current.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, "i"), (match) => {
      removed += match.length;
      return "";
    });
  }
  current = current.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), (match) => {
    removed += match.length;
    return "";
  });
  return { html: current, removed };
}

function stripVoidTag(html, tag) {
  return html.replace(new RegExp(`<${tag}\\b[^>]*>`, "gi"), "");
}

/** 去掉内嵌的 data:image，不请求这些地址。引号内允许换行，引号外不跨过空白，以免误伤正文。 */
export function stripDataImages(html) {
  return String(html || "")
    .replace(/url\(\s*data:image\/[a-z0-9.+-]+[^)]*\)/gi, "url()")
    .replace(/(["'])data:image\/[a-z0-9.+-]+[^"']*\1/gi, "$1$1")
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi, "")
    .replace(/data:image\/[a-z0-9.+-]+,[a-z0-9+/=%]+/gi, "");
}

/**
 * 提取正文前去掉脚本、样式和图片、音视频。只改字符串，不下载这些标签里的地址。
 * scriptLength 用于判断「页面很大，但可见文字极少」是不是脚本壳。
 */
export function stripNonArticleHtml(html) {
  const original = String(html || "");
  let current = original;
  let scriptLength = 0;
  for (const [tag, eatRest] of PAIRED_TAGS) {
    const stripped = stripPairedTag(current, tag, eatRest);
    current = stripped.html;
    if (tag === "script") scriptLength += stripped.removed;
  }
  current = stripVoidTag(current, "img");
  current = stripVoidTag(current, "source");
  current = stripDataImages(current);
  return { html: current, originalLength: original.length, scriptLength };
}

export function htmlToPlain(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
