import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";
import { applySixiangFilter, mountSixiangFinder } from "../js/sixiang.js";

const root = new URL("../", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function sixiangEntryFiles() {
  return readdirSync(new URL("sixiang/", root))
    .filter((name) => name.endsWith(".html") && name !== "cankao.html" && name !== "20261129-yonggong.html")
    .sort();
}

test("top-level pages link to 思想拓展库 between 按题找 and 关于", () => {
  for (const name of ["index.html", "timu.html", "about.html", "p.html", "sixiang.html"]) {
    const nav = read(name).match(/<nav[\s\S]*?<\/nav>/)[0];
    const finder = nav.indexOf(">按题找<");
    const sixiang = nav.indexOf(">思想拓展库<");
    const about = nav.indexOf(">关于<");
    assert.ok(finder !== -1 && finder < sixiang && sixiang < about, name);
  }
  assert.equal(read("sixiang.html").includes('aria-current="page">思想拓展库<'), true);
});

test("all 23 daily entries, 21 sample essays, composition, and reference page are present and sanitized", () => {
  const entryFiles = sixiangEntryFiles();
  assert.equal(entryFiles.length, 23);

  // 2026-11-30 只保留最终版《普罗米修斯》，不含白圭/卢作孚两版旧稿
  const nov30 = entryFiles.filter((name) => name.startsWith("20261130-"));
  assert.deepEqual(nov30, ["20261130-prometheus.html"]);

  const allPages = [
    "sixiang.html",
    "sixiang/cankao.html",
    "sixiang/20261129-yonggong.html",
    ...entryFiles.map((f) => `sixiang/${f}`),
  ];

  const forbiddenTerms = ["主人", "西城高中生", "北京西城", "学校下发", "原卷照片", "2027 届本届"];
  let sampleEssayCount = 0;

  for (const page of allPages) {
    const html = read(page);
    const prefix = page.includes("/") ? "../" : "";
    assert.match(html, new RegExp(`<script src="${prefix}js/theme-boot\\.js"><\\/script>`), page);
    assert.match(html, new RegExp(`<script type="module" src="${prefix}js/site\\.js"><\\/script>`), page);
    assert.equal(html.includes("prefers-color-scheme"), false, page);
    for (const term of forbiddenTerms) {
      assert.equal(html.includes(term), false, `${page} leaked ${term}`);
    }
    if (page.startsWith("sixiang/2026") && page !== "sixiang/20261129-yonggong.html") {
      assert.ok(html.includes("<h2>原文</h2>") || html.includes("<h2>素材</h2>"), page);
      assert.equal(html.includes("<h2>解读</h2>"), true, page);
      assert.equal(html.includes("<h2>写作上怎么用</h2>"), true, page);
      assert.equal(html.includes("<h2>今日一问</h2>"), true, page);
      assert.equal(html.includes("**"), false, page);
      if (html.includes('class="sample-essay"')) sampleEssayCount += 1;
    }
  }

  assert.equal(sampleEssayCount, 21);

  const cankao = read("sixiang/cankao.html");
  assert.match(cankao, /时代接口素材/);
  assert.match(cankao, /哲学关系词规范表达/);
  assert.match(cankao, /用词校正清单/);
  assert.equal(cankao.includes("7 篇样文"), false);

  const comp = read("sixiang/20261129-yonggong.html");
  assert.match(comp, /用功与有功/);
  assert.match(comp, /考场精简稿/);
  assert.match(comp, /class="sample-essay"/);
});

test("sixiang finder filters by search query, kind, and domain", () => {
  const { document } = parseHTML(read("sixiang.html"));
  const root = document.querySelector("#main");
  const initial = applySixiangFilter(root, {});
  assert.equal(initial.total, 23);
  assert.equal(initial.shown, 23);
  assert.equal(root.querySelector("#sixiang-empty").hasAttribute("hidden"), true);

  const searchRes = applySixiangFilter(root, { query: "普罗米修斯" });
  assert.equal(searchRes.shown, 1);

  const tuozhanRes = applySixiangFilter(root, { kind: "tuozhan" });
  assert.ok(tuozhanRes.shown > 0 && tuozhanRes.shown < 23);

  const essayRes = applySixiangFilter(root, { kind: "essay" });
  assert.equal(essayRes.shown, 21);

  const domainRes = applySixiangFilter(root, { domain: "哲学" });
  assert.equal(domainRes.shown, 3);

  const emptyRes = applySixiangFilter(root, { query: "不可能存在的关键词xyz" });
  assert.equal(emptyRes.shown, 0);
  assert.equal(root.querySelector("#sixiang-empty").hasAttribute("hidden"), false);

  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const state = mountSixiangFinder(document);
    assert.ok(state);
    const input = document.querySelector("#sixiang-search");
    input.value = "韩愈";
    input.dispatchEvent(new document.defaultView.Event("input", { bubbles: true }));
    assert.equal(state.query, "韩愈");
    assert.match(document.querySelector("#sixiang-count").textContent, /1 \/ 23/);
  } finally {
    delete globalThis.SHIWEN_NO_BOOT;
  }
});
