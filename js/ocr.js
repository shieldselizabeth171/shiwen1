const CJK = /[\u4e00-\u9fff]/g;

export function imageKind(file) {
  const name = String(file?.name || "").toLowerCase();
  const type = String(file?.type || "").toLowerCase();
  if (/heic|heif/.test(type) || /\.hei[cf]$/.test(name)) return "heic";
  if (/png|jpe?g|webp/.test(type) || /\.(png|jpe?g|webp)$/.test(name)) return "common";
  return "";
}

export function assessRecognition(text, confidence) {
  const compact = String(text || "").replace(/\s+/g, "");
  const cjk = (compact.match(CJK) || []).length;
  const total = [...compact].length;
  if (cjk < 24 || total < 40) {
    return {
      ok: false,
      message: "识别结果太短或太碎，不能当成全文。请换一张更清晰、更完整的截图，或在下面把文字改完整后再使用。",
    };
  }
  if (cjk / total < 0.3) {
    return {
      ok: false,
      message: "识别结果里中文太少，看起来不像一篇完整文章。请先改完再使用，不要把残缺识别直接保存。",
    };
  }
  if (typeof confidence === "number" && confidence > 0 && confidence < 45) {
    return {
      ok: false,
      message: "这张图的识别信心较低，文字可能有错漏。请先通读修改，确认是全文后再使用。不要把它直接当成完整原文。",
    };
  }
  return {
    ok: true,
    message: "请通读下面的文字，改掉认错的地方，确认是全文后再使用。确认之前不会保存，也不会自动调用北辰。",
  };
}

export function tidyOcrText(text) {
  const raw = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/"([^"\n]{1,120})"/g, "「$1」");
  const lines = raw.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim());
  const merged = [];
  for (const line of lines) {
    if (!line) {
      if (merged.length && merged[merged.length - 1] !== "") merged.push("");
      continue;
    }
    const prev = merged.length ? merged[merged.length - 1] : "";
    const prevEnds = /[。！？…」』]$/.test(prev);
    const heading = [...line].length <= 16 && !/[。！？]/.test(line);
    if (prev && prev !== "" && !prevEnds && !heading && [...prev].length >= 18) merged[merged.length - 1] = prev + line;
    else merged.push(line);
  }
  return merged.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function assertReviewedText(text) {
  const raw = String(text || "").trim();
  const assessed = assessRecognition(raw, null);
  if (!assessed.ok) throw new Error(assessed.message);
  return raw;
}

export async function imageFileToCanvas(file, deps = {}) {
  if (!file) throw new Error("请先选择一张截图或照片。");
  const kind = imageKind(file);
  if (!kind) throw new Error("请选择 PNG、JPG、JPEG、WEBP 或 HEIC 图片。");
  const createBitmap = deps.createImageBitmap || globalThis.createImageBitmap;
  const doc = deps.document || globalThis.document;
  if (typeof createBitmap !== "function" || !doc?.createElement) {
    throw new Error("当前浏览器不能读取这张图片。请改用 JPG 或 PNG，或直接粘贴正文。");
  }
  let bitmap;
  try {
    bitmap = await createBitmap(file);
  } catch {
    throw new Error(
      kind === "heic"
        ? "这张是 HEIC 照片，当前浏览器读不了。请先在相册里导出为 JPG 或 PNG，再重新选择。"
        : "这张图片无法打开。请换一张 PNG、JPG 或 WEBP。",
    );
  }
  const maxEdge = 2200;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
  const canvas = doc.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不能读取这张图片。请改为粘贴正文。");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (typeof bitmap.close === "function") bitmap.close();
  return canvas;
}

async function simdSupported() {
  try {
    return WebAssembly.validate(
      Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
    );
  } catch {
    return false;
  }
}

async function defaultOcr(canvas) {
  const base = new URL("./vendor/tesseract/", import.meta.url);
  const loaded = await import(/* @vite-ignore */ new URL("tesseract.esm.min.js", base).href);
  const api = loaded.createWorker ? loaded : loaded.default || {};
  if (typeof api.createWorker !== "function") {
    throw new Error("识别组件没有加载成功。");
  }
  const simd = await simdSupported();
  const coreName = simd ? "tesseract-core-simd-lstm.js" : "tesseract-core-lstm.js";
  const worker = await api.createWorker("chi_sim", 1, {
    workerPath: new URL("worker.min.js", base).href,
    corePath: new URL(coreName, base).href,
    langPath: new URL("lang", base).href,
    workerBlobURL: false,
    gzip: false,
    cacheMethod: "write",
    cachePath: "shiwen-ocr",
  });
  try {
    const recognized = await worker.recognize(canvas);
    const data = recognized?.data || {};
    return { text: data.text || "", confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}

export async function recognizeImage(file, deps = {}) {
  const canvas = await imageFileToCanvas(file, deps);
  const run = deps.runOcr || defaultOcr;
  try {
    const result = await run(canvas);
    return {
      text: tidyOcrText(result?.text || ""),
      confidence: typeof result?.confidence === "number" ? result.confidence : null,
    };
  } catch (error) {
    if (error instanceof Error && /请|不能|无法|HEIC|JPG/.test(error.message)) throw error;
    throw new Error("这张图片没有识别成文字。请换一张更清晰的截图，或改为粘贴正文。图片没有上传。");
  }
}

export const ocrRuntime = {
  recognize: recognizeImage,
};
