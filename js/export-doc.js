import { docxXmlToText } from "./docx.js";
import { unzip } from "./zip.js";

const encoder = new TextEncoder();

const SECTION_FIELDS = [
  ["核心观点", "core"],
  ["叙述要点", "points"],
  ["可背句", "quotes"],
  ["写法提示", "writingTips"],
  ["这一则可以怎么用", "howToUse"],
  ["正文", "body"],
];

const DEEP_FIELDS = [
  ["对口拆题", "split"],
  ["素材入段", "paragraph"],
  ["时代接口", "era"],
  ["可迁移的思辨句", "sentence"],
  ["可用主题", "themes"],
  ["今日一问", "question"],
];

export const PDF_PAGE = {
  cssWidth: 794,
  cssHeight: 1123,
  margin: 64,
  title: 28,
  heading: 20,
  body: 16,
  meta: 14,
  line: 1.75,
};

function clean(value) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
}

export function safeFileBase(text) {
  const cleaned = String(text || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return cleaned || "赏析";
}

function metaText(entry) {
  const source = entry?.source || {};
  const lines = [];
  const who = [source.media, source.date, source.author].map(clean).filter(Boolean).join("，");
  if (who) lines.push(`来源：${who}`);
  if (clean(source.url)) lines.push(`原文：${clean(source.url)}`);
  if (clean(source.note)) lines.push(clean(source.note));
  if (clean(entry?.compiledAt)) lines.push(`整理：${clean(entry.compiledAt)}`);
  if (clean(entry?.groupLabel)) lines.push(`组别：${clean(entry.groupLabel)}`);
  return lines.join("\n");
}

export function blocksFromEntries(entries) {
  const blocks = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] || {};
    if (index > 0) blocks.push({ type: "break" });
    blocks.push({ type: "title", text: clean(entry.title) || "未命名" });
    const meta = metaText(entry);
    if (meta) blocks.push({ type: "meta", text: meta });
    for (const [heading, key] of SECTION_FIELDS) {
      const text = clean(entry[key]);
      if (!text) continue;
      blocks.push({ type: "heading", text: heading });
      blocks.push({ type: "text", text });
    }
    const deep = entry.deep || {};
    const extras = [];
    for (const [heading, key] of DEEP_FIELDS) {
      const text = clean(deep[key]);
      if (!text) continue;
      extras.push({ type: "heading", text: heading });
      extras.push({ type: "text", text });
    }
    if (extras.length) {
      blocks.push({ type: "heading", text: "写作上怎么用" });
      blocks.push(...extras);
    }
  }
  return blocks;
}

function blockText(node) {
  const parts = [];
  function walk(el) {
    for (const child of el.childNodes) {
      if (child.nodeType === 3) parts.push(child.textContent || "");
      else if (child.nodeType === 1) {
        const tag = child.tagName;
        if (tag === "BR") parts.push("\n");
        else {
          const block = /^(P|LI|H1|H2|H3|BLOCKQUOTE|DIV|TR)$/.test(tag);
          if (block) parts.push("\n");
          walk(child);
          if (block) parts.push("\n");
        }
      }
    }
  }
  walk(node);
  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function blocksFromArticle(article) {
  const blocks = [];
  const titleNode = article.querySelector("h1");
  blocks.push({ type: "title", text: blockText(titleNode) || "赏析" });
  const source = article.querySelector(".source-box");
  if (source) {
    const meta = blockText(source);
    if (meta) blocks.push({ type: "meta", text: meta });
  }
  for (const child of article.children) {
    if (child.classList.contains("section")) {
      const copy = child.cloneNode(true);
      const heading = copy.querySelector("h2");
      const headingText = heading ? blockText(heading) : "";
      if (heading) heading.remove();
      const text = blockText(copy);
      if (headingText) blocks.push({ type: "heading", text: headingText });
      if (text) blocks.push({ type: "text", text });
    } else if (child.classList.contains("deep")) {
      const group = child.querySelector("h2");
      if (group) blocks.push({ type: "heading", text: blockText(group) });
      for (const sub of child.querySelectorAll("h3")) {
        blocks.push({ type: "heading", text: blockText(sub) });
        const bits = [];
        let node = sub.nextSibling;
        while (node && !(node.nodeType === 1 && node.tagName === "H3")) {
          if (node.nodeType === 1) bits.push(blockText(node));
          else if (node.nodeType === 3 && node.textContent.trim()) bits.push(node.textContent.trim());
          node = node.nextSibling;
        }
        const text = bits.join("\n").trim();
        if (text) blocks.push({ type: "text", text });
      }
    }
  }
  return blocks;
}

const NO_LINE_START = /[。，、；：？！…」』】》〉）]/;

export function wrapText(text, maxWidth, measure) {
  const lines = [];
  for (const raw of String(text || "").split("\n")) {
    if (!raw) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const ch of raw) {
      const next = current + ch;
      if (current && measure(next) > maxWidth) {
        if (NO_LINE_START.test(ch)) {
          current = next;
          continue;
        }
        lines.push(current);
        current = ch.trim() ? ch : "";
      } else current = next;
    }
    if (lines.length && current && NO_LINE_START.test(current[0])) {
      lines[lines.length - 1] += current;
    } else lines.push(current);
  }
  return lines;
}

export function layoutDocument(blocks, measure, metrics = PDF_PAGE) {
  const maxWidth = metrics.cssWidth - metrics.margin * 2;
  const contentBottom = metrics.cssHeight - metrics.margin;
  const pages = [];
  let page = [];
  let y = metrics.margin;

  function nextPage() {
    pages.push(page);
    page = [];
    y = metrics.margin;
  }

  function addLine(line) {
    const gap = line.gapBefore || 0;
    const height = Math.max(line.size * metrics.line, 1);
    if (page.length && y + gap + height > contentBottom) nextPage();
    y += page.length ? gap : 0;
    page.push({ ...line, y });
    y += height;
  }

  for (const block of blocks) {
    if (block.type === "break") {
      if (page.length) nextPage();
      continue;
    }
    const size = block.type === "title" ? metrics.title : block.type === "heading" ? metrics.heading : block.type === "meta" ? metrics.meta : metrics.body;
    const gap = block.type === "title" ? 0 : block.type === "heading" ? 16 : 8;
    const lines = wrapText(block.text, maxWidth, (line) => measure(line, size));
    lines.forEach((text, index) => {
      addLine({ text, size, kind: block.type, gapBefore: index === 0 ? gap : 0 });
    });
  }
  if (page.length) pages.push(page);
  return pages.filter((item) => item.length);
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concatBytes(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function zipStore(files) {
  const locals = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    header.set(name, 30);
    locals.push({ header, data, name, crc, offset });
    offset += header.length + data.length;
  }
  const central = [];
  let centralSize = 0;
  for (const item of locals) {
    const row = new Uint8Array(46 + item.name.length);
    const view = new DataView(row.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, 0x0800, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint16(14, 0, true);
    view.setUint32(16, item.crc, true);
    view.setUint32(20, item.data.length, true);
    view.setUint32(24, item.data.length, true);
    view.setUint16(28, item.name.length, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, item.offset, true);
    row.set(item.name, 46);
    central.push(row);
    centralSize += row.length;
  }
  const eocd = new Uint8Array(22);
  const end = new DataView(eocd.buffer);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, locals.length, true);
  end.setUint16(10, locals.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const parts = [];
  for (const item of locals) parts.push(item.header, item.data);
  parts.push(...central, eocd);
  return concatBytes(parts);
}

function xmlEscape(text) {
  return clean(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wordParagraph(text, kind) {
  const size = kind === "title" ? 36 : kind === "heading" ? 28 : kind === "meta" ? 20 : 24;
  const before = kind === "heading" || kind === "title" ? 240 : 80;
  const bold = kind === "title" || kind === "heading" ? "<w:b/>" : "";
  const color = kind === "title" || kind === "heading" ? "<w:color w:val=\"1D4A43\"/>" : "";
  const indent = kind === "text" ? "<w:ind w:firstLineChars=\"200\" w:firstLine=\"480\"/>" : "";
  return `<w:p><w:pPr><w:spacing w:before="${before}" w:after="60" w:line="360" w:lineRule="auto"/>${indent}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>${bold}${color}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

function documentXml(blocks) {
  const body = [];
  for (const block of blocks) {
    if (block.type === "break") {
      body.push("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
      continue;
    }
    const lines = String(block.text || "").split("\n");
    if (!lines.length) continue;
    lines.forEach((line, index) => {
      body.push(wordParagraph(line, index === 0 ? block.type : "text"));
    });
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
${body.join("")}
<w:sectPr>
<w:pgSz w:w="11906" w:h="16838"/>
<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/>
</w:sectPr>
</w:body>
</w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

export function buildDocxBytes(blocks) {
  if (!blocks.length) throw new Error("没有可以导出的内容。");
  return zipStore([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: RELS },
    { name: "word/document.xml", data: documentXml(blocks) },
  ]);
}

export function buildDocxBlob(blocks) {
  return new Blob([buildDocxBytes(blocks)], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

function utf16Hex(text) {
  let hex = "FEFF";
  for (const ch of String(text || "赏析")) {
    const cp = ch.codePointAt(0);
    if (cp > 0xffff) {
      const rest = cp - 0x10000;
      const hi = 0xd800 + (rest >> 10);
      const lo = 0xdc00 + (rest & 0x3ff);
      hex += hi.toString(16).padStart(4, "0");
      hex += lo.toString(16).padStart(4, "0");
    } else hex += cp.toString(16).padStart(4, "0");
  }
  return hex.toUpperCase();
}

export function pdfFromJpegs(images, title = "赏析") {
  if (!images.length) throw new Error("没有可以导出的内容。");
  const chunks = [];
  const offsets = [];
  let length = 0;
  function push(part) {
    const data = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(data);
    length += data.length;
  }
  function pushObj(id, parts) {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    for (const part of parts) push(part);
    push("\nendobj\n");
  }
  push("%PDF-1.4\n");
  const ids = images.map((_, index) => {
    const base = 3 + index * 3;
    return { page: base, content: base + 1, image: base + 2 };
  });
  pushObj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  pushObj(2, [`<< /Type /Pages /Count ${images.length} /Kids [${ids.map((item) => `${item.page} 0 R`).join(" ")}] >>`]);
  images.forEach((image, index) => {
    const item = ids[index];
    const stream = encoder.encode("q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n");
    pushObj(item.page, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${item.image} 0 R >> >> /Contents ${item.content} 0 R >>`,
    ]);
    pushObj(item.content, [`<< /Length ${stream.length} >>\nstream\n`, stream, "\nendstream"]);
    pushObj(item.image, [
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>\nstream\n`,
      image.jpeg,
      "\nendstream",
    ]);
  });
  const infoId = 3 + images.length * 3;
  pushObj(infoId, [`<< /Title <${utf16Hex(title)}> /Producer (shiwen) >>`]);
  const xrefAt = length;
  const size = infoId + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id += 1) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${size} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF`);
  return concatBytes(chunks);
}

const FONT = '"Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Source Han Sans SC", sans-serif';

export async function buildPdfBlob(blocks, deps = {}) {
  if (!blocks.length) throw new Error("没有可以导出的内容。");
  const doc = deps.document || globalThis.document;
  const canvas = deps.createCanvas ? deps.createCanvas() : doc.createElement("canvas");
  const context = canvas.getContext && canvas.getContext("2d");
  if (!context || typeof canvas.toBlob !== "function") {
    throw new Error("这台浏览器无法生成 PDF。请改用 Word。");
  }
  const scale = 2;
  canvas.width = PDF_PAGE.cssWidth * scale;
  canvas.height = PDF_PAGE.cssHeight * scale;
  function measure(text, size) {
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.font = `${size}px ${FONT}`;
    return context.measureText(text || " ").width;
  }
  const pages = layoutDocument(blocks, measure);
  const images = [];
  for (const page of pages) {
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.fillStyle = "#fffcf6";
    context.fillRect(0, 0, PDF_PAGE.cssWidth, PDF_PAGE.cssHeight);
    for (const line of page) {
      const heading = line.kind === "title" || line.kind === "heading";
      context.fillStyle = heading ? "#1d4a43" : line.kind === "meta" ? "#5c564c" : "#2c2a26";
      context.font = `${heading ? 700 : 400} ${line.size}px ${FONT}`;
      context.fillText(line.text, PDF_PAGE.margin, line.y + line.size);
    }
    const jpeg = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error("这台浏览器无法生成 PDF。请改用 Word。"));
          else blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
        },
        "image/jpeg",
        0.92,
      );
    });
    images.push({ jpeg, width: canvas.width, height: canvas.height });
  }
  const title = blocks.find((block) => block.type === "title")?.text || "赏析";
  return new Blob([pdfFromJpegs(images, title)], { type: "application/pdf" });
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const exportRuntime = {
  async docx(blocks) {
    return buildDocxBlob(blocks);
  },
  async pdf(blocks) {
    return buildPdfBlob(blocks);
  },
  download(blob, filename) {
    triggerDownload(blob, filename);
  },
};

function note(doc, text, kind) {
  const box = doc.createElement("div");
  box.className = kind === "ok" ? "msg ok" : "msg";
  if (kind !== "ok") box.setAttribute("role", "alert");
  box.textContent = text;
  return box;
}

export function createExportBar(doc, { idPrefix, baseName, hint, getBlocks }) {
  const bar = doc.createElement("div");
  bar.className = "export-actions";
  bar.id = `${idPrefix}-actions`;
  const hintNode = doc.createElement("p");
  hintNode.className = "hint";
  hintNode.textContent = hint;
  const pdf = doc.createElement("button");
  pdf.type = "button";
  pdf.className = "btn btn-quiet";
  pdf.id = `${idPrefix}-pdf`;
  pdf.textContent = "导出 PDF";
  const word = doc.createElement("button");
  word.type = "button";
  word.className = "btn btn-quiet";
  word.id = `${idPrefix}-docx`;
  word.textContent = "导出 Word";
  const status = doc.createElement("div");
  status.className = "export-status";
  async function run(kind) {
    status.replaceChildren();
    pdf.disabled = true;
    word.disabled = true;
    status.append(note(doc, kind === "pdf" ? "正在生成 PDF…" : "正在生成 Word…", "ok"));
    try {
      const blocks = getBlocks();
      if (!blocks.length) throw new Error("没有可以导出的内容。");
      const blob = kind === "pdf" ? await exportRuntime.pdf(blocks) : await exportRuntime.docx(blocks);
      const ext = kind === "pdf" ? "pdf" : "docx";
      exportRuntime.download(blob, `${safeFileBase(baseName)}.${ext}`);
      status.replaceChildren(note(doc, kind === "pdf" ? "PDF 已开始下载。" : "Word 已开始下载。", "ok"));
    } catch (error) {
      status.replaceChildren(note(doc, error?.message || "导出没有完成。"));
    } finally {
      pdf.disabled = false;
      word.disabled = false;
    }
  }
  pdf.addEventListener("click", () => {
    run("pdf");
  });
  word.addEventListener("click", () => {
    run("docx");
  });
  bar.append(hintNode, pdf, word, status);
  return bar;
}

export function mountEssayExport(doc = document) {
  const main = doc.querySelector("main");
  if (!main || main.classList.contains("personal")) return null;
  const article = main.querySelector("article");
  if (!article || article.querySelector(".export-actions")) return null;
  const title = blockText(article.querySelector("h1")) || "赏析";
  const bar = createExportBar(doc, {
    idPrefix: "essay-export",
    baseName: title,
    hint: "导出这一则到你的设备，只在本机生成，不上传到别处。转存把本页已有的赏析放进你自己的文库。",
    getBlocks: () => blocksFromArticle(article),
  });
  const head = article.querySelector(".article-head") || article.querySelector("h1");
  if (head?.parentNode) {
    if (head.nextSibling) head.parentNode.insertBefore(bar, head.nextSibling);
    else head.parentNode.append(bar);
  } else article.prepend(bar);
  return bar;
}

export async function docxText(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const files = await unzip(bytes);
  const xml = new TextDecoder().decode(files.get("word/document.xml"));
  return docxXmlToText(xml);
}
