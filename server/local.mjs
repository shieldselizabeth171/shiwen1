import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "../worker/src/handle.js";
import { createMemoryDb } from "../worker/src/memory.js";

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
    res.end(JSON.stringify({ ok: false, error: "服务暂时出了问题，请稍后再试。" }));
  }
});

server.listen(port, host, () => {
  console.log(`个人页面接口已在 http://${host}:${port}`);
});
