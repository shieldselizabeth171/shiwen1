import { APPRECIATE_SYSTEM, parseModelResult } from "../worker/src/appreciate.js";
import { headingArrangement, textToDraft } from "./fields.js";

export const LOCAL_AI_STORAGE_KEY = "shiwen.localAi.v1";

const HEADING_FALLBACK = `请优先只输出一个 JSON 对象，键名为 title, core, points, quotes, writingTips, howToUse, split, paragraph, era, sentence, themes, question。
如果做不到 JSON，就改用下面这些小标题，每个小标题单独占一行，内容写在下一行。不要另起栏目名。
核心观点
叙述要点
可背句
写法提示
这一则可以怎么用
对口拆题
素材入段
时代接口
可迁移的思辨句
可用主题
今日一问
对口拆题只能从系统说明里列出的 2019–2026 年北京高考，以及东城、西城、海淀、朝阳题池中选一道。题干保持原文，不要编造题目。`;

export function readLocalAiSettings(storage) {
  try {
    const data = JSON.parse(storage.getItem(LOCAL_AI_STORAGE_KEY) || "{}");
    return {
      baseUrl: typeof data.baseUrl === "string" ? data.baseUrl : "",
      model: typeof data.model === "string" ? data.model : "",
      apiKey: typeof data.apiKey === "string" ? data.apiKey : "",
    };
  } catch {
    return { baseUrl: "", model: "", apiKey: "" };
  }
}

export function writeLocalAiSettings(storage, settings) {
  const current = readLocalAiSettings(storage);
  const next = {
    baseUrl: typeof settings.baseUrl === "string" ? settings.baseUrl : current.baseUrl,
    model: typeof settings.model === "string" ? settings.model : current.model,
    apiKey: typeof settings.apiKey === "string" ? settings.apiKey : current.apiKey,
  };
  storage.setItem(LOCAL_AI_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function endpointUrl(base) {
  const raw = String(base || "").trim();
  if (!raw) throw new Error("请填写本地接口地址，例如 http://127.0.0.1:11434/v1 。");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("接口地址看起来不完整。请从 http:// 或 https:// 写起。");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("接口地址须以 http:// 或 https:// 开头。");
  }
  if (url.username || url.password) {
    throw new Error("请不要把密钥写进地址。密钥填在单独的那一栏。");
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (!/\/chat\/completions$/i.test(path)) {
    url.pathname = `${path || "/v1"}/chat/completions`.replace(/\/{2,}/g, "/");
  }
  url.hash = "";
  return url.toString();
}

export function buildLocalMessages(article, title = "") {
  const heading = String(title || "").trim();
  const user = `${heading ? `标题：${heading}\n\n` : ""}原文：\n${String(article || "").trim()}\n\n${HEADING_FALLBACK}`;
  return [
    { role: "system", content: APPRECIATE_SYSTEM },
    { role: "user", content: user },
  ];
}

export function promptForCopy(article, title = "") {
  const messages = buildLocalMessages(article, title);
  return `【系统说明】\n${messages[0].content}\n\n【请写这一篇】\n${messages[1].content}`;
}

export function isHandheld(nav = typeof navigator === "undefined" ? { userAgent: "", maxTouchPoints: 0 } : navigator) {
  const ua = String(nav.userAgent || "");
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  const touch = Number(nav.maxTouchPoints) || 0;
  return touch > 1 && /Macintosh/i.test(ua);
}

export function localDeviceHint(handheld) {
  if (handheld) {
    return "手机和平板上通常连不到电脑里的模型。请用下面的「复制提示词」，在电脑上生成后，把回复贴回来。";
  }
  return "本站若是 https，而本机地址是 http://127.0.0.1，浏览器可能会拦住直接连接。连不上时，用「复制提示词」，再把回复贴回来。";
}

export function localFailureMessage(error, { handheld = false, securePage = false, baseUrl = "" } = {}) {
  const aborted = Boolean(error && (error.name === "AbortError" || /aborted/i.test(String(error.message || ""))));
  const parts = [];
  if (handheld) {
    parts.push("手机和平板上通常连不到电脑里的模型，直接连接多半不会成功。");
  } else if (aborted) {
    parts.push("等了两分钟，本地模型还没有写完。");
  } else if (securePage && /^http:\/\//i.test(String(baseUrl || ""))) {
    parts.push("本站是加密网页（https），本地模型多半是 http://127.0.0.1 或 http://localhost。浏览器常常会拦住这种连接，或要求本机允许这个网站访问专用网络。");
  } else {
    parts.push("没有连上本地模型。请核对接口地址、端口和模型名，并确认本机服务已经打开，且允许这个网页跨域访问。");
  }
  parts.push("可以改用手动：点「复制提示词」，在 Ollama、LM Studio 或你自己的模型里生成，再把完整回复贴到下面，点「填入回复」。");
  parts.push("接口地址和密钥不会发给本站的保存服务。");
  return parts.join("");
}

function messageText(data) {
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const message = choice && choice.message;
  if (!message) {
    if (typeof data?.response === "string") return data.response;
    return "";
  }
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  }
  return "";
}

export function parseLocalReply(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("还没有可以填入的回复。请先贴上模型写回的文字。");
  try {
    const draft = parseModelResult(raw);
    return { draft, via: "json" };
  } catch {
    const found = headingArrangement(raw);
    if (!found.auto) {
      throw new Error("这段回复里没有认出足够的栏目。请让模型按「核心观点」「叙述要点」这样的小标题分段，或输出 JSON，然后再贴一次。");
    }
    const drafted = textToDraft(raw);
    return {
      via: "headings",
      draft: {
        title: drafted.title,
        core: drafted.core,
        points: drafted.points,
        quotes: drafted.quotes,
        writingTips: drafted.writingTips,
        howToUse: drafted.howToUse,
        deep: drafted.deep,
      },
    };
  }
}

export function localResultNote(via) {
  if (via === "headings") {
    return "已按回复里的小标题填入栏目。请核对可背句是不是原文里的话，改完再保存。现在还没有保存。";
  }
  return "本地模型已写好。请核对可背句是不是原文里的话，改完再保存。现在还没有保存。";
}

export async function callLocalModel(settings, article, title = "", options = {}) {
  const endpoint = endpointUrl(settings.baseUrl);
  const model = String(settings.model || "").trim();
  if (!model) throw new Error("请填写模型名称，例如 qwen2.5:7b。");
  const fetchImpl = options.fetchImpl || fetch;
  const headers = { "Content-Type": "application/json" };
  const apiKey = String(settings.apiKey || "").trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const messages = buildLocalMessages(article, title);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 120000);
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.4,
        max_tokens: 4096,
      }),
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      mode: "cors",
      cache: "no-store",
    });
  } catch (error) {
    const failed = new Error(
      localFailureMessage(error, {
        handheld: options.handheld,
        securePage: options.securePage,
        baseUrl: settings.baseUrl,
      }),
    );
    failed.kind = "connect";
    throw failed;
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new Error(`本地模型没有写完（${response.status}）。请核对模型名是否与本机一致，或改用复制提示词。`);
  }
  const payload = await response.json().catch(() => ({}));
  const text = messageText(payload);
  if (!String(text).trim()) throw new Error("本地模型没有返回可填入的文字。可以换一个模型，或改用复制提示词。");
  return parseLocalReply(text);
}
