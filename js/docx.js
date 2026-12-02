import { unzip } from "./zip.js";

function decodeXml(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function docxXmlToText(xml) {
  const pieces = xml.split(/<w:p(?:\s[^>]*)?>/);
  const lines = [];
  for (const piece of pieces) {
    const end = piece.indexOf("</w:p>");
    const body = end === -1 ? piece : piece.slice(0, end);
    let line = "";
    const pattern = /<w:tab\/>|<w:br\/>|<w:cr\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
    let match;
    while ((match = pattern.exec(body))) {
      if (match[0].startsWith("<w:tab")) line += "\t";
      else if (match[0].startsWith("<w:br") || match[0].startsWith("<w:cr")) line += "\n";
      else line += decodeXml(match[1]);
    }
    lines.push(line);
  }
  return lines.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function mainPartName(contentTypes) {
  const xml = new TextDecoder().decode(contentTypes);
  const patterns = [
    /PartName="([^"]+)"[^>]*ContentType="[^"]*wordprocessingml\.document\.main\+xml"/i,
    /ContentType="[^"]*wordprocessingml\.document\.main\+xml"[^>]*PartName="([^"]+)"/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(xml);
    if (match) return decodeURIComponent(match[1].replace(/^\//, ""));
  }
  return "";
}

export async function extractDocx(bytes) {
  let files;
  try {
    files = await unzip(bytes);
  } catch (error) {
    if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) throw error;
    throw new Error("这份 Word 文档没有打开。请另存为 .docx 或 .txt 再上传。");
  }
  let xmlBytes = files.get("word/document.xml");
  if (!xmlBytes && files.get("[Content_Types].xml")) {
    const name = mainPartName(files.get("[Content_Types].xml"));
    if (name) xmlBytes = files.get(name);
  }
  if (!xmlBytes) throw new Error("这份 Word 文档里没有找到正文。");
  const text = docxXmlToText(new TextDecoder("utf-8").decode(xmlBytes));
  if (!text) throw new Error("这份 Word 文档里没有找到正文。");
  return text;
}
