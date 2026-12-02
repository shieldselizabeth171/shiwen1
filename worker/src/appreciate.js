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

const SYSTEM = `你是高中语文时文赏析编辑，面向高三议论文写作。只根据用户给出的原文写赏析，用通顺的简体中文。

只输出一个 JSON 对象，不要用 Markdown 代码围栏，不要写栏目以外的话。键名必须是：
title, core, points, quotes, writingTips, howToUse, split, paragraph, era, sentence, themes, question
值都是字符串。

各栏怎么写：
- title：原文标题。原文没有标题就按内容拟一个，不超过 30 字。
- core：一段话。写出作者的判断和理由，不要只复述标题，不要用「引人深思」这类空话。
- points：按文章推进编号，每条一行，形如「1. 」。每条是文章里的事实或论证步骤，不要写成读后感。
- quotes：只摘原文里确实出现的句子，不要编造，不要改写。每则之间空一行。格式：
「原文句子」
——作者，《篇名》，媒体
不知道作者或媒体就写「——原文」。最多四则。
- writingTips：这则适合哪一类题目，写的时候抓住哪个对照，结论落到哪里。
- howToUse：把常见写法换一个角度，并留一个可以反问的地方。
- split：对口拆题。只写题眼可以怎么拆。不要编造某年某校的真题。开头写「示例拆法：」。
- paragraph：素材入段。用「- 」开头的两三条，分别写概念界定、正用或反用、升华。
- era：时代接口。原文提到具体时事或公开文件才可引用，并说明来自原文。原文没写就只写「原文没有点明可接的公开文件，使用时请自己核对。」不要虚构文件名称、日期和数据。
- sentence：一句可迁移的思辨句，下一行写「思维招式：」加上招式名称。
- themes：两个或三个可用主题。主题之间空一行。每个主题先写「1. **名字**：说明」，下一行写「可迁移句：」。
- question：一个今日一问，问完就能接着写，不要附答案。

不要输出正文全文，不要输出 JSON 以外的键。`;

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
        { role: "system", content: SYSTEM },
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
