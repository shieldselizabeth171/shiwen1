import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";

function mockAi() {
  return {
    async run() {
      return {
        response: JSON.stringify({
          title: "自动赏析试写",
          core: "自动赏析试写：把判断落到谁来负责。",
          points: "1. 文章先给出一个具体场景。\n2. 后面的道理从这件事里长出来。",
          quotes: "「手里那一下」\n——原文",
          writingTips: "先写一件看得见的事，再写这事逼出的判断。",
          howToUse: "不要只复述立场，把「谁来做」写成文章的转折。",
          split: "示例拆法：题眼可以拆成「做到」和「说到」。这不是某次真题。",
          paragraph: "- 概念界定段：先写手里的那一下，再界定它不是态度。",
          era: "原文没有点明可接的公开文件，使用时请自己核对。",
          sentence: "能留下的，往往不是更快，而是有人肯把这件事做完。\n思维招式：理关系",
          themes: "1. **责任**：把结果交到具体的人手里。\n可迁移句：速度替不了承担。",
          question: "当工具把过程变短，人还该把哪一段留在自己手里？",
        }),
      };
    },
  };
}

const root = join(dirname(fileURLToPath(import.meta.url)), "data");
const file = join(root, "store.json");
const port = Number(process.env.PORT || 8787);
const host = "127.0.0.1";

function loadDb() {
  try {
    return createMemoryDb(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return createMemoryDb();
  }
}

const db = loadDb();
let writing = Promise.resolve();

function save() {
  writing = writing.then(() => {
    mkdirSync(root, { recursive: true });
    writeFileSync(file, JSON.stringify(db.snapshot()));
  });
  return writing;
}

const persistent = new Proxy(db, {
  get(target, prop) {
    const value = target[prop];
    if (typeof value !== "function") return value;
    const mutating = new Set([
      "createPage",
      "renamePage",
      "deletePage",
      "insertEntry",
      "updateEntry",
      "deleteEntry",
      "insertJob",
      "finishJob",
    ]);
    if (!mutating.has(prop)) return value.bind(target);
    return async (...args) => {
      const result = await value.apply(target, args);
      await save();
      return result;
    };
  },
});

const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value == null || key === "host" || key === "content-length" || key === "transfer-encoding") continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    const request = new Request(`http://${host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const response = await handle(request, {
      db: persistent,
      ip: req.socket.remoteAddress || "",
      allowPrivate: process.env.ALLOW_LOCAL_FETCH === "1",
      ai: process.env.MOCK_AI === "1" ? mockAi() : undefined,
      beichen: {
        url: process.env.BEICHEN_API_URL || "",
        apiKey: process.env.BEICHEN_API_KEY || "",
        model: process.env.BEICHEN_MODEL || "",
      },
    });
    const payload = Buffer.from(await response.arrayBuffer());
    const out = {};
    response.headers.forEach((value, key) => {
      out[key] = value;
    });
    res.writeHead(response.status, out);
    res.end(payload);
  } catch (error) {
    console.error(error);
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "服务暂时不可用，请稍后再试。" }));
  }
});

server.listen(port, host, () => {
  console.log(`自留文库接口已在 http://${host}:${port}`);
});
