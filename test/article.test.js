import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { extractArticleFromDocument } from "../js/article.js";
import { stripNonArticleHtml } from "../js/htmltext.js";

function doc(html) {
  return parseHTML(html).document;
}

const full = `<!doctype html><html><head>
<title>手里那一下 - 纸上</title>
<meta property="og:site_name" content="纸上">
<meta property="og:title" content="手里那一下">
<meta name="author" content="林深">
<meta property="article:published_time" content="2026-12-02T08:00:00+08:00">
<meta name="description" content="这只是摘要，后面还有很长的正文。">
</head><body>
<nav><a href="/map">网站地图</a><a href="/about">关于我们</a></nav>
<article>
<h1>手里那一下</h1>
<p>口号、证书和效率工具，都替不了手里那一下。第一段要把这句话讲清楚，不能只停在态度。</p>
<p>三十五项卡脖子技术八年挪动，靠的是一炉钢、一只轴承地往下理。账要算完，不能用一句不怕卡把过程抹平。</p>
<p>一只烧麦两秒包好，皮薄到零点六毫米，是每天四十斤面粉练出来的手劲。手艺教出去，才算真的留住。</p>
<p>技术把每件事都变快之后，人手里剩下的日常反而成了要紧的东西。省下来的时间也要有地方放。</p>
<p>作文时可以把这几层拧成一句：批评要换成做法。结尾停在手上，不升到空泛的时代口号。</p>
</article>
<footer>版权所有 网站地图</footer>
</body></html>`;

test("reads a full article and drops the navigation", () => {
  const result = extractArticleFromDocument(doc(full));
  assert.equal(result.ok, true);
  assert.equal(result.title, "手里那一下");
  assert.equal(result.author, "林深");
  assert.equal(result.date, "2026-12-02");
  assert.match(result.text, /批评要换成做法/);
  assert.doesNotMatch(result.text, /网站地图/);
});

test("strips scripts, styles, media tags, and embedded data-url images", () => {
  const html = [
    "<p>正文在此，句子要完整。</p>",
    "<script>SECRET_SCRIPT</script>",
    "<style>SECRET_STYLE</style>",
    '<img src="data:image/png;base64,SECRETBASE64">',
    '<video src="https://cdn.example/v.mp4"><source src="https://cdn.example/a.mp4"></video>',
    "<svg><image href=\"https://cdn.example/i.png\"></image></svg>",
  ].join("");
  const stripped = stripNonArticleHtml(html);
  assert.equal(stripped.html.includes("SECRET_SCRIPT"), false);
  assert.equal(stripped.html.includes("SECRET_STYLE"), false);
  assert.equal(stripped.html.includes("SECRETBASE64"), false);
  assert.equal(stripped.html.includes("cdn.example"), false);
  assert.equal(stripped.html.includes("data:image"), false);
  assert.match(stripped.html, /正文在此/);
  assert.ok(stripped.scriptLength > "SECRET_SCRIPT".length);
});

test("rejects a snippet, a login wall, and a script shell", () => {
  const blurb = "这里只有摘要，正文没有放在页面上。".repeat(8);
  const snippet = extractArticleFromDocument(doc(`<html><head>
<meta name="description" content="${blurb}">
</head><body><p>${blurb}</p></body></html>`));
  assert.equal(snippet.ok, false);
  assert.match(snippet.error, /摘要/);
  assert.match(snippet.error, /粘贴/);

  const login = extractArticleFromDocument(doc(`<html><body><article>
<p>${"文章开头写了场景和判断，后面的论证没有出现。".repeat(4)}</p>
<p>请登录后继续阅读全文。</p>
</article></body></html>`));
  assert.equal(login.ok, false);
  assert.match(login.error, /登录|付费/);

  const shell = extractArticleFromDocument(doc(`<html><body><div id="app">加载中</div><script>${"var x=1;".repeat(4000)}</script></body></html>`));
  assert.equal(shell.ok, false);
  assert.match(shell.error, /脚本|全文/);
});
