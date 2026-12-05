import { createD1 } from "./d1.js";
import { handle } from "./handle.js";

export default {
  async fetch(request, env) {
    return handle(request, {
      db: createD1(env.DB),
      ip: request.headers.get("CF-Connecting-IP") || "",
      allowPrivate: false,
      ai: env.AI,
      beichen: {
        url: env.BEICHEN_API_URL || "",
        apiKey: env.BEICHEN_API_KEY || "",
        model: env.BEICHEN_MODEL || "",
      },
      grok: {
        url: env.GROK_ROUTINE_URL || "",
        key: env.GROK_ROUTINE_KEY || "",
        callbackSecret: env.APPRECIATE_CALLBACK_SECRET || "",
      },
    });
  },
};
