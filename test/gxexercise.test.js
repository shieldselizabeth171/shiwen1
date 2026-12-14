import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parseHTML } from "linkedom";
import { GXEXERCISE_ESSAYS, GXEXERCISE_SOURCE } from "../js/gxexercise-data.js";
import { filterGxEssays, mountGxBank, normalizeGxSearch } from "../js/gxexercise.js";
import {
  buildEssayRecord,
  compareGxEssays,
  extractPromptTitles,
  isBeijingEssayGroup,
  sanitizePromptText,
} from "../scripts/sync-gxexercise.mjs";

const rootUrl = new URL("../", import.meta.url);
const rootPath = rootUrl.pathname;

function read(rel) {
  return readFileSync(new URL(rel, rootUrl), "utf8");
}

function collectFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, exts));
    else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out.sort();
}

test("gxexercise data contains sanitized Beijing Chinese essay prompts with proper attribution", () => {
  assert.equal(GXEXERCISE_SOURCE.name, "广学题库");
  assert.equal(GXEXERCISE_SOURCE.orgName, "广学社");
  assert.equal(GXEXERCISE_SOURCE.siteUrl, "https://gxwtf.cn");
  assert.equal(GXEXERCISE_SOURCE.bankUrl, "https://ti.gxwtf.cn/");
  assert.match(GXEXERCISE_SOURCE.syncedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(GXEXERCISE_ESSAYS.length >= 100);

  const ids = new Set();
  const nonBeijingRe = /(?:全国(?:卷|[一二甲乙ⅠⅡI])|新课标|新高考|上海|天津|浙江|江苏|广东|山东)/;
  for (const essay of GXEXERCISE_ESSAYS) {
    assert.ok(essay.id);
    assert.equal(ids.has(essay.id), false, `duplicate id ${essay.id}`);
    ids.add(essay.id);
    assert.match(essay.year, /^\d{4}$/, essay.id);
    assert.ok(essay.district && essay.districtId, essay.id);
    assert.ok(essay.examType, essay.id);
    assert.ok(essay.promptText.trim().length > 20, essay.id);
    assert.match(essay.url, /^https:\/\/ti\.gxwtf\.cn\/question\/[a-z0-9]+$/i, essay.id);
    const label = `${essay.title} ${essay.source}`;
    assert.equal(nonBeijingRe.test(label) && !label.includes("北京"), false, label);
  }
});

test("no API keys, answer fields, or unsafe HTML leak into data, frontend, or repo", () => {
  const dataRaw = read("js/gxexercise-data.js");
  assert.equal(dataRaw.includes('"answer"'), false);
  assert.equal(dataRaw.includes('"analysis"'), false);
  assert.equal(/<script|onerror=|onload=|javascript:/i.test(dataRaw), false);
  assert.equal(dataRaw.includes("/exam-images/"), false);

  const clientRaw = read("js/gxexercise.js");
  assert.equal(/\bfetch\b|XMLHttpRequest/.test(clientRaw), false);
  assert.equal(/Authorization|Bearer|innerHTML/i.test(clientRaw), false);

  const repoFiles = collectFiles(rootPath, [".html", ".js", ".mjs", ".css", ".md", ".json", ".sql", ".toml"]);
  const leakedKeyRe = /GXEXERCISE_API_KEY\s*[:=]\s*["']?[0-9a-f]{32,}/i;
  const leakedBearerRe = /Bearer\s+[0-9a-f]{32,}/i;
  for (const file of repoFiles) {
    const content = readFileSync(file, "utf8");
    assert.equal(leakedKeyRe.test(content), false, `leaked GXEXERCISE_API_KEY in ${file}`);
    assert.equal(leakedBearerRe.test(content), false, `leaked Bearer key in ${file}`);
  }
});

test("sync helpers filter Beijing Chinese essays, strip unsafe markup, and extract titles", () => {
  const meta = { districts: ["海淀", "西城", "东城", "朝阳"], districtZhenti: "真题" };
  assert.equal(
    isBeijingEssayGroup({ subject: "语文", category: "作文", title: "2026北京海淀高三一模语文·作文", source: "2026北京海淀高三一模语文" }, meta),
    true,
  );
  assert.equal(
    isBeijingEssayGroup({ subject: "语文", category: "作文", title: "2026北京高考真题语文·作文", source: "2026北京高考真题语文" }, meta),
    true,
  );
  assert.equal(
    isBeijingEssayGroup({ subject: "数学", category: "作文", title: "2026北京海淀高三一模数学", source: "2026北京海淀" }, meta),
    false,
  );
  assert.equal(
    isBeijingEssayGroup({ subject: "语文", category: "阅读", title: "2026北京海淀高三一模语文·阅读", source: "2026北京海淀" }, meta),
    false,
  );
  assert.equal(
    isBeijingEssayGroup({ subject: "语文", category: "作文", title: "2026上海高三一模语文·作文", source: "2026上海高三一模语文" }, meta),
    false,
  );
  assert.equal(
    isBeijingEssayGroup({ subject: "语文", category: "作文", title: "2025全国一卷语文·作文", source: "2025全国一卷语文" }, meta),
    false,
  );

  const dirty = [
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(2)">',
    "请以\"**为了一个承诺** **\"为题目，写一篇记叙文。",
    "![](/exam-images/真题/语文/test/image1.png)",
    "<AnswerBox />",
  ].join("\n\n\n");
  const clean = sanitizePromptText(dirty);
  assert.equal(clean.includes("<script"), false);
  assert.equal(clean.includes("onerror"), false);
  assert.equal(clean.includes("/exam-images/"), false);
  assert.equal(clean.includes("**"), false);
  assert.match(clean, /为了一个承诺/);

  assert.deepEqual(extractPromptTitles('请以"说\'降噪\'"为题目，写一篇议论文。'), ["说'降噪'"]);
  assert.deepEqual(
    extractPromptTitles('请以“博与约”为题目，写一篇议论文。\n请以“守拙”为题目，写一篇记叙文。'),
    ["博与约", "守拙"],
  );
  assert.deepEqual(extractPromptTitles("联系现实生活，自选角度，自拟题目，写一篇议论文。"), []);

  const record = buildEssayRecord(
    {
      id: "abc123",
      title: "2026北京朝阳高三（上）期末语文·作文",
      source: "2026北京朝阳高三（上）期末语文",
      year: 2026,
      grade: "高三",
      tags: ["上期末"],
      content: "",
      questions: [{ content: '请以"常量与变量"为题目。', answer: "绝密答案", analysis: "绝密解析" }],
    },
    meta,
  );
  assert.equal("answer" in record, false);
  assert.equal("analysis" in record, false);
  assert.equal(record.district, "朝阳");
  assert.equal(record.districtId, "chaoyang");
  assert.equal(record.examType, "上期末");
  assert.deepEqual(record.promptTitles, ["常量与变量"]);
  assert.equal(record.url, "https://ti.gxwtf.cn/question/abc123");

  const sorted = [
    { year: "2025", examType: "一模", district: "海淀", id: "1" },
    { year: "2026", examType: "二模", district: "西城", id: "2" },
    { year: "2026", examType: "高考真题", district: "北京卷", id: "3" },
  ].sort(compareGxEssays);
  assert.deepEqual(sorted.map((x) => x.id), ["3", "2", "1"]);
});

test("timu.html mounts Guangxue Beijing essay bank and supports search and filters", () => {
  const html = read("timu.html");
  assert.match(html, /数据来源于<a href="https:\/\/ti\.gxwtf\.cn\/"[^>]*>广学题库<\/a>/);
  assert.match(html, /本题库数据来源于广学题库/);

  const { window, document } = parseHTML(html);
  globalThis.SHIWEN_NO_BOOT = true;
  try {
    const bank = mountGxBank(document);
    assert.ok(bank);
    const list = document.querySelector("#gx-list");
    const status = document.querySelector("#gx-status");
    const empty = document.querySelector("#gx-empty");
    const cards = [...list.querySelectorAll(".gx-card")];
    assert.equal(cards.length, GXEXERCISE_ESSAYS.length);
    assert.match(status.textContent, new RegExp(`共收录 ${GXEXERCISE_ESSAYS.length} 道北京语文作文题（数据来源于广学题库`));
    assert.equal(empty.hasAttribute("hidden"), true);

    const first = cards[0];
    assert.ok(first.querySelector("details.gx-detail summary"));
    assert.equal(first.querySelector("details.gx-detail summary").textContent, "查看完整题干");
    assert.match(first.querySelector(".timu-source").textContent, /广学题库/);
    assert.match(first.querySelector(".timu-source a").getAttribute("href"), /^https:\/\/ti\.gxwtf\.cn\/question\//);
    assert.equal(cards.some((card) => card.textContent.includes("本站已有对口赏析")), true);

    assert.equal(normalizeGxSearch("说'降噪'"), normalizeGxSearch("说「降噪」"));

    const zhentiBtn = document.querySelector('button[data-gx-exam="高考真题"]');
    zhentiBtn.click();
    assert.equal(zhentiBtn.getAttribute("aria-pressed"), "true");
    assert.equal(list.querySelectorAll(".gx-card").length, 16);
    assert.match(status.textContent, /当前显示 16 \/ \d+ 道北京语文作文题/);

    const earlierBtn = document.querySelector('button[data-gx-year="earlier"]');
    earlierBtn.click();
    assert.equal(list.querySelectorAll(".gx-card").length, 10);

    document.querySelector('button[data-gx-exam="all"]').click();
    document.querySelector('button[data-gx-year="all"]').click();
    const haidianBtn = document.querySelector('button[data-gx-district="haidian"]');
    haidianBtn.click();
    const input = document.querySelector("#gx-q");
    input.value = "降噪";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(list.querySelectorAll(".gx-card").length, 1);
    assert.match(list.querySelector(".gx-card h3").textContent, /降噪/);

    input.value = "不可能存在的关键词xyz123";
    document.querySelector(".gx-find").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(list.querySelectorAll(".gx-card").length, 0);
    assert.equal(empty.hasAttribute("hidden"), false);

    assert.equal(filterGxEssays(GXEXERCISE_ESSAYS, { district: "beijing", year: "2026" }).length, 1);
  } finally {
    delete globalThis.SHIWEN_NO_BOOT;
  }
});

test("every HTML page and generator template includes 广学社 (gxwtf.cn) in footer", () => {
  const htmlFiles = collectFiles(rootPath, [".html"]);
  assert.equal(htmlFiles.length >= 65, true);
  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    const foot = html.match(/<footer class="site-foot">[\s\S]*?<\/footer>/);
    assert.ok(foot, `missing footer in ${file}`);
    assert.match(foot[0], /href="https:\/\/gxwtf\.cn"/, file);
    assert.match(foot[0], />广学社</, file);
  }

  for (const tpl of ["js/owner-catalog.js", "scripts/build-sixiang.mjs"]) {
    const content = read(tpl);
    const foot = content.match(/<footer class="site-foot">[\s\S]*?<\/footer>/);
    assert.ok(foot, `missing footer template in ${tpl}`);
    assert.match(foot[0], /https:\/\/gxwtf\.cn/, tpl);
    assert.match(foot[0], /广学社/, tpl);
  }
});
