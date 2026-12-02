import assert from "node:assert/strict";
import test from "node:test";
import { writeU16, writeU32 } from "../js/bytes.js";
import { extractDocText } from "../js/doc.js";
import { htmlToPlain } from "../js/htmltext.js";
import { rtfToText } from "../js/rtf.js";

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;

function utf16(text) {
  const out = new Uint8Array(text.length * 2);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    out[index * 2] = code & 255;
    out[index * 2 + 1] = code >> 8;
  }
  return out;
}

function blankEntry() {
  const bytes = new Uint8Array(128);
  writeU32(bytes, 68, NOSTREAM);
  writeU32(bytes, 72, NOSTREAM);
  writeU32(bytes, 76, NOSTREAM);
  writeU32(bytes, 116, ENDOFCHAIN);
  return bytes;
}

function putName(entry, name) {
  const encoded = utf16(name);
  entry.set(encoded, 0);
  writeU16(entry, 64, encoded.length + 2);
}

function buildDoc(text) {
  const chars = [...text].length;
  const table = new Uint8Array(21);
  table[0] = 2;
  writeU32(table, 1, 16);
  writeU32(table, 5, 0);
  writeU32(table, 9, chars);
  writeU32(table, 15, 0x800);

  const word = new Uint8Array(4608);
  word[0] = 0xec;
  word[1] = 0xa5;
  writeU32(word, 0x4c, chars);
  writeU32(word, 0x1a2, 0);
  writeU32(word, 0x1a6, table.length);
  word.set(utf16(text), 0x800);

  const fat = new Uint8Array(512);
  for (let index = 0; index < 128; index += 1) writeU32(fat, index * 4, FREESECT);
  writeU32(fat, 0, FATSECT);
  writeU32(fat, 4, ENDOFCHAIN);
  writeU32(fat, 8, ENDOFCHAIN);
  for (let sector = 3; sector < 11; sector += 1) writeU32(fat, sector * 4, sector + 1);
  writeU32(fat, 11 * 4, ENDOFCHAIN);
  writeU32(fat, 12 * 4, ENDOFCHAIN);

  const mini = new Uint8Array(512);
  for (let index = 0; index < 128; index += 1) writeU32(mini, index * 4, FREESECT);
  writeU32(mini, 0, ENDOFCHAIN);

  const root = blankEntry();
  putName(root, "Root Entry");
  root[66] = 5;
  root[67] = 1;
  writeU32(root, 76, 1);
  writeU32(root, 116, 12);
  writeU32(root, 120, 64);

  const tableEntry = blankEntry();
  putName(tableEntry, "0Table");
  tableEntry[66] = 2;
  tableEntry[67] = 1;
  writeU32(tableEntry, 72, 2);
  writeU32(tableEntry, 116, 0);
  writeU32(tableEntry, 120, table.length);

  const wordEntry = blankEntry();
  putName(wordEntry, "WordDocument");
  wordEntry[66] = 2;
  wordEntry[67] = 1;
  writeU32(wordEntry, 116, 3);
  writeU32(wordEntry, 120, word.length);

  const header = new Uint8Array(512);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  writeU16(header, 0x1e, 9);
  writeU16(header, 0x20, 6);
  writeU32(header, 0x2c, 1);
  writeU32(header, 0x30, 1);
  writeU32(header, 0x38, 4096);
  writeU32(header, 0x3c, 2);
  writeU32(header, 0x40, 1);
  writeU32(header, 0x44, ENDOFCHAIN);
  for (let index = 1; index < 109; index += 1) writeU32(header, 0x4c + index * 4, FREESECT);

  const file = new Uint8Array(512 * 14);
  file.set(header, 0);
  file.set(fat, 512);
  const directory = new Uint8Array(512);
  directory.set(root, 0);
  directory.set(tableEntry, 128);
  directory.set(wordEntry, 256);
  file.set(directory, 1024);
  file.set(mini, 1536);
  file.set(word, 2048);
  file.set(table, 6656);
  return file;
}

test("extracts Chinese text from a Word 97 document", () => {
  const text = extractDocText(buildDoc("甲乙丙丁。\r戊己庚辛。"));
  assert.equal(text, "甲乙丙丁。\n戊己庚辛。");
});

test("extracts unicode RTF and old HTML word files", () => {
  const rtf = new TextEncoder().encode("{\\rtf1\\ansi\\u30002?\\u20057?\\par\\u23436?\\u25972?\\u12290?}");
  assert.equal(rtfToText(rtf), "甲乙\n完整。");
  assert.match(htmlToPlain("<html><body><p>第一段。</p><p>第二段。</p></body></html>"), /第一段。\s*第二段。/);
});
