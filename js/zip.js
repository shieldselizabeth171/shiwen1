import { u16, u32 } from "./bytes.js";

const MAX_ENTRIES = 80;
const MAX_TOTAL = 8 * 1024 * 1024;

function fail(message) {
  return new Error(message);
}

function findEocd(bytes) {
  const start = Math.max(0, bytes.length - 22 - 65536);
  for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
    if (u32(bytes, offset) === 0x06054b50) return offset;
  }
  return -1;
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readLocal(bytes, offset, method, compressedSize) {
  if (offset + 30 > bytes.length || u32(bytes, offset) !== 0x04034b50) {
    throw fail("这个压缩包读不开。");
  }
  const nameLength = u16(bytes, offset + 26);
  const extraLength = u16(bytes, offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  if (start + compressedSize > bytes.length) throw fail("这个压缩包读不开。");
  const slice = bytes.subarray(start, start + compressedSize);
  if (method === 0) return slice;
  if (method === 8) return inflateRaw(slice);
  throw fail("这份文档的压缩方式读不了，请另存一次再上传。");
}

export async function unzip(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const eocd = findEocd(bytes);
  if (eocd < 0) throw fail("这个压缩包读不开。");
  const count = u16(bytes, eocd + 10);
  const directoryOffset = u32(bytes, eocd + 16);
  if (count > MAX_ENTRIES) throw fail("文档里的部件太多，没有继续读取。");
  const files = new Map();
  let cursor = directoryOffset;
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > bytes.length || u32(bytes, cursor) !== 0x02014b50) {
      throw fail("这个压缩包读不开。");
    }
    const method = u16(bytes, cursor + 10);
    const compressedSize = u32(bytes, cursor + 20);
    const uncompressedSize = u32(bytes, cursor + 24);
    const nameLength = u16(bytes, cursor + 28);
    const extraLength = u16(bytes, cursor + 30);
    const commentLength = u16(bytes, cursor + 32);
    const localOffset = u32(bytes, cursor + 42);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff) {
      throw fail("这份文档的打包方式读不了，请另存一次再上传。");
    }
    total += uncompressedSize;
    if (total > MAX_TOTAL) throw fail("文档解压后太大，没有继续读取。");
    files.set(name.replace(/\\/g, "/"), await readLocal(bytes, localOffset, method, compressedSize));
  }
  return files;
}
