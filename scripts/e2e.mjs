import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { once } from "node:events";
import puppeteer from "puppeteer-core";
import { writeU16, writeU32 } from "../js/bytes.js";

const root = new URL("..", import.meta.url);
const configPath = new URL("../js/config.js", import.meta.url);
const originalConfig = readFileSync(configPath, "utf8");
const shots = "/opt/cursor/artifacts";
mkdirSync(shots, { recursive: true });

const fullArticle = `<!doctype html><html><head>
<title>手里那一下 - 纸上</title>
<meta property="og:site_name" content="纸上">
<meta name="author" content="林深">
<meta property="article:published_time" content="2026-12-02">
<meta name="description" content="这只是摘要。">
</head><body><nav>网站地图</nav><article>
<h1>手里那一下</h1>
<p>口号、证书和效率工具，都替不了手里那一下。第一段要把这句话讲清楚，不能只停在态度。</p>
<p>三十五项卡脖子技术八年挪动，靠的是一炉钢、一只轴承地往下理。账要算完，不能用一句不怕卡把过程抹平。</p>
<p>一只烧麦两秒包好，是每天四十斤面粉练出来的手劲。手艺教出去，才算真的留住。</p>
<p>技术把每件事都变快之后，人手里剩下的日常反而成了要紧的东西。省下来的时间也要有地方放。</p>
<p>作文时可以把这几层拧成一句：批评要换成做法。结尾停在手上，不升到空泛的时代口号。</p>
</article></body></html>`;

const loginArticle = `<!doctype html><html><body><article>
<p>${"文章开头写了场景和判断，后面的论证没有出现。".repeat(4)}</p>
<p>请登录后继续阅读全文。</p>
</article></body></html>`;

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = new TextEncoder().encode(text);
    const data = deflateRawSync(raw);
    const nameBytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    writeU32(local, 0, 0x04034b50);
    writeU16(local, 8, 8);
    writeU32(local, 14, crc32(raw));
    writeU32(local, 18, data.length);
    writeU32(local, 22, raw.length);
    writeU16(local, 26, nameBytes.length);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    writeU32(central, 0, 0x02014b50);
    writeU16(central, 10, 8);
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
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 8, centrals.length);
  writeU16(eocd, 10, centrals.length);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, offset);
  const out = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of [...locals, ...centrals]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

function makePdf(sentence) {
  const stream = `BT /F1 18 Tf 36 100 Td (${sentence}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let index = 1; index < offsets.length; index += 1) {
    body += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return body;
}

function listen(server) {
  server.listen(0, "127.0.0.1");
  return once(server, "listening").then(() => server.address().port);
}

function start(command, args, env) {
  const child = spawn(command, args, { cwd: root.pathname, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk;
  });
  child.stderr.on("data", (chunk) => {
    log += chunk;
  });
  child.log = () => log;
  return child;
}

const fixture = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const html = path === "/login" ? loginArticle : fullArticle;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
});

const children = [];
let browser;

try {
  const fixturePort = await listen(fixture);
  const api = start("node", ["server/local.mjs"], { ALLOW_LOCAL_FETCH: "1", MOCK_AI: "1", PORT: "8787" });
  children.push(api);
  const web = start("python3", ["-m", "http.server", "8091", "--bind", "127.0.0.1"]);
  children.push(web);
  writeFileSync(
    configPath,
    originalConfig.replace(
      /^window\.SHIWEN_API_BASE\s*=\s*"[^"]*";/m,
      'window.SHIWEN_API_BASE = "http://127.0.0.1:8787";',
    ),
  );
  for (let i = 0; i < 50; i += 1) {
    try {
      const health = await fetch("http://127.0.0.1:8787/v1/health");
      if (health.ok) break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (i === 49) throw new Error(api.log());
  }

  const docx = "/tmp/shiwen-note.docx";
  const pdf = "/tmp/shiwen-note.pdf";
  const txt = "/tmp/shiwen-note.txt";
  writeFileSync(
    docx,
    makeZip({
      "word/document.xml":
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word文档里的这句应该排进正文。</w:t></w:r></w:p></w:body></w:document>',
    }),
  );
  writeFileSync(pdf, makePdf("This sentence comes from the uploaded PDF."));
  writeFileSync(txt, "纯文本笔记\n\n把日子过成可以回看的句子。\n");

  browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (error) => console.error("PAGEERROR", error));
  const origin = "http://127.0.0.1:8091";

  await page.goto(`${origin}/p.html`);
  await page.waitForSelector("#page-name");
  await page.type("#page-name", "小满的私人笔记");
  await page.type("#page-password", "xiaoman-note");
  await page.click("#create-page");
  await page.waitForSelector("#add-entry");
  if (await page.$("#edit-token")) throw new Error("the edit key was shown");
  if (page.url().includes("xiaoman-note") || page.url().includes("edit=")) throw new Error(`share url leaked a secret: ${page.url()}`);

  await page.click("#add-entry");
  await page.waitForSelector("#paste-text");
  const note = `私人测试标题甲乙丙

核心观点
句子没变，被撑开的是阅历。这句话要单独出现在核心观点里。

叙述要点
1. 翻拍让旧句子重新开口。
2. 理解有自己的时刻表。
`;
  await page.$eval("#paste-text", (el, value) => {
    el.value = value;
  }, note);
  await page.click("#use-paste");
  await page.waitForFunction(() => {
    const ready = document.querySelector("#read-ready");
    return ready && !ready.hidden;
  });
  await page.click("#arrange-manual");
  await page.waitForFunction(() => document.querySelector("#preview")?.innerText.includes("核心观点"));
  const title = await page.$eval("#entry-title", (el) => el.value);
  if (title !== "私人测试标题甲乙丙") throw new Error(`title was ${title}`);
  await page.click("#save-entry");
  await page.waitForSelector("#entry-view");
  const saved = await page.$eval("#entry-view", (el) => el.innerText);
  if (!saved.includes("被撑开的是阅历")) throw new Error(saved);
  if (await page.$("#key-reveal")) {
    await page.evaluate(() => document.querySelector("#key-reveal .btn-primary").click());
  }
  await page.screenshot({ path: `${shots}/personal-entry.png`, fullPage: true });
  const shareUrl = page.url();

  const guestContext = await browser.createBrowserContext();
  const guest = await guestContext.newPage();
  guest.setDefaultTimeout(20000);
  await guest.goto(shareUrl);
  await guest.waitForSelector("#entry-view");
  const guestText = await guest.$eval("#entry-view", (el) => el.innerText);
  if (!guestText.includes("被撑开的是阅历")) throw new Error(guestText);
  if (await guest.$("#add-entry")) throw new Error("guest can add");
  if (await guest.$("#save-entry")) throw new Error("guest can save");
  if (await guest.$("#delete-entry")) throw new Error("guest can delete");
  if (await guest.$("#tab-paste")) throw new Error("guest sees the editor");
  await guest.click("summary");
  await guest.type("#restore-key", "this-is-not-the-real-edit-key");
  await guest.click("#restore-button");
  await guest.waitForFunction(() => document.body.innerText.includes("密码不正确"));
  if (await guest.$("#save-entry")) throw new Error("wrong key opened the editor");
  await guest.screenshot({ path: `${shots}/personal-readonly.png`, fullPage: true });

  await page.goto(`${origin}/p.html?id=${new URL(shareUrl).searchParams.get("id")}&new=1`);
  await page.waitForSelector("#tab-url");
  await page.click("#tab-url");
  await page.type("#url-input", `http://127.0.0.1:${fixturePort}/login`);
  await page.click("#fetch-url");
  await page.waitForFunction(() => {
    const button = document.querySelector("#fetch-url");
    const msg = document.querySelector("#panel-url .msg");
    return button && !button.disabled && msg && (msg.innerText.includes("登录") || msg.innerText.includes("请改用上传"));
  });
  const refused = await page.$eval("#panel-url .msg", (el) => el.innerText);
  if (!refused.includes("请改用上传") && !refused.includes("粘贴")) throw new Error(refused);
  if ((await page.$eval("#entry-body", (el) => el.value)).includes("请登录后继续")) {
    throw new Error("partial login text was placed in the editor");
  }
  if (await page.$eval("#read-ready", (el) => !el.hidden)) {
    throw new Error("a partial page was offered for appreciation");
  }
  await page.screenshot({ path: `${shots}/url-rejected.png`, fullPage: true });

  await page.click("#tab-url");
  await page.$eval("#url-input", (el) => {
    el.value = "";
  });
  await page.type("#url-input", `http://127.0.0.1:${fixturePort}/full`);
  await page.click("#fetch-url");
  await page.waitForFunction(() => {
    const ready = document.querySelector("#read-ready");
    return ready && !ready.hidden && document.body.innerText.includes("已经读到全文");
  });
  await page.click("#arrange-manual");
  await page.waitForFunction(() => document.querySelector("#preview")?.innerText.includes("批评要换成做法"));
  if ((await page.$eval("#preview", (el) => el.innerText)).includes("网站地图")) throw new Error("navigation was kept");
  await page.click("#save-entry");
  await page.waitForSelector("#entry-view");

  await page.goto(`${origin}/p.html?id=${new URL(shareUrl).searchParams.get("id")}&new=1`);
  await page.waitForSelector("#tab-file");
  await page.click("#tab-file");
  const input = await page.$("#file-input");
  async function uploadAndArrange(path, snippet) {
    const before = await page.$eval("#read-summary", (el) => el.textContent);
    await input.uploadFile(path);
    await page.waitForFunction((prev) => {
      const ready = document.querySelector("#read-ready");
      const summary = document.querySelector("#read-summary")?.textContent || "";
      return ready && !ready.hidden && summary && summary !== prev && document.body.innerText.includes("已经从文档里读出文字");
    }, {}, before);
    await page.click("#arrange-manual");
    await page.waitForFunction((text) => document.querySelector("#preview")?.innerText.includes(text), {}, snippet);
  }
  await uploadAndArrange(txt, "可以回看的句子");
  await uploadAndArrange(docx, "Word文档里的这句");
  await uploadAndArrange(pdf, "uploaded PDF");
  await page.setViewport({ width: 390, height: 844 });
  await page.screenshot({ path: `${shots}/personal-mobile.png`, fullPage: true });
  await page.setViewport({ width: 1100, height: 900 });
  if (!(await page.$eval("#entry-title", (el) => el.value.trim()))) {
    await page.$eval("#entry-title", (el) => {
      el.value = "上传的笔记";
    });
  }
  await page.click("#save-entry");
  await page.waitForSelector("#entry-view");

  await page.goto(`${origin}/p.html?id=${new URL(shareUrl).searchParams.get("id")}&new=1`);
  await page.waitForSelector("#paste-text");
  const plain = "口号替不了手上的活。账要算完，手艺要守住。把日子过成可以回看的句子，批评要换成做法，结尾停在手上。".repeat(2);
  await page.$eval("#paste-text", (el, value) => {
    el.value = value;
  }, plain);
  await page.click("#use-paste");
  await page.waitForSelector("#auto-appreciate");
  const short = "只有十几二十个字而已";
  await page.$eval("#paste-text", (el, value) => {
    el.value = value;
  }, short);
  await page.click("#use-paste");
  await page.click("#auto-appreciate");
  await page.waitForFunction(() => document.body.innerText.includes("太短"));
  await page.$eval("#paste-text", (el, value) => {
    el.value = value;
  }, plain);
  await page.click("#use-paste");
  await page.click("#auto-appreciate");
  await page.waitForFunction(() => document.querySelector("#preview")?.innerText.includes("自动赏析试写"));
  if (!page.url().includes("new=1")) throw new Error(`auto appreciation saved itself: ${page.url()}`);
  await page.$eval("[name=core]", (el) => {
    el.value = "改过的核心观点，还没点保存。";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector("#preview")?.innerText.includes("改过的核心观点"));
  if (!page.url().includes("new=1")) throw new Error("editing the preview saved the entry");
  if (!(await page.$eval("#preview", (el) => el.innerText)).includes("今日一问")) {
    throw new Error("deep sections were not previewed");
  }
  await page.screenshot({ path: `${shots}/auto-preview.png`, fullPage: true });
  await page.click("#save-entry");
  await page.waitForSelector("#entry-view");
  const autoSaved = await page.$eval("#entry-view", (el) => el.innerText);
  if (!autoSaved.includes("改过的核心观点")) throw new Error(autoSaved);
  if (autoSaved.includes(plain)) throw new Error("full source was stored as the appreciation");

  await page.goto(`${origin}/index.html`);
  const indexText = await page.$eval("body", (el) => el.innerText);
  if (indexText.includes("私人测试标题甲乙丙") || indexText.includes("小满的私人笔记")) {
    throw new Error("personal content leaked into the catalog");
  }
  if (!indexText.includes("目前收录 22 则")) throw new Error("catalog changed");
  await page.screenshot({ path: `${shots}/public-catalog.png`, fullPage: false });
  await page.goto(`${origin}/essays/kewen.html`);
  await page.waitForSelector("h1");
  console.log("e2e ok", shareUrl);
} finally {
  writeFileSync(configPath, originalConfig);
  if (browser) await browser.close();
  fixture.close();
  for (const child of children) child.kill();
}
