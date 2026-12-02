import { decodeBytes } from "./decode.js";

function decodeHexByte(buffer, codepage) {
  if (!buffer.length) return "";
  return decodeBytes(new Uint8Array(buffer), codepage === "936" ? "gb18030" : "windows-1252");
}

export function rtfToText(bytes) {
  const source = new TextDecoder("latin1").decode(bytes);
  if (!source.includes("{\\rtf")) {
    throw new Error("这份 .doc 没有读出正文。可以在 Word 里另存为 .docx 或 .txt，再上传。");
  }
  const codepage = /\\ansicpg(\d+)/.exec(source)?.[1] || "1252";
  let out = "";
  let hex = [];
  let i = 0;
  const flush = () => {
    if (!hex.length) return;
    out += decodeHexByte(hex, codepage);
    hex = [];
  };
  while (i < source.length) {
    const ch = source[i];
    if (ch === "{") {
      flush();
      i += 1;
      continue;
    }
    if (ch === "}") {
      flush();
      i += 1;
      continue;
    }
    if (ch !== "\\") {
      flush();
      out += ch;
      i += 1;
      continue;
    }
    i += 1;
    if (i >= source.length) break;
    const next = source[i];
    if (next === "'") {
      const pair = source.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(pair)) {
        hex.push(parseInt(pair, 16));
        i += 3;
        continue;
      }
    }
    flush();
    if (next === "\\" || next === "{" || next === "}") {
      out += next;
      i += 1;
      continue;
    }
    if (next === "u" && /-?\d/.test(source[i + 1] || "")) {
      i += 1;
      let sign = 1;
      if (source[i] === "-") {
        sign = -1;
        i += 1;
      }
      let num = "";
      while (i < source.length && /\d/.test(source[i])) {
        num += source[i];
        i += 1;
      }
      let code = sign * Number(num);
      if (code < 0) code += 65536;
      out += String.fromCharCode(code);
      if (source[i] === " " || source[i] === "?") i += 1;
      continue;
    }
    let word = "";
    while (i < source.length && /[a-zA-Z]/.test(source[i])) {
      word += source[i];
      i += 1;
    }
    if (source[i] === "-") i += 1;
    while (i < source.length && /\d/.test(source[i])) i += 1;
    if (source[i] === " ") i += 1;
    if (word === "par" || word === "line") out += "\n";
    else if (word === "tab") out += "\t";
  }
  flush();
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
