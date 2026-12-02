import assert from "node:assert/strict";
import test from "node:test";
import { MAX_COMPLETION_TOKENS, parseModelResult } from "../worker/src/appreciate.js";

test("reads fenced JSON, Chinese keys, and quoted arrays", () => {
  const draft = parseModelResult({
    response: `<think>先列提纲</think>
\`\`\`json
{
  "标题": "手里那一下",
  "核心观点": "把判断落到谁来负责。",
  "叙述要点": ["先写手上的活", "再写这活逼出的判断"],
  "可背句": [{ "text": "账要算完。", "source": "原文" }],
  "写法提示": "抓住对照。",
  "这一则可以怎么用": "换成做法。",
  "对口拆题": "示例拆法：做到和说到。",
  "今日一问": "人还该把哪一段留在自己手里？"
}
\`\`\``,
  });
  assert.equal(draft.title, "手里那一下");
  assert.equal(draft.core, "把判断落到谁来负责。");
  assert.match(draft.points, /^1\. 先写手上的活\n2\. /);
  assert.match(draft.quotes, /「账要算完。」\n——原文/);
  assert.equal(draft.deep.split, "示例拆法：做到和说到。");
  assert.match(draft.deep.question, /留在自己手里/);
  assert.equal(draft.core.includes("先列提纲"), false);
});

test("accepts a JSON-mode object and ignores a copied full text", () => {
  const draft = parseModelResult({
    response: {
      core: "把判断落到谁来负责。",
      body: "这里不该整篇抄进正文栏。",
      deep: { era: "原文没有点明可接的公开文件，使用时请自己核对。" },
    },
  });
  assert.equal(draft.core, "把判断落到谁来负责。");
  assert.equal(draft.body, undefined);
  assert.match(draft.deep.era, /请自己核对/);
});

test("output cap matches the free-tier ceiling used in the notes", () => {
  assert.equal(MAX_COMPLETION_TOKENS, 4096);
  const outputNeuronsAtCap = (MAX_COMPLETION_TOKENS * 36400) / 1_000_000;
  assert.ok(outputNeuronsAtCap > 149 && outputNeuronsAtCap < 150);
});
