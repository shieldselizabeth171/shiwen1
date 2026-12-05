import { APPRECIATE_SYSTEM, assertAppreciable, parseModelResult } from "./appreciate.js";
import { draftFromCallback, grokReady } from "./grok.js";
import { PublicError } from "./validate.js";

// Google AI Studio 的 OpenAI 兼容接口（免费层免绑卡即可申请 API Key）。
// 管理员也可通过 BEICHEN_API_URL 换成其他 OpenAI 兼容云端服务，无须改代码。
export const DEFAULT_BEICHEN_API_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export const BEICHEN_MAX_COMPLETION_TOKENS = 8192;
export const BEICHEN_API_TIMEOUT_MS = 120_000;

export const BEICHEN_NOT_READY =
  "北辰尚未配置。管理员尚未在保存服务中设置云端模型接口或兜底 webhook，目前无法将赏析回传到网页。请先使用启明，或按小标题整理。";

function clampTitle(title) {
  const value = String(title || "").replace(/\u0000/g, "").trim();
  const chars = [...value];
  return chars.length <= 120 ? value : chars.slice(0, 120).join("");
}

export function normalizeBeichenUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return DEFAULT_BEICHEN_API_URL;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:") return "";
  const path = parsed.pathname.replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(path)) return parsed.toString();
  if (/\/(?:v1|v1beta\/openai|openai)$/i.test(path)) {
    parsed.pathname = `${path}/chat/completions`;
    return parsed.toString();
  }
  return parsed.toString();
}

export function beichenApiReady(beichen) {
  const apiKey = String(beichen?.apiKey || "").trim();
  const model = String(beichen?.model || "").trim();
  if (!apiKey || !model) return false;
  return Boolean(normalizeBeichenUrl(beichen?.url));
}

export function beichenMode({ beichen, grok } = {}) {
  if (beichenApiReady(beichen)) return "api";
  if (grokReady(grok)) return "grok";
  return "none";
}

function readErrorBlob(status, bodyText) {
  let detail = "";
  try {
    const data = JSON.parse(bodyText);
    detail =
      data?.error?.message ||
      (typeof data?.error === "string" ? data.error : "") ||
      data?.message ||
      "";
  } catch {
    detail = String(bodyText || "").slice(0, 300);
  }
  return `${status || ""} ${detail}`;
}

function beichenApiError(status, bodyText) {
  const blob = readErrorBlob(status, bodyText);
  if (status === 401 || status === 403 || /api key|invalid_api_key|permission|unauthorized/i.test(blob)) {
    console.error("beichen api failed", "auth", status);
    return new PublicError(
      "北辰的云端接口密钥无效或无权限。请管理员核对配置，暂可改用启明或按小标题整理。",
      502,
    );
  }
  if (status === 429 || /rate limit|quota|resource_exhausted|too many requests/i.test(blob)) {
    console.error("beichen api failed", "quota", status);
    return new PublicError(
      "北辰的云端模型免费额度或请求频率已达上限，请稍后再试。可改用启明，或按小标题整理。",
      429,
    );
  }
  if (status === 404 || /model.*not found|does not exist/i.test(blob)) {
    console.error("beichen api failed", "model", status);
    return new PublicError(
      "北辰配置的云端模型当前不可用。请管理员核对模型名称，暂可改用启明或按小标题整理。",
      502,
    );
  }
  if (status === 408 || status === 504 || /\btimeout\b|timed out/i.test(blob)) {
    console.error("beichen api failed", "timeout", status);
    return new PublicError(
      "北辰等待超时，本次未能完成。可将文章适当缩短后再试，或改用启明、按小标题整理。",
      408,
    );
  }
  console.error("beichen api failed", "http", status);
  return new PublicError("北辰本次未能完成撰写。请稍后再试，或改用启明、按小标题整理。", 502);
}

async function postChatCompletions(endpoint, apiKey, payload, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(BEICHEN_API_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      console.error("beichen api failed", "timeout");
      throw new PublicError(
        "北辰等待超时，本次未能完成。可将文章适当缩短后再试，或改用启明、按小标题整理。",
        408,
      );
    }
    console.error("beichen api failed", "network");
    throw new PublicError(
      "暂时无法连接北辰云端模型服务。请稍后再试，或改用启明、按小标题整理。",
      502,
    );
  }
  const text = await response.text().catch(() => "");
  return { status: response.status, ok: response.ok, text };
}

export async function appreciateWithBeichenApi(beichen, { text, title = "", fetchImpl = fetch } = {}) {
  if (!beichenApiReady(beichen)) {
    throw new PublicError(BEICHEN_NOT_READY, 503);
  }
  const article = assertAppreciable(text);
  const endpoint = normalizeBeichenUrl(beichen.url);
  const apiKey = String(beichen.apiKey).trim();
  const model = String(beichen.model).trim();
  const heading = clampTitle(title);
  const user = `${heading ? `标题：${heading}\n\n` : ""}原文：\n${article}`;

  const basePayload = {
    model,
    messages: [
      { role: "system", content: APPRECIATE_SYSTEM },
      { role: "user", content: user },
    ],
    temperature: 0.4,
    max_tokens: BEICHEN_MAX_COMPLETION_TOKENS,
  };

  let res = await postChatCompletions(
    endpoint,
    apiKey,
    { ...basePayload, response_format: { type: "json_object" } },
    fetchImpl,
  );

  // 部分 OpenAI 兼容模型不支持 response_format: json_object；遇到 400 且提示该字段时自动退回纯提示词约束重试一次。
  if (res.status === 400 && /response_format|json_object|unsupported/i.test(res.text)) {
    res = await postChatCompletions(endpoint, apiKey, basePayload, fetchImpl);
  }

  if (!res.ok) {
    throw beichenApiError(res.status, res.text);
  }

  let data;
  try {
    data = JSON.parse(res.text);
  } catch {
    throw new PublicError("北辰返回的数据格式异常。请稍后再试，或改用启明、按小标题整理。", 502);
  }

  try {
    return parseModelResult(data);
  } catch (error) {
    const choice = Array.isArray(data?.choices) ? data.choices[0] : null;
    const rawText = choice?.message?.content;
    if (typeof rawText === "string" && rawText.trim()) {
      return draftFromCallback({ text: rawText });
    }
    throw error;
  }
}
