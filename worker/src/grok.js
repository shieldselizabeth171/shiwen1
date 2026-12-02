import { textToDraft } from "../../js/fields.js";
import { parseModelResult } from "./appreciate.js";
import { PublicError } from "./validate.js";

export const GROK_NOT_READY =
  "北辰尚未配置。管理员尚未在保存服务中设置 webhook 与写回密钥，目前无法将赏析回传到网页。请先使用启明，或按小标题整理。";

export function grokReady(grok) {
  const url = String(grok?.url || "").trim();
  const key = String(grok?.key || "").trim();
  const callbackSecret = String(grok?.callbackSecret || "").trim();
  if (!url || !key || !callbackSecret) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function draftFromCallback(body) {
  const source = body && typeof body.text === "string" && body.text.trim() ? body.text : body?.draft || body;
  try {
    return parseModelResult({ response: source });
  } catch (error) {
    if (typeof source !== "string") throw error;
    const loose = textToDraft(source, {});
    if (loose.core && [...loose.core].length >= 8) {
      return {
        title: loose.title,
        core: loose.core,
        points: loose.points,
        quotes: loose.quotes,
        writingTips: loose.writingTips,
        howToUse: loose.howToUse,
        deep: loose.deep,
      };
    }
    throw new PublicError("回传内容未能按栏目分开。网页尚未收到可用的赏析。");
  }
}

export async function wakeGrok(grok, payload) {
  let response;
  try {
    response = await fetch(grok.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${grok.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new PublicError("未能通知北辰开始撰写。请稍后再试，或改用启明、按小标题整理。", 502);
  }
  if (response.status !== 200) {
    if (response.body) await response.body.cancel();
    throw new PublicError(
      "北辰未能开始撰写。请确认管理员配置的 webhook 仍然有效。可改用启明，或按小标题整理。",
      502,
    );
  }
  if (response.body) await response.body.cancel();
}
