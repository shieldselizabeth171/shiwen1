import assert from "node:assert/strict";
import test from "node:test";
import { applyAppreciation, emptyDraft, headingArrangement, textToDraft } from "../js/fields.js";
import { validateEntry } from "../worker/src/validate.js";

test("splits a note that already uses 赏析 headings", () => {
  const draft = textToDraft(`# 长大后怎么就读懂了课文

核心观点
句子没变，被撑开的是阅历。

叙述要点
1. 翻拍课文的视频让旧句子重新开口。
2. 理解有自己的时刻表。

可背句
意有多宽，能接住的志就有多深。
——同一篇

今日一问
现在的精读还剩下什么？
`);
  assert.equal(draft.title, "长大后怎么就读懂了课文");
  assert.match(draft.core, /阅历/);
  assert.match(draft.points, /时刻表/);
  assert.match(draft.quotes, /意有多宽/);
  assert.match(draft.deep.question, /精读/);
});

test("keeps an ordinary article as title plus body", () => {
  const draft = textToDraft("手里那一下\n\n口号替不了手上的活。账要算完，手艺要守住。", {
    badge: "url",
    url: "https://example.com/a",
    title: "手里那一下",
  });
  assert.equal(draft.title, "手里那一下");
  assert.equal(draft.badge, "url");
  assert.match(draft.body, /手艺要守住/);
  assert.equal(draft.source.url, "https://example.com/a");
  assert.equal(draft.core, "");
});

test("fills appreciation fields and keeps the source for a later manual save", () => {
  const base = emptyDraft({
    title: "手里那一下",
    badge: "url",
    url: "https://example.com/a",
    media: "纸上",
    author: "林深",
    note: "由网页读取全文。",
  });
  const once = applyAppreciation(base, {
    title: "不该覆盖的标题",
    core: "把判断落到谁来负责。",
    points: "1. 先写一件事。",
    quotes: "「口号替不了手上的活。」\n——原文",
    writingTips: "抓住对照。",
    howToUse: "换成做法。",
    body: "这里不该整篇抄进正文栏。",
    deep: { question: "人还该把哪一段留在自己手里？", split: "示例拆法：做到和说到。" },
  });
  const saved = validateEntry(once);
  assert.equal(saved.title, "手里那一下");
  assert.equal(saved.badge, "url");
  assert.equal(saved.body, "");
  assert.equal(saved.source.url, "https://example.com/a");
  assert.equal(saved.source.media, "纸上");
  assert.match(saved.core, /谁来负责/);
  assert.match(saved.source.note, /由网页读取全文/);
  assert.match(saved.source.note, /核对可背句/);
  assert.equal(saved.deep.question, "人还该把哪一段留在自己手里？");
  const twice = applyAppreciation(once, { core: "把判断落到谁来负责。" });
  assert.equal(twice.source.note.split("核对可背句").length, 2);

  const uploaded = emptyDraft({ title: "shiwen-note", badge: "upload", note: "由上传的文档读取。" });
  uploaded.replaceTitle = true;
  const named = applyAppreciation(uploaded, { title: "纯文本笔记", core: "把日子过成可以回看的句子。" });
  assert.equal(named.title, "纯文本笔记");
  assert.equal(named.replaceTitle, undefined);
});

test("keeps a filled body and otherwise restores the ingested article", () => {
  const article = "手里那一下\n\n口号替不了手上的活。账要算完，手艺要守住。";
  const generated = {
    title: "不该覆盖的标题",
    core: "把判断落到谁来负责。",
    points: "1. 先写一件事。",
    body: "这里不该整篇抄进正文栏。",
  };
  const base = emptyDraft({
    title: "手里那一下",
    badge: "own",
    note: "直接撰写的文字。",
  });
  base.articleText = article;
  const filled = applyAppreciation(base, generated);
  const saved = validateEntry(filled);
  assert.equal(saved.title, "手里那一下");
  assert.equal(saved.body, article);
  assert.equal(saved.body.includes("这里不该整篇抄进正文栏"), false);
  assert.match(saved.core, /谁来负责/);
  assert.equal(filled.articleText, undefined);

  const edited = "用户已经改过的正文，应当留下。";
  const kept = applyAppreciation(
    { ...filled, body: edited, articleText: "另一篇更长的原文，不该盖住已经写好的正文。" },
    { core: "把判断落到谁来负责。", body: "" },
  );
  assert.equal(kept.body, edited);
  assert.equal(kept.core, "把判断落到谁来负责。");

  const again = applyAppreciation(kept, { core: "仍是原来的判断。", body: "模型另写的一段，比用户的正文差。" });
  assert.equal(again.body, edited);
  assert.equal(again.core, "仍是原来的判断。");
});

const DEEP_KEYS = new Set(["split", "paragraph", "era", "sentence", "themes", "question"]);

function columnText(draft, key) {
  if (key === "source") return draft.source.note;
  if (DEEP_KEYS.has(key)) return draft.deep[key];
  return draft[key];
}

test("recognizes numbered, bracketed, and marked headings", () => {
  const text = `一、核心观点
句子没变，被撑开的是阅历。

（一）叙述要点
理解有自己的时刻表。

1. 可背句
意有多宽，能接住的志就有多深。

1、写法提示
抓住对照。

第一部分 这一则可以怎么用
换成自己的做法。

【对口拆题】
做到和说到。

〔素材入段〕
把句子放进段落。

[今日一问]
现在的精读还剩下什么？

（1）时代接口
接上当下的做法。

## 可用主题
责任与手艺。

**可迁移的思辨句**
判断可以搬走。
`;
  const found = headingArrangement(text);
  assert.equal(found.auto, true);
  assert.deepEqual(found.labels, [
    "核心观点",
    "叙述要点",
    "可背句",
    "写法提示",
    "这一则可以怎么用",
    "对口拆题",
    "素材入段",
    "今日一问",
    "时代接口",
    "可用主题",
    "可迁移的思辨句",
  ]);
  const draft = textToDraft(text);
  assert.match(draft.core, /阅历/);
  assert.match(draft.points, /时刻表/);
  assert.match(draft.quotes, /意有多宽/);
  assert.match(draft.writingTips, /对照/);
  assert.match(draft.howToUse, /做法/);
  assert.match(draft.deep.split, /说到/);
  assert.match(draft.deep.paragraph, /段落/);
  assert.match(draft.deep.question, /精读/);
  assert.match(draft.deep.era, /当下/);
  assert.match(draft.deep.themes, /手艺/);
  assert.match(draft.deep.sentence, /搬走/);
});

test("puts text after a line-start colon into that column", () => {
  const text = [
    "核心观点：第一句",
    "第二句",
    "叙述要点:先写一件事，再谈它留下的判断。",
    "【可背句】：意有多宽，能接住的志就有多深。",
    "**写法提示：**抓住对照。",
  ].join("\n");
  const found = headingArrangement(text);
  assert.equal(found.auto, true);
  assert.deepEqual(found.labels, ["核心观点", "叙述要点", "可背句", "写法提示"]);
  const draft = textToDraft(text);
  assert.equal(draft.core, "第一句\n第二句");
  assert.equal(draft.points, "先写一件事，再谈它留下的判断。");
  assert.equal(draft.quotes, "意有多宽，能接住的志就有多深。");
  assert.equal(draft.writingTips, "抓住对照。");
});

test("a heading with only a trailing colon still opens that column", () => {
  const draft = textToDraft("核心观点:\n句子没变。\n\n叙述要点：\n先写一件事。");
  assert.equal(draft.core, "句子没变。");
  assert.equal(draft.points, "先写一件事。");
});

test("maps synonyms onto the nearest column and uses the canonical name", () => {
  const aliases = [
    ["主要观点", "core"],
    ["中心论点", "core"],
    ["核心论点", "core"],
    ["文章观点", "core"],
    ["主旨", "core"],
    ["中心思想", "core"],
    ["内容要点", "points"],
    ["行文脉络", "points"],
    ["文章结构", "points"],
    ["论证思路", "points"],
    ["要点梳理", "points"],
    ["好句", "quotes"],
    ["佳句", "quotes"],
    ["金句", "quotes"],
    ["名句摘抄", "quotes"],
    ["可背句子", "quotes"],
    ["精彩语句", "quotes"],
    ["写作手法", "writingTips"],
    ["写作技巧", "writingTips"],
    ["写法分析", "writingTips"],
    ["表达技巧", "writingTips"],
    ["写作借鉴", "writingTips"],
    ["素材运用", "howToUse"],
    ["适用话题", "howToUse"],
    ["作文运用", "howToUse"],
    ["全文", "body"],
    ["原文", "body"],
    ["正文", "body"],
    ["出处", "source"],
    ["来源", "source"],
  ];
  for (const [alias, key] of aliases) {
    const companion = key === "quotes" ? "核心观点：把判断落到谁来负责。" : "可背句：意有多宽，能接住的志就有多深。";
    const text = `${alias}：样例栏目内容。\n${companion}`;
    const draft = textToDraft(text);
    assert.match(columnText(draft, key), /样例栏目内容/, alias);
  }
  const found = headingArrangement("主要观点：把判断落到谁来负责。\n金句：意有多宽。");
  assert.equal(found.auto, true);
  assert.deepEqual(found.labels, ["核心观点", "可背句"]);
  const repeated = headingArrangement("核心观点\n甲。\n主要观点\n乙。\n叙述要点\n丙。");
  assert.deepEqual(repeated.labels, ["核心观点", "叙述要点"]);
});

test("does not auto-arrange when only one appreciation heading is recognized", () => {
  const text = "课桌\n\n主要观点\n把判断落到谁来负责。\n\n后文仍是叙述。";
  const found = headingArrangement(text);
  assert.equal(found.auto, false);
  assert.deepEqual(found.labels, ["核心观点"]);
  const draft = textToDraft(text);
  assert.equal(draft.core, "");
  assert.match(draft.body, /谁来负责/);
  assert.match(draft.body, /后文仍是叙述/);
});

test("body and source do not count toward automatic arrangement", () => {
  const text = "核心观点\n把判断落到谁来负责。\n\n正文\n原来的段落。\n\n出处\n某报";
  const found = headingArrangement(text);
  assert.equal(found.auto, false);
  assert.deepEqual(found.labels, ["核心观点"]);
  const draft = textToDraft(text);
  assert.match(draft.core, /谁来负责/);
  assert.match(draft.body, /原来的段落/);
  assert.match(draft.source.note, /某报/);
});

test("does not treat ordinary prose or an overlong line as a heading", () => {
  const mid = "他写道核心观点：不该因此把整句切开。";
  const short = "好句子要多读，账也要算完。";
  const numbered = "1. 翻拍课文的视频让旧句子重新开口，理解有自己的时刻表。";
  const long = "核心观点写进一长句里，超过二十个字，不能当成小标题。";
  assert.ok([...long].length > 20);
  assert.ok([...mid].length <= 20);
  const text = ["手里那一下", "", mid, short, numbered, long, "【这不是栏目】"].join("\n");
  const found = headingArrangement(text);
  assert.equal(found.auto, false);
  assert.deepEqual(found.labels, []);
  const draft = textToDraft(text, { title: "手里那一下" });
  assert.equal(draft.core, "");
  assert.equal(draft.quotes, "");
  assert.match(draft.body, /不该因此把整句切开/);
  assert.match(draft.body, /好句子要多读/);
  assert.match(draft.body, /翻拍课文/);
  assert.match(draft.body, /不能当成小标题/);
  assert.match(draft.body, /这不是栏目/);
});

test("a long heading-colon line still fills its column", () => {
  const line = "核心观点：句子没变，被撑开的是阅历，理解有自己的时刻表，意有多宽才能接住。";
  assert.ok([...line].length > 20);
  const text = `${line}\n叙述要点\n先写一件事。`;
  assert.equal(headingArrangement(text).auto, true);
  const draft = textToDraft(text);
  assert.match(draft.core, /意有多宽才能接住/);
  assert.match(draft.points, /先写一件事/);
  assert.equal(draft.body, "");
});
