import { EXAM_POOL, STYLE_SAMPLE } from "./brief.js";
import { PublicError } from "./validate.js";

// 免费额度内、能写简体中文、且未停用的文本模型里，选智谱 GLM-4.7-Flash。
// 2026-11-20 起 @cf/qwen/qwen3-30b-a3b-fp8 返回 410，不能再用。
// Kimi K2.6/K2.7、GLM 5.x、DeepSeek V4 等要付费账单，不选。
// 标价（Workers AI pricing，2026-12-02）：每百万输入 token 5500 Neurons，
// 每百万输出 token 36400 Neurons。Qwen3.8 27B 的输出大约贵八倍。
export const APPRECIATE_MODEL = "@cf/zai-org/glm-4.7-flash";

// 单次输出上限。顶满时输出 Neurons ≈ 4096 * 36400 / 1_000_000。
export const MAX_COMPLETION_TOKENS = 4096;
export const MIN_ARTICLE_CHARS = 80;
export const MAX_ARTICLE_CHARS = 16000;

const FIELD_LIMITS = {
  title: 120,
  core: 20000,
  points: 30000,
  quotes: 20000,
  writingTips: 20000,
  howToUse: 20000,
  split: 20000,
  paragraph: 20000,
  era: 20000,
  sentence: 20000,
  themes: 20000,
  question: 20000,
};

const METHOD = `你是高中语文时文赏析编辑。只根据用户给出的这一篇原文写赏析，用通顺的简体中文。面向高三，用来读时文、练北京卷议论文。

先把给出的文字读完，再回答三件事：它在讲什么，句子怎样立住，作文时可以怎样用。按下面的写法把每一栏写满，不要只列栏目名，也不要写成每日金句或考试套话。

总的要求：
- 落点可以连到人生、时代和认知，但不把每则写成备考鸡汤，也不用「对高中生提高排名有用」这类校园日常去套。
- 只处理中文时文。不要改写成英文帖或社交平台帖的整理。
- 不编造引语、数字、人名和作文题。原文若明显读不全，在核心观点里说明，不要把摘录当成全文。
- 可背句只摘原文里真实出现的句子，并注明出处。不要自己编一句再标成原文。

栏目顺序和写法：
1. 核心观点（core）：用一段话说清文章真正的判断。抓住一个反常识或容易被忽略的转折，写出理由，以及这个理由落在哪里。不要复述标题。
2. 叙述要点（points）：按文章推进写 4 到 6 条。每条写清文章里的具体事实、人物、原句或转折，并说明它怎样推向核心观点。不要写成空泛的段落大意。
3. 可背句（quotes）：摘 2 到 4 句原文里值得记住的话。每则之间空一行，格式为：
「原文句子」
——说话人或文章出处
不知道作者或媒体就写「——原文」。
4. 写法提示（writingTips）：说明这则适合哪类题目，写作时抓住哪个对照或推进，结论落到哪里，以及哪个例子不要写偏。
5. 这一则可以怎么用（howToUse）：指出一种比常规写法更深的用法。把常见对立换成更准确的关系，写出代价或反问，不要停留在转述新闻。
6. 写作上怎么用，分成下面六栏，每栏都要写成可以拿去用的话：
- 对口拆题（split）：从下面的题池里挑一道最对口的题。不要编造题干。西城、东城期中不要当成区统考。先拆核心概念的表层义和深层义，再说明关系是相辅、对立、递进还是动态转化。两端和关系都要写到，并动态地看。
- 素材入段（paragraph）：用「- 」写出三段。概念界定段：界定概念时落到这则素材真正界定的东西，不要套话。核心思辨段：正用谈关系，或反用当靶子破误区，各给一句示范。升华段：由个人推到社会或国家，或由大落小回扣青年自身。
- 时代接口（era）：用一句话把概念接到一类当下问题上，点明关系即可，不要写成新闻综述。优先用原文已经写明的时事。不要编造文件名称、发布日期和统计数字。没有可靠接口时，写它适合接到哪一类公共问题上，并标明这是关系判断，不是某份文件的原文。
- 可迁移的思辨句（sentence）：留一句能直接搬进考场的话。下一行写「思维招式：」，从这些里选一到两个：拆概念、理关系、由小到大、正反破误、因果追问。
- 可用主题（themes）：拆成 2 到 3 层立意。主题之间空一行。每层先写「1. **短名**：」，点到素材里的具体情节、人物或原句，下一行写「可迁移句：」。不要只写「可用于某类作文」。
- 今日一问（question）：留一个问到概念的根上、边界上或反面上的问题。不要用「你有没有过……的经历」这类浅问法，也不要附答案。`;

const OUTPUT_CONTRACT = `只输出一个 JSON 对象，不要用 Markdown 代码围栏，不要写栏目以外的话。键名必须是：
title, core, points, quotes, writingTips, howToUse, split, paragraph, era, sentence, themes, question
值都是字符串。title 用原文标题；原文没有标题就按内容拟一个，不超过 30 字。不要输出正文全文。`;

export const APPRECIATE_SYSTEM = `${METHOD}

${EXAM_POOL}

${STYLE_SAMPLE}

${OUTPUT_CONTRACT}`;

function chars(text) {
  return [...String(text || "")].length;
}

function clamp(text, max) {
  const value = String(text || "").replace(/\u0000/g, "").trim();
  const list = [...value];
  if (list.length <= max) return value;
  return list.slice(0, max).join("");
}

function stripThink(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .trim();
}

function parseJsonObject(text) {
  const cleaned = stripThink(text)
    .replace(/^\uFEFF/, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("not json");
  }
}

function extractContent(result) {
  if (result == null) return "";
  if (typeof result === "string") return result;
  const choice = Array.isArray(result.choices) ? result.choices[0] : null;
  const message = choice && (choice.message || choice.delta);
  if (message && typeof message.content === "string") return message.content;
  if (typeof result.response === "string" || (result.response && typeof result.response === "object")) {
    return result.response;
  }
  if (typeof result.result === "string") return result.result;
  if (result.result && typeof result.result === "object") {
    if (typeof result.result.response === "string" || typeof result.result.response === "object") {
      return result.result.response;
    }
    return result.result;
  }
  if (result.core || result.核心观点) return result;
  return "";
}

function unwrap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  for (const key of ["draft", "appreciation", "赏析", "result", "data"]) {
    const inner = value[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      if (inner.core || inner.核心观点 || inner.points || inner.叙述要点) return inner;
    }
  }
  return value;
}

function deepSource(obj) {
  for (const key of ["deep", "写作上怎么用", "写作上怎么用（补充角度）"]) {
    if (obj[key] && typeof obj[key] === "object" && !Array.isArray(obj[key])) return obj[key];
  }
  return obj;
}

function asText(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
}

function quoteBlock(item) {
  if (typeof item === "string") return item.trim();
  if (!item || typeof item !== "object") return "";
  const text = asText(item.text || item.quote || item.sentence);
  const from = asText(item.source || item.from || item.cite) || "原文";
  if (!text) return "";
  const wrapped = text.startsWith("「") ? text : `「${text}」`;
  return `${wrapped}\n——${from.replace(/^——/, "")}`;
}

function linesOf(value, { numbered = false, quotes = false } = {}) {
  if (Array.isArray(value)) {
    return value
      .map((item, index) => {
        const text = quotes ? quoteBlock(item) : asText(item) || quoteBlock(item);
        if (!text) return "";
        if (!numbered || /^\d+[.、)]/.test(text)) return text;
        return `${index + 1}. ${text}`;
      })
      .filter(Boolean)
      .join(numbered ? "\n" : "\n\n");
  }
  return asText(value);
}

function pick(obj, names, options) {
  for (const name of names) {
    if (obj[name] != null && obj[name] !== "") return linesOf(obj[name], options);
  }
  return "";
}

export function parseModelResult(result) {
  const content = extractContent(result);
  let parsed;
  try {
    parsed = content && typeof content === "object" ? content : parseJsonObject(content);
  } catch {
    throw new PublicError("自动赏析没有按栏目写出来。请再试一次，或改用按小标题整理。");
  }
  const obj = unwrap(parsed);
  const deep = deepSource(obj);
  const draft = {
    title: clamp(pick(obj, ["title", "标题"]), FIELD_LIMITS.title),
    core: clamp(pick(obj, ["core", "核心观点"]), FIELD_LIMITS.core),
    points: clamp(pick(obj, ["points", "叙述要点"], { numbered: true }), FIELD_LIMITS.points),
    quotes: clamp(pick(obj, ["quotes", "可背句"], { quotes: true }), FIELD_LIMITS.quotes),
    writingTips: clamp(pick(obj, ["writingTips", "写法提示"]), FIELD_LIMITS.writingTips),
    howToUse: clamp(pick(obj, ["howToUse", "这一则可以怎么用"]), FIELD_LIMITS.howToUse),
    deep: {
      split: clamp(pick(deep, ["split", "对口拆题"]), FIELD_LIMITS.split),
      paragraph: clamp(pick(deep, ["paragraph", "素材入段"]), FIELD_LIMITS.paragraph),
      era: clamp(pick(deep, ["era", "时代接口"]), FIELD_LIMITS.era),
      sentence: clamp(pick(deep, ["sentence", "可迁移的思辨句"]), FIELD_LIMITS.sentence),
      themes: clamp(pick(deep, ["themes", "可用主题"]), FIELD_LIMITS.themes),
      question: clamp(pick(deep, ["question", "今日一问"]), FIELD_LIMITS.question),
    },
  };
  if (!draft.core || chars(draft.core) < 8) {
    throw new PublicError("自动赏析没有把核心观点写出来。请再试一次，或改用按小标题整理。");
  }
  return draft;
}

function aiFailure(error) {
  const status = error && (error.status || error.statusCode);
  const code = error && (error.code || error.internalCode);
  const message = error && error.message ? String(error.message) : "";
  const blob = `${status || ""} ${code || ""} ${message}`;
  if (/3036|daily free allocation|10,000 neurons|10000 neurons|Account limited/i.test(blob)) {
    console.error("appreciate failed", "quota");
    return new PublicError(
      "今天的免费自动赏析额度已经用完，请明天再试（免费额度按 UTC 零点恢复）。你仍可以按文中小标题整理，或自己写入栏目。",
      429,
    );
  }
  if (/3040|capacity temporarily exceeded|Out of capacity/i.test(blob)) {
    console.error("appreciate failed", "capacity");
    return new PublicError("自动赏析这会儿太忙，没有写成。请过几分钟再试。你仍可以按小标题整理。", 429);
  }
  if (/3007|3008|\btimeout\b|timed out/i.test(blob)) {
    console.error("appreciate failed", "timeout");
    return new PublicError("自动赏析等得太久，这次没有写成。可以把文章缩短一些再试，或改用按小标题整理。", 408);
  }
  if (/5035|Workers Paid|requires a paid/i.test(blob)) {
    console.error("appreciate failed", "paid");
    return new PublicError("当前模型不能在免费额度里调用。请改用按小标题整理。不必为此升级付费套餐。", 403);
  }
  console.error("appreciate failed", "other");
  return new PublicError("自动赏析这次没有写成。请稍后再试，或改用按小标题整理。", 502);
}

export function assertAppreciable(text) {
  const article = String(text || "").replace(new RegExp(String.fromCharCode(0), "g"), "").trim();
  const count = chars(article);
  if (count < MIN_ARTICLE_CHARS) {
    throw new PublicError("这篇太短，自动赏析写不起来。请换一篇完整的文章，或改用按小标题整理。");
  }
  if (count > MAX_ARTICLE_CHARS) {
    throw new PublicError("这篇文章太长，自动赏析读不完。请删到一万六千字以内再试，或改用按小标题整理。");
  }
  return article;
}

export async function appreciateArticle(ai, { text, title = "" } = {}) {
  if (!ai || typeof ai.run !== "function") {
    throw new PublicError("自动赏析还没有接上。站长需要给保存服务加上 Workers AI 再部署一次。你仍可以按文中小标题整理。", 503);
  }
  const article = String(text || "").replace(/\u0000/g, "").trim();
  const count = chars(article);
  if (count < MIN_ARTICLE_CHARS) {
    throw new PublicError("这篇太短，自动赏析写不起来。请换一篇完整的文章，或改用按小标题整理。");
  }
  if (count > MAX_ARTICLE_CHARS) {
    throw new PublicError("这篇文章太长，自动赏析读不完。请删到一万六千字以内再试，或改用按小标题整理。");
  }
  const heading = clamp(title, 120);
  const user = `${heading ? `标题：${heading}\n\n` : ""}原文：\n${article}`;
  let result;
  try {
    result = await ai.run(APPRECIATE_MODEL, {
      messages: [
        { role: "system", content: APPRECIATE_SYSTEM },
        { role: "user", content: user },
      ],
      temperature: 0.4,
      max_tokens: MAX_COMPLETION_TOKENS,
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      response_format: { type: "json_object" },
      chat_template_kwargs: { enable_thinking: false },
      reasoning_effort: null,
    });
  } catch (error) {
    if (error instanceof PublicError) throw error;
    throw aiFailure(error);
  }
  if (result && result.error) {
    const err = typeof result.error === "string" ? { message: result.error } : result.error;
    throw aiFailure(err);
  }
  if (result && result.errors) throw aiFailure({ message: "model error" });
  return parseModelResult(result);
}
