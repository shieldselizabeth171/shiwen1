import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import { writeU16, writeU32 } from "../js/bytes.js";
import { extractDocx } from "../js/docx.js";

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

function makeZip(files, method) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = new TextEncoder().encode(text);
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameBytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    writeU32(local, 0, 0x04034b50);
    writeU16(local, 8, method);
    writeU32(local, 14, crc32(raw));
    writeU32(local, 18, data.length);
    writeU32(local, 22, raw.length);
    writeU16(local, 26, nameBytes.length);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    writeU32(central, 0, 0x02014b50);
    writeU16(central, 10, method);
    writeU32(central, 16, crc32(raw));
    writeU32(central, 20, data.length);
    writeU32(central, 24, raw.length);
    writeU16(central, 28, nameBytes.length);
    writeU32(central, 42, offset);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralStart = offset;
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 8, centrals.length);
  writeU16(eocd, 10, centrals.length);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, centralStart);
  const out = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of locals) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centrals) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>长大以后</w:t></w:r></w:p>
<w:p><w:r><w:t>句子还是那些，被撑开的是阅历。</w:t></w:r></w:p>
<w:p><w:r><w:t>甲&amp;乙</w:t></w:r></w:p>
</w:body></w:document>`;

test("reads docx paragraphs stored or deflated", async () => {
  for (const method of [0, 8]) {
    const text = await extractDocx(makeZip({ "word/document.xml": xml }, method));
    assert.match(text, /长大以后/);
    assert.match(text, /被撑开的是阅历/);
    assert.match(text, /甲&乙/);
  }
});
