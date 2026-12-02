import assert from "node:assert/strict";
import test from "node:test";
import { textToDraft } from "../js/fields.js";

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
