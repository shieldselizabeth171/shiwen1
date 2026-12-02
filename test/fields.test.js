import assert from "node:assert/strict";
import test from "node:test";
import { applyAppreciation, emptyDraft, textToDraft } from "../js/fields.js";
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
