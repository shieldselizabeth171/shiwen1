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
];

test("the public catalog still lists only the original essays", () => {
  const index = read("index.html");
  const found = [...index.matchAll(/essays\/([a-z0-9-]+\.html)/g)].map((match) => match[1]);
  assert.deepEqual(found, essays);
  assert.match(index, /目前收录 22 则/);
  assert.equal(index.includes("p.html?id"), false);
  assert.equal(index.includes("editToken"), false);
  for (const name of ["about.html", "essays/kewen.html", "hedu/20261202.html"]) {
    const html = read(name);
    assert.equal(html.includes("私人测试"), false);
    assert.equal(html.includes("SHIWEN_API"), false);
  }
});

test("config.js does not contain a key", () => {
  const config = read("js/config.js");
  assert.match(config, /window\.SHIWEN_API_BASE = "https:\/\/shiwen-pages\.shiwen-pages\.workers\.dev";/);
  assert.doesNotMatch(config, /api[_-]?key|secret|BEGIN |sk-|service_role|editToken/i);
});
