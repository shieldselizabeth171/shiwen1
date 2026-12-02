const ALIASES = {
  utf8: "utf-8",
  "utf-8": "utf-8",
  unicode: "utf-8",
  gb2312: "gb18030",
  gbk: "gb18030",
  gb18030: "gb18030",
  cp936: "gb18030",
  big5: "big5",
  cp950: "big5",
};

export function stripBom(text) {
  if (text && text.charCodeAt(0) === 0xfeff) return text.slice(1);
  return text || "";
}

function alias(label) {
  if (!label) return "";
  const key = String(label).trim().toLowerCase().replace(/['"]/g, "");
  return ALIASES[key] || key;
}

function tryDecode(bytes, name) {
  try {
    return new TextDecoder(name, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function charsetFrom(contentTypeOrHtmlHead) {
  const match = /charset\s*=\s*["']?\s*([\w.-]+)/i.exec(contentTypeOrHtmlHead || "");
  return alias(match ? match[1] : "");
}

export function decodeBytes(bytes, label) {
  const preferred = alias(label);
  if (preferred && preferred !== "utf-8") {
    const decoded = tryDecode(bytes, preferred);
    if (decoded != null) return stripBom(decoded);
  }
  const utf8 = tryDecode(bytes, "utf-8");
  if (utf8 != null) return stripBom(utf8);
  for (const name of ["gb18030", "big5"]) {
    const decoded = tryDecode(bytes, name);
    if (decoded != null) return stripBom(decoded);
  }
  return stripBom(new TextDecoder("utf-8").decode(bytes));
}

export function decodeHtmlBytes(bytes, contentType) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const label = charsetFrom(contentType) || charsetFrom(head) || "utf-8";
  return decodeBytes(bytes, label);
}

export function decodeTextFile(bytes) {
  return decodeBytes(bytes, "");
}
