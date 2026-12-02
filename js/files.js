import { extractArticleFromHtml } from "./article.js";
import { decodeHtmlBytes, decodeTextFile } from "./decode.js";
import { extractDocText, isOleDoc } from "./doc.js";
import { extractDocx } from "./docx.js";
import { textToDraft } from "./fields.js";
import { htmlToPlain } from "./htmltext.js";
import { rtfToText } from "./rtf.js";

const ALT = "请改用上传文档，或把正文直接粘贴过来。";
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
      throw new Error("这份 PDF 有密码，打不开。请先去掉密码，或把正文粘贴过来。");
    }
    throw new Error("这份 PDF 没有打开。请另存成文本，或把正文粘贴过来。");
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
  throw new Error("这份 .doc 没有读出正文。可以在 Word 里另存为 .docx 或 .txt，再上传。");
}

export async function textFromUpload(bytes, extension) {
  if (extension === "pdf") {
    const pdf = await extractPdf(bytes);
    if ([...pdf.text].length < 10) {
      throw new Error("没有从这份 PDF 里读出正文。如果是扫描件，请换成可选中文字的文档，或把正文粘贴过来。");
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
    throw new Error("文件太大（超过 15MB）。请把正文另存成文本再上传。");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = await textFromUpload(bytes, extension);
  const text = parsed.text.trim();
  if ([...text].length < 10) {
    throw new Error("没有从这份文档里读出正文。请确认文件里有可选中的文字，或改用粘贴。");
  }
  const named = String(parsed.title || "").trim();
  return {
    text,
    extras: {
      title: named || (file.name || "未命名文稿").replace(/\.[^.]+$/, ""),
      badge: "upload",
      note: "由上传的文档读取。",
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
  const { kind, bytes, finalUrl, contentType } = payload;
  const source = {
    badge: "url",
    url: finalUrl,
    note: "由网页读取全文。",
  };
  if (kind === "html") {
    const article = extractArticleFromHtml(decodeHtmlBytes(bytes, contentType));
    if (!article.ok) throw new Error(article.error);
    return {
      text: article.text.trim(),
      extras: {
        ...source,
        title: article.title,
        media: article.siteName,
        date: article.date,
        author: article.author,
      },
    };
  }
  if (kind === "pdf") {
    const pdf = await extractPdf(bytes);
    if (pdf.pages > 0 && [...pdf.text].length < 20) {
      throw new Error(`这份 PDF 像是扫描件，提取不到文字。${ALT}`);
    }
    return { text: pdf.text.trim(), extras: { ...source, title: pdf.title, note: "由网页上的 PDF 读取全文。" } };
  }
  if (kind === "docx") {
    return { text: (await extractDocx(bytes)).trim(), extras: { ...source, note: "由网页上的 Word 文档读取全文。" } };
  }
  if (kind === "doc") {
    return { text: (await parseLegacyDoc(bytes)).trim(), extras: { ...source, note: "由网页上的 Word 文档读取全文。" } };
  }
  if (kind === "text") {
    const text = decodeTextFile(bytes).trim();
    if ([...text].length < 80) throw new Error(`这个链接里的文字太短，不能当成全文。${ALT}`);
    return { text, extras: source };
  }
  throw new Error(`这个链接不是能读取的文章页面或文档。${ALT}`);
}

export async function draftFromFetched(payload) {
  const { text, extras } = await preparedFetched(payload);
  return textToDraft(text, extras);
}
