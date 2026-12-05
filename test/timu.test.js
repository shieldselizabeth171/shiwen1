import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { parseHTML } from "linkedom";
import {
  DISTRICT_IDS,
  applyTimuFilter,
  buildQuestionIndex,
  duikouMatches,
  extractDuikouText,
  mountTimuFinder,
  normalizeTitle,
  notesForQuestion,
  parseDuikou,
  questionHeading,
  textMatches,
  writingNotes,
} from "../js/timu.js";
import { QUANGUO_EMPTY, QUANGUO_QUESTIONS, quanguoHeading, quanguoMatchedCount } from "../js/quanguo.js";

const root = new URL("../", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function essayItems() {
  const index = read("index.html");
  return [...index.matchAll(/href="(essays\/[a-z0-9-]+\.html)">([^<]*)<\/a>/g)].map((match) => ({
    href: match[1],
    title: match[2],
    duikouText: extractDuikouText(read(match[1])),
  }));
}

function heduPages() {
  return readdirSync(new URL("hedu/", root))
    .filter((name) => name.endsWith(".html"))
    .sort()
    .map((name) => {
      const html = read(`hedu/${name}`);
      return { href: `hedu/${name}`, html, notes: writingNotes(html) };
    });
}

function notesOn(question, pages) {
  return pages.flatMap((page) => notesForQuestion(question, page.notes).map((note) => ({
    href: page.href,
    note: note.note,
  })));
}

const NOTES = {
  说降噪: "写《说“降噪”》，用黄彬彬的两句追问去滤杂音，但不必拒绝所有对更好生活的向往",
  做规划与下功夫: "写《做规划与下功夫》，戴荣里最贴——规划不能订一份「一次性改变」的合同，功夫要下在量变里——杨鑫宇则提醒，规划只负责一段前路，抵达之后还要继续生活",
  用功与有功: "写《用功与有功》，邱慧慧几乎是题干的今解，「功在当代，利在千秋」可以落到塞罕坝，也要留下「全力以赴后依旧平凡」这一层",
  续航: "写《续航》，杨鑫宇问的就是动力如何接续，而不是如何一次通关",
};

test("each published essay names exactly one existing question", () => {
  const files = readdirSync(new URL("essays/", root)).filter((name) => name.endsWith(".html"));
  assert.equal(files.length, 26);
  const items = essayItems();
  assert.equal(items.length, 26);
  for (const item of items) {
    assert.equal(item.duikouText.length > 0, true, item.href);
    assert.equal(duikouMatches(item.duikouText).length, 1, item.href);
    assert.ok(parseDuikou(item.duikouText), item.href);
  }
  const questions = buildQuestionIndex(items);
  const linked = questions.flatMap((question) => question.essays.map((essay) => essay.href.slice("essays/".length)));
  assert.equal(linked.length, 26);
  assert.deepEqual(new Set(linked), new Set(files));
  const lowered = questions.find((question) => normalizeTitle(question.title) === "说降噪");
  assert.equal(lowered.essays.length, 4);
  assert.equal(questions.some((question) => question.title.includes("读书分年日程")), false);
  const schedule = extractDuikouText(read("essays/zhuiqiu-guocheng.html"));
  assert.match(schedule, /读书分年日程/);
  assert.equal(duikouMatches(schedule).length, 1);
});

test("a second named question in the same field stays visible to the check", () => {
  const text = "对口 2024 年北京高考《历久弥新》。也可对口海淀 2026 年 11 月期中《说「降噪」》。";
  assert.equal(duikouMatches(text).length, 2);
  assert.equal(parseDuikou("这段没有对口题。"), null);
});

test("the question page is the inverted catalog and nothing else", () => {
  const questions = buildQuestionIndex(essayItems());
  const pages = heduPages();
  const { document } = parseHTML(read("timu.html"));
  const cards = [...document.querySelectorAll(".timu-group .issue")].filter((card) => card.dataset.district !== "quanguo");
  assert.equal(questions.length, 11);
  assert.equal(cards.length, 11);
  assert.deepEqual(
    [...document.querySelectorAll(".timu-group > h2")].map((heading) => heading.textContent),
    ["北京卷", "西城", "海淀", "朝阳", "全国卷"],
  );
  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index];
    const card = cards[index];
    assert.equal(card.querySelector("h3").textContent, questionHeading(question));
    assert.equal(card.dataset.district, DISTRICT_IDS[question.district]);
    assert.equal(card.dataset.year, question.year);
    const essays = [...card.querySelectorAll("ol a")].map((link) => ({
      href: link.getAttribute("href"),
      title: link.textContent,
    }));
    assert.deepEqual(essays, question.essays);
    const expected = notesOn(question, pages);
    const links = [...card.querySelectorAll('a[href^="hedu/"]')].map((link) => link.getAttribute("href"));
    assert.deepEqual(links, expected.map((item) => item.href));
    const together = card.querySelector(".together");
    if (!expected.length) {
      assert.equal(together, null);
    } else {
      const shown = expected.map((item) => (item.note.endsWith("。") ? item.note : `${item.note}。`)).join("");
      assert.equal(together.textContent, `怎么合着写。${shown}`);
      for (const item of expected) assert.equal(together.textContent.includes(item.note), true);
    }
  }
  const page = read("timu.html");
  assert.equal(page.includes("hedu/20261024.html"), false);
  assert.equal(page.includes("读书分年日程"), false);
  assert.equal(page.includes("既不是人去单向适应机器"), false);
  assert.equal(page.includes("p.html?id"), false);
  assert.match(page, /北京地区 11 道题，来自 26 则赏析。/);
});

test("only a 同题共读 page that names the question contributes a note", () => {
  const early = read("hedu/20261024.html");
  assert.match(early, /降噪/);
  assert.deepEqual(writingNotes(early), []);
  const named = writingNotes(read("hedu/20261204.html"));
  assert.deepEqual(named.map((note) => note.note), Object.values(NOTES));
  for (const note of Object.values(NOTES)) {
    assert.equal(read("hedu/20261204.html").includes(note), true);
  }
  const questions = buildQuestionIndex(essayItems());
  const withNotes = questions.filter((question) => NOTES[normalizeTitle(question.title)]);
  assert.deepEqual(
    withNotes.map((question) => normalizeTitle(question.title)).sort(),
    Object.keys(NOTES).sort(),
  );
});

test("search and district or year filters use the words already on the page", () => {
  const { document } = parseHTML(read("timu.html"));
  const root = document.querySelector("#timu-app");
  const visible = () => [...root.querySelectorAll(".timu-group .issue")].filter((card) => !card.hasAttribute("hidden"));

  assert.equal(textMatches("海淀 2026 年 11 月期中《说「降噪」》", "说“降噪”"), true);
  assert.equal(textMatches("海淀", "东城"), false);
  assert.equal(textMatches("任意", "   "), true);

  let result = applyTimuFilter(root, { query: "降噪" });
  assert.equal(result.shown, 1);
  assert.equal(result.total, 26);
  assert.equal(visible()[0].querySelectorAll("ol a").length, 4);
  assert.equal(root.querySelector('.timu-group[data-district="beijing"]').hasAttribute("hidden"), true);
  assert.equal(root.querySelector('.timu-group[data-district="haidian"]').hasAttribute("hidden"), false);

  assert.equal(applyTimuFilter(root, { query: "说“降噪”" }).shown, 1);
  assert.equal(applyTimuFilter(root, { query: "北京卷" }).shown, 5);
  assert.equal(applyTimuFilter(root, { query: "罗博深" }).shown, 1);
  assert.equal(applyTimuFilter(root, { query: "11 月" }).shown, 4);
  assert.equal(applyTimuFilter(root, { query: "东城" }).shown, 0);
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), false);

  result = applyTimuFilter(root, { district: "dongcheng" });
  assert.equal(result.shown, 0);
  result = applyTimuFilter(root, { district: "haidian", year: "2025" });
  assert.equal(result.shown, 1);
  assert.match(visible()[0].textContent, /论辩/);
  result = applyTimuFilter(root, { district: "xicheng", query: "用功" });
  assert.equal(result.shown, 1);
  result = applyTimuFilter(root, { year: "2022" });
  assert.equal(result.shown, 5);
  assert.equal(visible().some((card) => /学习今说/.test(card.textContent)), true);
  assert.equal(visible().filter((card) => card.dataset.district === "quanguo").length, 4);

  result = applyTimuFilter(root, {});
  assert.equal(result.shown, 26);
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), true);
  assert.equal([...root.querySelectorAll(".timu-group")].every((group) => !group.hasAttribute("hidden")), true);

  const years = [...document.querySelectorAll("button[data-year]")].map((button) => button.dataset.year);
  assert.deepEqual(years, ["all", "2026", "2025", "2024", "2023", "2022"]);
  const districts = [...document.querySelectorAll("button[data-district]")].map((button) => button.textContent);
  assert.deepEqual(districts, ["全部", "北京卷", "东城", "西城", "海淀", "朝阳", "全国卷"]);
  assert.equal(document.querySelector("button[data-year='2019']"), null);
});

test("the finder reads the search box and the filter buttons in the browser", () => {
  const { window, document } = parseHTML(read("timu.html"));
  const finder = mountTimuFinder(document);
  const input = document.querySelector("#timu-q");
  const status = document.querySelector("#timu-status");
  input.value = "历久";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.match(status.textContent, /显示出 1 道题/);
  assert.match(document.querySelector(".issue:not([hidden])").textContent, /历久弥新/);

  input.value = "适配";
  document.querySelector(".timu-find").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.match(status.textContent, /显示出 1 道题/);

  const dongcheng = [...document.querySelectorAll("button[data-district]")].find((button) => button.textContent === "东城");
  dongcheng.click();
  assert.equal(dongcheng.getAttribute("aria-pressed"), "true");
  assert.equal(document.querySelector('button[data-district="all"]').getAttribute("aria-pressed"), "false");
  assert.match(status.textContent, /显示出 0 道题/);

  document.querySelector('button[data-district="all"]').click();
  document.querySelector('button[data-year="2026"]').click();
  input.value = "";
  finder.paint();
  assert.match(status.textContent, /显示出 6 道题/);
  document.querySelector('button[data-year="all"]').click();
  assert.equal(status.textContent, "北京地区 11 道题，来自 26 则赏析。全国卷另有 15 道，目前 1 道对上了材料，其余暂时还没有对口的则。");
  assert.equal(/\bfetch\b|XMLHttpRequest/.test(read("js/timu.js")), false);
});

test("national questions are a checked catalog and stay separate from the Beijing index", () => {
  assert.equal(QUANGUO_QUESTIONS.length, 15);
  assert.equal(quanguoMatchedCount(), 1);
  assert.deepEqual(
    QUANGUO_QUESTIONS.map((question) => question.year),
    ["2026", "2026", "2025", "2025", "2024", "2024", "2024", "2023", "2023", "2023", "2023", "2022", "2022", "2022", "2022"],
  );
  const titles = QUANGUO_QUESTIONS.map((question) => question.title);
  assert.equal(new Set(titles).size, titles.length);
  for (const question of QUANGUO_QUESTIONS) {
    assert.match(question.paper, /全国|新课标|新高考/);
    assert.equal(/天津|上海|浙江|北京/.test(question.paper), false);
    assert.match(question.sourceHref, /^https?:\/\/(www\.)?(chinanews\.com\.cn|news\.cn|edu\.people\.com\.cn|jyb\.cn)\//);
  }
  assert.equal(QUANGUO_QUESTIONS.some((question) => question.year === "2021" || question.year === "2020"), false);

  const { document } = parseHTML(read("timu.html"));
  const root = document.querySelector("#timu-app");
  const cards = [...document.querySelectorAll('.timu-group[data-district="quanguo"] .issue')];
  assert.equal(cards.length, 15);
  for (let index = 0; index < QUANGUO_QUESTIONS.length; index += 1) {
    const question = QUANGUO_QUESTIONS[index];
    const card = cards[index];
    assert.equal(card.querySelector("h3").textContent, quanguoHeading(question));
    assert.equal(card.dataset.year, question.year);
    assert.equal(card.dataset.district, "quanguo");
    const note = card.querySelector(".timu-note");
    assert.equal(note ? note.textContent : "", question.note);
    const essays = [...card.querySelectorAll("ol a")].map((link) => ({
      href: link.getAttribute("href"),
      title: link.textContent,
    }));
    assert.deepEqual(essays, question.essays);
    const desc = card.querySelector(".issue-desc").textContent;
    if (question.essays.length) {
      assert.equal(desc, `对上 ${question.essays.length} 则。`);
      assert.equal(desc.includes(QUANGUO_EMPTY), false);
    } else {
      assert.equal(desc, QUANGUO_EMPTY);
      assert.equal(card.querySelector("ol"), null);
    }
    const source = card.querySelector(".timu-source a");
    assert.equal(source.getAttribute("href"), question.sourceHref);
    assert.equal(source.textContent, `来源（${question.sourceName}）`);
    assert.equal(card.querySelector('a[href^="hedu/"]'), null);
  }

  const matched = QUANGUO_QUESTIONS.find((question) => question.essays.length);
  assert.equal(quanguoHeading(matched), "2023 年全国甲卷《人·技术·时间》");
  assert.deepEqual(matched.essays.map((essay) => essay.href), ["essays/fangbian-pibei.html"]);
  const duikou = extractDuikouText(read("essays/fangbian-pibei.html"));
  assert.match(duikou, /对口海淀 2026 年 1 月期末《今说「事宽则圆」》/);
  assert.equal(/全国|新课标|新高考/.test(duikou), false);

  for (const item of essayItems()) {
    assert.equal(/新课标|新高考|全国[甲乙一二ⅠⅡI卷]/.test(item.duikouText), false, item.href);
  }
  for (const page of heduPages()) {
    assert.equal(/新课标|新高考|全国[甲乙一二ⅠⅡI卷]|青年新语|民族魂/.test(page.html), false, page.href);
  }

  const visible = () => [...root.querySelectorAll(".timu-group .issue")].filter((card) => !card.hasAttribute("hidden"));
  let result = applyTimuFilter(root, { district: "quanguo" });
  assert.equal(result.shown, 15);
  assert.equal(visible().every((card) => card.dataset.district === "quanguo"), true);
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), true);

  result = applyTimuFilter(root, { district: "quanguo", year: "2024" });
  assert.equal(result.shown, 3);
  assert.deepEqual(visible().map((card) => card.querySelector("h3").textContent), [
    "2024 年全国甲卷《真正的相遇》",
    "2024 年新课标Ⅰ卷《答案与问题》",
    "2024 年新课标Ⅱ卷《抵达未知之境》",
  ]);

  result = applyTimuFilter(root, { query: "青年新语" });
  assert.equal(result.shown, 1);
  result = applyTimuFilter(root, { query: "全国I卷" });
  assert.equal(result.shown >= 1, true);
  result = applyTimuFilter(root, { query: "时间的仆人" });
  assert.equal(result.shown, 1);
  assert.equal(visible()[0].querySelector("ol a").getAttribute("href"), "essays/fangbian-pibei.html");
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), true);

  result = applyTimuFilter(root, { query: "民族魂" });
  assert.equal(result.shown, 1);
  assert.equal(visible()[0].querySelector(".issue-desc").textContent, QUANGUO_EMPTY);
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), true);
  assert.equal(root.querySelector("#timu-empty").textContent, "没有符合的题。");

  result = applyTimuFilter(root, { district: "dongcheng" });
  assert.equal(result.shown, 0);
  assert.equal(root.querySelector("#timu-empty").hasAttribute("hidden"), false);

  result = applyTimuFilter(root, { year: "2026" });
  assert.equal(result.shown, 6);
  assert.equal(visible().filter((card) => card.dataset.district !== "quanguo").length, 4);

  const beijing = applyTimuFilter(root, { district: "beijing" });
  assert.equal(beijing.shown, 5);
  assert.equal(visible().some((card) => card.dataset.district === "quanguo"), false);
});

test("every page nav offers 按题找 beside 目录 and 关于", () => {
  const pages = ["index.html", "about.html", "p.html", "timu.html"];
  for (const name of readdirSync(new URL("essays/", root))) {
    if (name.endsWith(".html")) pages.push(`essays/${name}`);
  }
  for (const name of readdirSync(new URL("hedu/", root))) {
    if (name.endsWith(".html")) pages.push(`hedu/${name}`);
  }
  assert.equal(pages.length, 38);
  for (const name of pages) {
    const nav = read(name).match(/<nav[\s\S]*?<\/nav>/)[0];
    const catalog = nav.indexOf(">目录<");
    const finder = nav.indexOf(">按题找<");
    const about = nav.indexOf(">关于<");
    assert.ok(catalog !== -1 && catalog < finder && finder < about, name);
    if (name.startsWith("essays/") || name.startsWith("hedu/")) {
      assert.match(nav, /href="\.\.\/timu\.html"/);
      assert.equal(nav.includes("自留文库"), false, name);
      assert.equal(nav.includes("p.html"), false, name);
    } else {
      assert.match(nav, /href="timu\.html"/);
    }
  }
  const index = read("index.html");
  const catalogAt = index.indexOf("<h2>目录</h2>");
  const issueAt = index.indexOf('<section class="issue"');
  const near = index.slice(catalogAt, issueAt);
  assert.match(near, /拿到题目时，可以先到<a href="timu\.html">按题找材料<\/a>，看已经对上哪些则。/);
  assert.match(index, /<span class="date">2026-12-02<\/span> 据原文重读修订/);
  assert.match(read("README.md"), /32\. 2026-12-05（北京时间），增加「按题找材料」/);
  assert.match(read("README.md"), /33\. 2026-12-05（北京时间），「按题找材料」增加 2022–2026 年/);
  assert.equal(read("timu.html").includes("aria-current=\"page\">按题找"), true);
});
