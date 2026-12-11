import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

const essays = [
  "gongzuo-tai-duo.html",
  "guolairen.html",
  "shaobing-shiren.html",
  "chaping-shenpan.html",
  "sanbutang.html",
  "kexue-wuguojie.html",
  "dazi.html",
  "yijian-shuchu.html",
  "jichu-yuanzheng.html",
  "kewen.html",
  "dianying-jibulai.html",
  "renji-xietong.html",
  "haohao-huo.html",
  "zhexue.html",
  "ai-citui.html",
  "shuodaodi.html",
  "yuyan-yuzhicai.html",
  "binglihua.html",
  "juexue.html",
  "kazibozi.html",
  "zhongcan-shenyi.html",
  "fangbian-pibei.html",
  "nada-jieguo-miman.html",
  "zhuiqiu-guocheng.html",
  "mubiao-qianlu.html",
  "manping-dajieguo.html",
  "qi-yu-dao.html",
];

test("the public catalog lists the published essays", () => {
  const index = read("index.html");
  const found = [...index.matchAll(/essays\/([a-z0-9-]+\.html)/g)].map((match) => match[1]);
  assert.deepEqual(found, essays);
  assert.match(index, /目前收录 27 则/);
  assert.equal(/p\.html\?id=[0-9a-f]/i.test(index), false);
  assert.equal(index.includes("editToken"), false);
  for (const name of ["about.html", "essays/kewen.html", "hedu/20261202.html"]) {
    const html = read(name);
    assert.equal(html.includes("私人测试"), false);
    assert.equal(html.includes("SHIWEN_API"), false);
  }
});

test("the homepage introduces the personal library before the catalog", () => {
  const index = read("index.html");
  const introAt = index.indexOf('id="library-intro"');
  const catalogAt = index.indexOf("<h2>目录</h2>");
  assert.ok(introAt > 0 && catalogAt > introAt);
  const intro = index.slice(introAt, catalogAt);
  assert.match(intro, /<a href="p\.html">打开自留文库<\/a>/);
  assert.match(read("css/style.css"), /\.library-intro a \{[^}]*white-space:\s*nowrap/);
  assert.equal(intro.includes("p.html?id"), false);
  assert.equal(intro.includes("Markdown"), false);
  assert.match(intro, /编辑密码/);
  assert.match(intro, /文字文件、PDF 或 Word/);
  assert.match(intro, /截图、照片/);
  assert.match(intro, /启明、辅星或北辰/);
  assert.match(intro, /PDF 或 Word/);
  assert.equal(intro.includes("VPN"), false);
  const foot = index.slice(index.indexOf("<footer"));
  assert.match(foot, /p\.html\?id=/);
  assert.match(foot, /Markdown（\.md）/);
  assert.match(foot, /\.txt/);
  const about = read("about.html");
  const aboutMain = about.slice(about.indexOf("<main"), about.indexOf("<footer"));
  assert.equal(aboutMain.includes("如何打开本站"), false);
  assert.equal(aboutMain.includes("GitHub Pages"), false);
  const aboutFoot = about.slice(about.indexOf("<footer"));
  assert.match(aboutFoot, /index\.html/);
  assert.match(aboutFoot, /GitHub Pages/);
  assert.match(aboutFoot, /CC BY 4\.0/);
  for (const name of ["essays/kewen.html", "hedu/20261202.html"]) {
    const nav = read(name).match(/<nav[\s\S]*?<\/nav>/)[0];
    assert.equal(nav.includes("自留文库"), false);
    assert.equal(nav.includes("p.html"), false);
  }
});

test("config.js does not contain a key", () => {
  const config = read("js/config.js");
  assert.match(config, /window\.SHIWEN_API_BASE = "https:\/\/shiwen-pages\.shiwen-pages\.workers\.dev";/);
  assert.doesNotMatch(config, /api[_-]?key|secret|BEGIN |sk-|service_role|editToken/i);
});
