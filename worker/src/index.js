import { createD1 } from "./d1.js";
import { handle } from "./handle.js";

export default {
  async fetch(request, env) {
    return handle(request, {
      db: createD1(env.DB),
      ip: request.headers.get("CF-Connecting-IP") || "",
      allowPrivate: false,
      ai: env.AI,
    });
  },
};
