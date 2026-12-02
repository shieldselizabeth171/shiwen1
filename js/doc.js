import { u16, u32 } from "./bytes.js";
import { decodeBytes } from "./decode.js";

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;

const DOC_ERROR = "这份 .doc 没有读出正文。可以在 Word 里另存为 .docx 或 .txt，再上传。";

function fail() {
  throw new Error(DOC_ERROR);
}

function sectorOffset(id, sectorSize) {
  return (id + 1) * sectorSize;
}

function chain(start, table, limit) {
  const ids = [];
  const seen = new Set();
  let id = start >>> 0;
  while (id < 0xfffffff0) {
    if (id >= table.length) fail();
    if (seen.has(id)) fail();
    seen.add(id);
    ids.push(id);
    if (ids.length > limit) fail();
    id = table[id];
  }
  return ids;
}

function readChained(bytes, start, table, blockSize, source, offsetOf, byteLength) {
  const ids = chain(start, table, Math.ceil(byteLength / blockSize) + 2);
  const out = new Uint8Array(ids.length * blockSize);
  ids.forEach((id, index) => {
    const offset = offsetOf(id);
    if (offset < 0 || offset + blockSize > source.length) fail();
    out.set(source.subarray(offset, offset + blockSize), index * blockSize);
  });
  return out.subarray(0, byteLength);
}

function decodeName(bytes) {
  return new TextDecoder("utf-16le").decode(bytes).replace(/\u0000/g, "");
}

function readDirectory(bytes) {
  const count = Math.floor(bytes.length / 128);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const offset = index * 128;
    const nameBytes = u16(bytes, offset + 64);
    const nameLength = Math.max(0, Math.min(64, nameBytes) - 2);
    entries.push({
      name: decodeName(bytes.subarray(offset, offset + nameLength)),
      type: bytes[offset + 66],
      left: u32(bytes, offset + 68),
      right: u32(bytes, offset + 72),
      child: u32(bytes, offset + 76),
      start: u32(bytes, offset + 116),
      size: u32(bytes, offset + 120),
    });
  }
  return entries;
}

function readOleStreams(bytes) {
  if (bytes.length < 512 || bytes[0] !== 0xd0 || bytes[1] !== 0xcf) fail();
  const sectorShift = u16(bytes, 0x1e);
  const shortShift = u16(bytes, 0x20);
  if (sectorShift < 9 || sectorShift > 12 || shortShift < 6 || shortShift > 12) fail();
  const sectorSize = 1 << sectorShift;
  const shortSize = 1 << shortShift;
  const satCount = u32(bytes, 0x2c);
  const directoryStart = u32(bytes, 0x30);
  const miniCutoff = u32(bytes, 0x38);
  const shortSatStart = u32(bytes, 0x3c);
  const masterStart = u32(bytes, 0x44);
  const masterCount = u32(bytes, 0x48);
  if (!satCount || satCount > 100000) fail();

  const fatSectors = [];
  for (let index = 0; index < 109 && fatSectors.length < satCount; index += 1) {
    const id = u32(bytes, 0x4c + index * 4);
    if (id !== FREESECT) fatSectors.push(id);
  }
  let nextMaster = masterStart;
  let guard = 0;
  while (fatSectors.length < satCount && nextMaster < 0xfffffff0 && guard < masterCount + 1) {
    guard += 1;
    const offset = sectorOffset(nextMaster, sectorSize);
    if (offset + sectorSize > bytes.length) fail();
    const sector = bytes.subarray(offset, offset + sectorSize);
    for (let cursor = 0; cursor < sectorSize - 4 && fatSectors.length < satCount; cursor += 4) {
      fatSectors.push(u32(sector, cursor));
    }
    nextMaster = u32(sector, sectorSize - 4);
  }
  if (fatSectors.length < satCount) fail();

  const fat = [];
  for (const id of fatSectors) {
    const offset = sectorOffset(id, sectorSize);
    if (offset + sectorSize > bytes.length) fail();
    for (let cursor = 0; cursor < sectorSize; cursor += 4) fat.push(u32(bytes, offset + cursor));
  }

  const directoryBytes = readChained(
    bytes,
    directoryStart,
    fat,
    sectorSize,
    bytes,
    (id) => sectorOffset(id, sectorSize),
    sectorSize * 64,
  );
  const entries = readDirectory(directoryBytes);
  const root = entries.find((entry) => entry.type === 5);
  if (!root) fail();

  let miniFat = [];
  if (shortSatStart < 0xfffffff0) {
    const shortSat = readChained(
      bytes,
      shortSatStart,
      fat,
      sectorSize,
      bytes,
      (id) => sectorOffset(id, sectorSize),
      sectorSize * 32,
    );
    for (let cursor = 0; cursor < shortSat.length; cursor += 4) miniFat.push(u32(shortSat, cursor));
  }

  let miniStream = new Uint8Array(0);
  if (root.start < 0xfffffff0 && root.size > 0) {
    miniStream = readChained(
      bytes,
      root.start,
      fat,
      sectorSize,
      bytes,
      (id) => sectorOffset(id, sectorSize),
      root.size,
    );
  }

  function streamBytes(entry) {
    if (!entry.size) return new Uint8Array(0);
    if (entry.size < miniCutoff && miniFat.length) {
      return readChained(
        bytes,
        entry.start,
        miniFat,
        shortSize,
        miniStream,
        (id) => id * shortSize,
        entry.size,
      );
    }
    return readChained(
      bytes,
      entry.start,
      fat,
      sectorSize,
      bytes,
      (id) => sectorOffset(id, sectorSize),
      entry.size,
    );
  }

  const streams = new Map();
  const seen = new Set();
  function walk(id) {
    if (id === NOSTREAM || id >= entries.length || seen.has(id)) return;
    seen.add(id);
    const entry = entries[id];
    walk(entry.left);
    walk(entry.right);
    if (entry.type === 2) streams.set(entry.name, streamBytes(entry));
    if (entry.type === 1 || entry.type === 5) walk(entry.child);
  }
  walk(root.child);
  return streams;
}

function utf16le(bytes) {
  return new TextDecoder("utf-16le").decode(bytes);
}

function decodePiece(bytes) {
  let high = 0;
  for (const value of bytes) if (value >= 0xa1) high += 1;
  if (high > 8) return decodeBytes(bytes, "gb18030");
  let text = "";
  for (const value of bytes) text += String.fromCharCode(value);
  return text;
}

function cleanWord(text) {
  let output = text
    .replace(/[\u0002\u0005\u0008]/g, "")
    .replace(/\u0007/g, "\t")
    .replace(/[\u000a\u000b\u000c\r]/g, "\n");
  let previous;
  do {
    previous = output;
    output = output.replace(/\u0013[^\u0013\u0014\u0015]*\u0014?([^\u0013\u0014\u0015]*)\u0015/g, "$1");
  } while (output !== previous);
  return output.replace(/[\u0000-\u0008]/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function readPieces(word, table, start, end) {
  let pos = start;
  while (pos < end) {
    const flag = table[pos];
    if (flag !== 1) break;
    if (pos + 3 > end) fail();
    const skip = u16(table, pos + 1);
    pos += 3 + skip;
  }
  if (pos >= end || table[pos] !== 2) fail();
  pos += 1;
  if (pos + 4 > end) fail();
  const byteLength = u32(table, pos);
  pos += 4;
  const count = (byteLength - 4) / 12;
  if (!Number.isInteger(count) || count < 1 || count > 100000) fail();
  if (pos + (count + 1) * 4 + count * 8 > table.length) fail();
  let text = "";
  for (let index = 0; index < count; index += 1) {
    const fcOffset = pos + (count + 1) * 4 + index * 8 + 2;
    let fc = u32(table, fcOffset);
    const chars = u32(table, pos + (index + 1) * 4) - u32(table, pos + index * 4);
    if (chars < 0 || chars > 5_000_000) fail();
    const unicode = (fc & 0x40000000) === 0;
    fc &= 0x3fffffff;
    const filePos = unicode ? fc : Math.floor(fc / 2);
    const size = chars * (unicode ? 2 : 1);
    if (filePos + size > word.length) fail();
    const slice = word.subarray(filePos, filePos + size);
    text += unicode ? utf16le(slice) : decodePiece(slice);
  }
  return text;
}

export function extractDocText(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const streams = readOleStreams(data);
  const word = streams.get("WordDocument");
  if (!word || word.length < 0x1a8 || u16(word, 0) !== 0xa5ec) fail();
  const flags = u16(word, 0x0a);
  const table = (flags & 0x0200) !== 0 ? streams.get("1Table") : streams.get("0Table");
  if (!table) fail();
  const ccpText = u32(word, 0x4c);
  const fcClx = u32(word, 0x1a2);
  const lcbClx = u32(word, 0x1a6);
  if (!lcbClx || fcClx > table.length || fcClx + lcbClx > table.length) fail();
  const text = readPieces(word, table, fcClx, fcClx + lcbClx);
  const body = text.slice(0, ccpText || text.length);
  const cleaned = cleanWord(body);
  if (!cleaned) fail();
  return cleaned;
}

export function isOleDoc(bytes) {
  return bytes.length > 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

export { FATSECT };
