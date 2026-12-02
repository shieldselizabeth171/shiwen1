import { textToDraft } from "../../js/fields.js";
import { parseModelResult } from "./appreciate.js";
import { PublicError } from "./validate.js";

export const GROK_NOT_READY =
  "文章视频分析还没有接上。站长还没在保存服务里配好 webhook 和写回密钥，这一路现在不能把赏析送回网页。请先用站内模型，或按小标题整理。";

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
    throw new PublicError("写回的内容没有按栏目分开。网页还没有收到可用的赏析。");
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
    throw new PublicError("没有叫醒文章视频分析。请稍后再试，或改用站内模型、按小标题整理。", 502);
  }
  if (response.status !== 200) {
    if (response.body) await response.body.cancel();
    throw new PublicError(
      "文章视频分析没有开始写。请确认站长配的 webhook 还有效。你可以改用站内模型，或按小标题整理。",
      502,
    );
  }
  if (response.body) await response.body.cancel();
}
