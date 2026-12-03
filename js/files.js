import { extractArticleFromHtml } from "./article.js";
import { decodeHtmlBytes, decodeTextFile } from "./decode.js";
import { extractDocText, isOleDoc } from "./doc.js";
import { extractDocx } from "./docx.js";
import { textToDraft } from "./fields.js";
import { htmlToPlain } from "./htmltext.js";
import { rtfToText } from "./rtf.js";

const ALT = "请改用上传文档，或直接粘贴正文。";
const EXTENSIONS = new Set(["md", "markdown", "txt", "pdf", "doc", "docx"]);

function isZip(bytes) {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

async function loadPdfjs() {
  const pdfjs = await import("./vendor/pdf.min.js");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.js", import.meta.url).href;
  }
  return pdfjs;
}

export async function extractPdf(bytes) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: new URL("./vendor/cmaps/", import.meta.url).href,
    cMapPacked: true,
    verbosity: 0,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: true,
  });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (error) {
    const name = error && error.name ? error.name : "";
    if (name === "PasswordException" || /password/i.test(String(error))) {
      throw new Error("该 PDF 设有密码，无法打开。请先去除密码，或直接粘贴正文。");
    }
    throw new Error("该 PDF 未能打开。请另存为文本，或直接粘贴正文。");
  }
  let title = "";
  try {
    const meta = await pdf.getMetadata();
    title = String(meta?.info?.Title || "").trim();
  } catch {
    title = "";
  }
  const parts = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(pdfItemsToText(content.items));
  }
  return { text: parts.join("\n\n").trim(), title, pages: pdf.numPages };
}

function pdfItemsToText(items) {
  let output = "";
  let lastY = null;
  for (const item of items) {
    const str = item.str || "";
    const y = item.transform ? item.transform[5] : null;
    if (lastY != null && y != null && Math.abs(y - lastY) > 12 && output && !output.endsWith("\n")) {
      output += "\n";
    }
    output += str;
    if (item.hasEOL && !output.endsWith("\n")) output += "\n";
    if (y != null) lastY = y;
  }
  return output;
}

async function parseLegacyDoc(bytes) {
  if (isZip(bytes)) return extractDocx(bytes);
  if (isOleDoc(bytes)) return extractDocText(bytes);
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 400));
  if (head.includes("{\\rtf")) return rtfToText(bytes);
  const sample = decodeTextFile(bytes.subarray(0, Math.min(bytes.length, 800)));
  if (/<(?:html|w:wordDocument|xml|body)\b/i.test(sample)) return htmlToPlain(decodeTextFile(bytes));
  throw new Error("该 .doc 未能读出正文。请在 Word 中另存为 .docx 或 .txt 后再上传。");
}

export async function textFromUpload(bytes, extension) {
  if (extension === "pdf") {
    const pdf = await extractPdf(bytes);
    if ([...pdf.text].length < 10) {
      throw new Error("未能从该 PDF 中读出正文。若为扫描件，请改用可选中文字的文档，或直接粘贴正文。");
    }
    return pdf;
  }
  if (extension === "docx" || (extension !== "doc" && isZip(bytes))) {
    return { text: await extractDocx(bytes), title: "" };
  }
  if (extension === "doc") return { text: await parseLegacyDoc(bytes), title: "" };
  return { text: decodeTextFile(bytes), title: "" };
}

export async function preparedUpload(file) {
  const extension = ((file.name || "").split(".").pop() || "").toLowerCase();
  if (!EXTENSIONS.has(extension)) {
    throw new Error("只能上传 Markdown、PDF、Word（.doc、.docx）或纯文本（.txt）。");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("文件过大（超过 15MB）。请将正文另存为文本后再上传。");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = await textFromUpload(bytes, extension);
  const text = parsed.text.trim();
  if ([...text].length < 10) {
    throw new Error("未能从该文档中读出正文。请确认文件中有可选中的文字，或改为粘贴。");
  }
  const named = String(parsed.title || "").trim();
  return {
    text,
    extras: {
      title: named || (file.name || "未命名文稿").replace(/\.[^.]+$/, ""),
      badge: "upload",
      note: "提取自上传的文档。",
      replaceTitle: !named,
    },
  };
}

export async function draftFromUpload(file) {
  const { text, extras } = await preparedUpload(file);
  const draft = textToDraft(text, extras);
  if (!draft.title.trim()) draft.title = extras.title;
  return draft;
}

export async function preparedFetched(payload) {
  const { kind, bytes, finalUrl, contentType, article } = payload || {};
  const source = {
    badge: "url",
    url: finalUrl,
    note: "提取自网页全文。",
  };
  // 保存服务已去掉脚本和媒体并提取正文。旧版服务仍回传 HTML 字节，走下面的 kind === "html"。
  if (article || kind === "article") {
    const text = String((article && article.text) || "").trim();
    if ([...text].length < 80) throw new Error(`未能读到全文，只获取到很短的一段。${ALT}`);
    return {
      text,
      extras: {
        ...source,
        url: (article && article.url) || finalUrl,
        title: (article && article.title) || "",
        media: (article && (article.siteName || article.media)) || "",
        date: (article && article.date) || "",
        author: (article && article.author) || "",
      },
    };
  }
  if (kind === "html") {
    const parsed = extractArticleFromHtml(decodeHtmlBytes(bytes, contentType));
    if (!parsed.ok) throw new Error(parsed.error);
    return {
      text: parsed.text.trim(),
      extras: {
        ...source,
        title: parsed.title,
        media: parsed.siteName,
        date: parsed.date,
        author: parsed.author,
      },
    };
  }
  if (kind === "pdf") {
    const pdf = await extractPdf(bytes);
    if (pdf.pages > 0 && [...pdf.text].length < 20) {
      throw new Error(`该 PDF 疑似扫描件，无法提取文字。${ALT}`);
    }
    return { text: pdf.text.trim(), extras: { ...source, title: pdf.title, note: "提取自网页中的 PDF 全文。" } };
  }
  if (kind === "docx") {
    return { text: (await extractDocx(bytes)).trim(), extras: { ...source, note: "提取自网页中的 Word 文档全文。" } };
  }
  if (kind === "doc") {
    return { text: (await parseLegacyDoc(bytes)).trim(), extras: { ...source, note: "提取自网页中的 Word 文档全文。" } };
  }
  if (kind === "text") {
    const text = decodeTextFile(bytes).trim();
    if ([...text].length < 80) throw new Error(`该链接中的文字过短，不能作为全文。${ALT}`);
    return { text, extras: source };
  }
  throw new Error(`该链接不是可读取的文章页面或文档。${ALT}`);
}

export async function draftFromFetched(payload) {
  const { text, extras } = await preparedFetched(payload);
  return textToDraft(text, extras);
}
