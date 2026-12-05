import { decodeHtmlBytes } from "../../js/decode.js";
import { appreciateArticle, assertAppreciable } from "./appreciate.js";
import { articleFromHtml } from "./article.js";
import { BEICHEN_NOT_READY, appreciateWithBeichenApi, beichenMode } from "./beichen.js";
import { draftFromCallback, wakeGrok } from "./grok.js";
import {
  assertPublicHttpUrl,
  passwordLookup,
  randomToken,
  safeEqual,
  sha256hex,
  shanghaiDay,
  unwrapEditToken,
  wrapEditToken,
} from "./security.js";
import { PublicError, cleanName, cleanPassword, validateEntry } from "./validate.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// 上游网页源代码（HTML、PDF、Word 或纯文本）的下载上限。免费套餐可以缓冲这一档，不要再往上加。
export const MAX_FETCH_SOURCE_BYTES = 5_000_000;
const SOURCE_TOO_LARGE = "网页源代码过大，未能读完。请改用上传文档，或直接粘贴正文。";
const MAX_JSON = 200_000;
const LOGIN_FAILURE = "文库名称或编辑密码不正确。";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Expose-Headers": "X-Final-Url, X-Upstream-Content-Type, X-Fetch-Kind",
  "Access-Control-Max-Age": "86400",
  "X-Content-Type-Options": "nosniff",
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS,
      ...extraHeaders,
    },
  });
}

function bearer(request) {
  const match = /^Bearer\s+(\S{1,2000})$/.exec((request.headers.get("Authorization") || "").trim());
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return "";
  }
}

function routeOf(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/v1/health") return { name: "health" };
  if (path === "/v1/login") return { name: "login" };
  if (path === "/v1/pages") return { name: "pages" };
  if (path === "/v1/fetch") return { name: "fetch" };
  if (path === "/v1/appreciate") return { name: "appreciate" };
  const jobMatch = path.match(/^\/v1\/appreciate-jobs\/([^/]+)$/);
  if (jobMatch) return { name: "appreciate-job", jobId: decodeURIComponent(jobMatch[1]) };
  const match = path.match(/^\/v1\/pages\/([^/]+)(\/entries(?:\/([^/]+))?)?$/);
  if (!match) return { name: "none" };
  return {
    name: "page",
    id: decodeURIComponent(match[1]),
    entries: Boolean(match[2]),
    entryId: match[3] ? decodeURIComponent(match[3]) : "",
  };
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_JSON) throw new PublicError("内容过长，未予保存。", 413);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new PublicError("提交的内容格式不正确。");
  }
}

async function limit(db, day, kind, bucket, max, message) {
  const count = await db.bumpUsage(day, kind, bucket);
  if (count > max) throw new PublicError(message, 429);
}

function loginName(value) {
  try {
    return cleanName(value);
  } catch {
    return "";
  }
}

function loginPassword(value) {
  try {
    return cleanPassword(value);
  } catch {
    return "";
  }
}

async function editAllowed(db, page, token) {
  const hash = await sha256hex(token);
  if (safeEqual(hash, page.tokenHash)) return true;
  const record = await db.getPagePassword(page.id);
  if (!record || !safeEqual(await passwordLookup(token), record.passwordHash)) return false;
  try {
    const editToken = await unwrapEditToken(token, record.keyWrap);
    return safeEqual(await sha256hex(editToken), page.tokenHash);
  } catch {
    return false;
  }
}

async function owner(db, pageId, token, { required }) {
  if (!UUID.test(pageId)) throw new PublicError("未找到该页面。链接可能有误。", 404);
  const page = await db.getPage(pageId);
  if (!page) throw new PublicError("未找到该页面。链接可能有误。", 404);
  if (!token) {
    if (required) throw new PublicError("只有本页创建者可以修改。", 401);
    return { page, canEdit: false, tokenStatus: "absent" };
  }
  const canEdit = await editAllowed(db, page, token);
  if (!canEdit && required) throw new PublicError("密码不正确，本页未作修改。", 403);
  return { page, canEdit, tokenStatus: canEdit ? "ok" : "bad" };
}

function publicEntry(row) {
  const data = row.data && typeof row.data === "object" ? row.data : {};
  return {
    title: "（本条无法读取）",
    badge: "own",
    compiledAt: "",
    groupLabel: "",
    core: "",
    points: "",
    quotes: "",
    writingTips: "",
    howToUse: "",
    body: "",
    source: { media: "", date: "", author: "", url: "", note: "" },
    deep: { split: "", paragraph: "", era: "", sentence: "", themes: "", question: "" },
    ...data,
    id: row.id,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function publicPage(db, page, access) {
  const entries = (await db.listEntries(page.id)).map(publicEntry);
  return {
    id: page.id,
    name: page.name,
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    canEdit: access.canEdit,
    tokenStatus: access.tokenStatus,
    entries,
  };
}

async function readLimited(response) {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FETCH_SOURCE_BYTES) {
      await reader.cancel();
      throw new PublicError(SOURCE_TOO_LARGE);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function kindOf(contentType, bytes, url) {
  const type = (contentType || "").toLowerCase();
  const path = url.pathname.toLowerCase();
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf";
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return "doc";
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "docx";
  if (type.includes("pdf") || path.endsWith(".pdf")) return "pdf";
  if (type.includes("wordprocessingml") || path.endsWith(".docx")) return "docx";
  if (type.includes("msword") || path.endsWith(".doc")) return "doc";
  if (type.includes("text/plain") || path.endsWith(".txt") || path.endsWith(".md")) return "text";
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 64)).replace(/^\uFEFF/, "");
  if (type.includes("html") || type.includes("xml") || head.trimStart().startsWith("<")) return "html";
  return "";
}

async function fetchUpstream(rawUrl, allowPrivate) {
  let current = assertPublicHttpUrl(rawUrl, { allowPrivate });
  for (let hop = 0; hop < 5; hop += 1) {
    let response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.8",
          "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.5",
        },
      });
    } catch {
      throw new PublicError("未能打开该网页。请检查链接，或改用上传、粘贴。", 502);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new PublicError("网页跳转缺少目标地址，未能读到正文。");
      current = assertPublicHttpUrl(new URL(location, current).toString(), { allowPrivate });
      if (response.body) await response.body.cancel();
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      if (response.body) await response.body.cancel();
      throw new PublicError(`网页未能打开（HTTP ${response.status}）。请确认链接可直接查看全文，或改用上传、粘贴。`);
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_FETCH_SOURCE_BYTES) {
      if (response.body) await response.body.cancel();
      throw new PublicError(SOURCE_TOO_LARGE);
    }
    const bytes = await readLimited(response);
    const contentType = response.headers.get("content-type") || "";
    const kind = kindOf(contentType, bytes, current);
    if (!kind) throw new PublicError("该链接不是可读取的文章页面或文档。请改用上传或粘贴。");
    return { url: current.toString(), contentType, bytes, kind };
  }
  throw new PublicError("网页跳转次数过多，未能读到正文。");
}

function rawFetchResponse(fetched) {
  return new Response(fetched.bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Final-Url": fetched.url,
      "X-Upstream-Content-Type": fetched.contentType,
      "X-Fetch-Kind": fetched.kind,
      ...CORS,
    },
  });
}

function htmlArticleResponse(fetched) {
  const article = articleFromHtml(decodeHtmlBytes(fetched.bytes, fetched.contentType));
  if (!article.ok) throw new PublicError(article.error);
  return json(
    {
      ok: true,
      kind: "article",
      text: article.text,
      title: article.title || "",
      author: article.author || "",
      date: article.date || "",
      siteName: article.siteName || "",
      url: fetched.url,
    },
    200,
    {
      "X-Final-Url": fetched.url,
      "X-Upstream-Content-Type": fetched.contentType,
      "X-Fetch-Kind": "article",
    },
  );
}

async function dispatch(request, ctx) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  const route = routeOf(url.pathname);
  const now = new Date().toISOString();
  const day = shanghaiDay(now);
  const db = ctx.db;

  if (route.name === "health" && request.method === "GET") {
    const mode = beichenMode(ctx);
    return json({ ok: true, grok: mode !== "none", beichenMode: mode });
  }

  if (route.name === "pages" && request.method === "POST") {
    const body = await readJson(request);
    const name = cleanName(body.name);
    const password = cleanPassword(body.password);
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "create", ipHash, 20, "今日当前网络新建页面的次数已用完，请明日再试。");
    await limit(db, day, "create", "all", 300, "今日新建页面的次数已用完，请明日再试。");
    const lookup = await passwordLookup(password);
    if (await db.passwordTaken(lookup)) {
      throw new PublicError("该密码已被使用，请更换。", 409);
    }
    const id = crypto.randomUUID();
    const editToken = randomToken();
    const tokenHash = await sha256hex(editToken);
    const keyWrap = await wrapEditToken(password, editToken);
    try {
      await db.createPage({ id, name, tokenHash, now, passwordHash: lookup, keyWrap });
    } catch (error) {
      if (/UNIQUE|constraint/i.test(String(error && error.message))) {
        throw new PublicError("该密码已被使用，请更换。", 409);
      }
      throw error;
    }
    return json({ ok: true, id, name });
  }

  if (route.name === "login" && request.method === "POST") {
    const body = await readJson(request);
    const payload = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "login", ipHash, 40, "今日当前网络登录文库的次数已用完，请明日再试。");
    await limit(db, day, "login", "all", 600, "今日登录文库的次数已用完，请明日再试。");
    const name = loginName(payload.name);
    const password = loginPassword(payload.password);
    const record = name && password ? await db.getPasswordByHash(await passwordLookup(password)) : null;
    const page = record ? await db.getPage(record.pageId) : null;
    const current = page ? loginName(page.name) : "";
    if (!name || !password || !page || !current || !safeEqual(current, name)) {
      throw new PublicError(LOGIN_FAILURE, 401);
    }
    return json({ ok: true, id: page.id, name: page.name });
  }

  if (route.name === "fetch" && request.method === "POST") {
    const body = await readJson(request);
    const token = bearer(request);
    const access = await owner(db, String(body.pageId || ""), token, { required: true });
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "fetch-ip", ipHash, 80, "今日读取网页的次数已用完，请明日再试，或改用上传、粘贴。");
    await limit(db, day, "fetch-page", access.page.id, 40, "本页今日读取链接的次数已用完，请改用上传或粘贴。");
    if (typeof body.url !== "string" || body.url.length > 2000) {
      throw new PublicError("请输入完整的网址，以 http:// 或 https:// 开头。");
    }
    const fetched = await fetchUpstream(body.url.trim(), ctx.allowPrivate === true);
    if (fetched.kind === "html") return htmlArticleResponse(fetched);
    return rawFetchResponse(fetched);
  }

  if (route.name === "appreciate" && request.method === "POST") {
    const body = await readJson(request);
    const token = bearer(request);
    const access = await owner(db, String(body.pageId || ""), token, { required: true });
    const article = assertAppreciable(body.text);
    const title = typeof body.title === "string" ? body.title : "";
    if (body.engine === "grok") {
      const mode = beichenMode(ctx);
      if (mode === "none") throw new PublicError(BEICHEN_NOT_READY, 503);
      const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
      await limit(db, day, "grok-ip", ipHash, 6, "今日当前网络请求北辰撰写的次数已用完，请明日再试。可改用启明，或按小标题整理。");
      await limit(db, day, "grok-page", access.page.id, 4, "本页今日请求北辰撰写的次数已用完，请明日再试。可改用启明，或按小标题整理。");
      await limit(db, day, "grok-all", "all", 8, "今日全站请求北辰撰写的次数已用完，以免用尽管理员的额度。请明日再试，或改用启明、按小标题整理。");
      const id = crypto.randomUUID();
      try {
        await db.insertJob({
          id,
          pageId: access.page.id,
          status: "waiting",
          title,
          article,
          error: "",
          draft: null,
          createdAt: now,
          updatedAt: now,
        });
      } catch (error) {
        if (error instanceof PublicError) throw error;
        if (/no such table/i.test(String(error && error.message))) {
          throw new PublicError("排队所需的数据表尚未建立。请管理员在数据库中添加 appreciate_jobs 表。在此之前，请使用启明，或按小标题整理。", 503);
        }
        throw error;
      }
      if (mode === "api") {
        try {
          const draft = await appreciateWithBeichenApi(ctx.beichen, { text: article, title });
          await db.finishJob(id, {
            status: "done",
            error: "",
            draft,
            now: new Date().toISOString(),
          });
          return json({
            ok: true,
            status: "done",
            mode: "api",
            jobId: id,
            draft,
            note: "北辰已写好。请修改并核对可背句是否出自原文，然后再保存。当前尚未保存。",
          });
        } catch (error) {
          await db.finishJob(id, {
            status: "failed",
            error: error instanceof PublicError ? error.message : "北辰本次未能完成撰写。",
            draft: null,
            now: new Date().toISOString(),
          });
          throw error;
        }
      }
      const callbackUrl = new URL(`/v1/appreciate-jobs/${id}`, request.url).toString();
      try {
        await wakeGrok(ctx.grok, {
          source: "shiwen-pages",
          jobId: id,
          callbackUrl,
          title,
          text: article,
          note: "请按你平时写长文赏析的做法写完。写完后把栏目 JSON POST 到 callbackUrl，请求头 Authorization 使用站长交给你的写回密钥。只留在聊天里的话，网页收不到。不要把样例里的句子抄进这篇文章。",
        });
      } catch (error) {
        await db.finishJob(id, {
          status: "failed",
          error: error instanceof PublicError ? error.message : "未能通知北辰开始撰写。",
          draft: null,
          now,
        });
        throw error;
      }
      return json({
        ok: true,
        status: "waiting",
        mode: "grok",
        jobId: id,
        note: "已通知北辰开始撰写。这只表示已经开始，尚未完成。网页将等待回传，不会自动保存。",
      });
    }
    if (!ctx.ai || typeof ctx.ai.run !== "function") {
      throw new PublicError(
        "启明尚未配置。请管理员为保存服务启用 Workers AI 并重新部署。在此之前，仍可按小标题整理。",
        503,
      );
    }
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "appreciate-ip", ipHash, 12, "今日当前网络请求启明撰写的次数已用完，请明日再试。仍可按小标题整理。");
    await limit(
      db,
      day,
      "appreciate-page",
      access.page.id,
      8,
      "本页今日请求启明撰写的次数已用完，请明日再试。仍可按小标题整理。",
    );
    await limit(
      db,
      day,
      "appreciate-all",
      "all",
      24,
      "今日全站请求启明撰写的次数已用完，请明日再试。仍可按小标题整理。",
    );
    const draft = await appreciateArticle(ctx.ai, { text: article, title });
    return json({ ok: true, draft });
  }

  if (route.name === "appreciate-job" && request.method === "GET") {
    if (!UUID.test(route.jobId)) throw new PublicError("未找到本次赏析。", 404);
    const pageId = url.searchParams.get("pageId") || "";
    const access = await owner(db, pageId, bearer(request), { required: true });
    const job = await db.getJob(route.jobId);
    if (!job || job.pageId !== access.page.id) throw new PublicError("未找到本次赏析。", 404);
    return json({
      ok: true,
      status: job.status,
      error: job.error || "",
      draft: job.status === "done" ? job.draft : null,
    });
  }

  if (route.name === "appreciate-job" && request.method === "POST") {
    if (!UUID.test(route.jobId)) throw new PublicError("未找到本次赏析。", 404);
    const secret = bearer(request);
    const expected = String(ctx.grok?.callbackSecret || "");
    if (!secret || !expected || !safeEqual(secret, expected)) {
      throw new PublicError("写回密钥不正确，未接收本次赏析。", 401);
    }
    const job = await db.getJob(route.jobId);
    if (!job) throw new PublicError("未找到本次赏析。", 404);
    const body = await readJson(request);
    let draft;
    try {
      draft = draftFromCallback(body);
    } catch (error) {
      const message = error instanceof PublicError ? error.message : "回传内容未能按栏目分开。";
      await db.finishJob(route.jobId, { status: "failed", error: message, draft: null, now });
      throw error instanceof PublicError ? error : new PublicError(message);
    }
    await db.finishJob(route.jobId, { status: "done", error: "", draft, now });
    return json({ ok: true });
  }

  if (route.name !== "page") return json({ ok: false, error: "未找到该地址。" }, 404);
  if (route.entryId && !UUID.test(route.entryId)) {
    throw new PublicError("未找到本则赏析。", 404);
  }

  if (!route.entries && request.method === "GET") {
    const access = await owner(db, route.id, bearer(request), { required: false });
    return json({ ok: true, page: await publicPage(db, access.page, access) });
  }

  if (!route.entries && request.method === "PATCH") {
    const body = await readJson(request);
    const access = await owner(db, route.id, bearer(request), { required: true });
    const name = cleanName(body.name);
    await db.renamePage(access.page.id, name, now);
    access.page.name = name;
    return json({ ok: true, page: await publicPage(db, access.page, { canEdit: true, tokenStatus: "ok" }) });
  }

  if (!route.entries && request.method === "DELETE") {
    const access = await owner(db, route.id, bearer(request), { required: true });
    await db.deletePage(access.page.id);
    return json({ ok: true });
  }

  if (route.entries && !route.entryId && request.method === "POST") {
    const access = await owner(db, route.id, bearer(request), { required: true });
    if ((await db.countEntries(access.page.id)) >= 100) {
      throw new PublicError("本页最多保存 100 则。");
    }
    const data = validateEntry((await readJson(request)).entry);
    const id = crypto.randomUUID();
    await db.insertEntry({ id, pageId: access.page.id, data, now });
    return json({ ok: true, entry: publicEntry({ id, data, createdAt: now, updatedAt: now }) });
  }

  if (route.entries && route.entryId && request.method === "PUT") {
    const access = await owner(db, route.id, bearer(request), { required: true });
    const data = validateEntry((await readJson(request)).entry);
    const updated = await db.updateEntry(access.page.id, route.entryId, data, now);
    if (!updated) throw new PublicError("未找到本则赏析。", 404);
    return json({ ok: true, entry: publicEntry({ id: route.entryId, data, createdAt: now, updatedAt: now }) });
  }

  if (route.entries && route.entryId && request.method === "DELETE") {
    const access = await owner(db, route.id, bearer(request), { required: true });
    const deleted = await db.deleteEntry(access.page.id, route.entryId, now);
    if (!deleted) throw new PublicError("未找到本则赏析。", 404);
    return json({ ok: true });
  }

  return json({ ok: false, error: "未找到该地址。" }, 404);
}

export async function handle(request, ctx) {
  try {
    return await dispatch(request, ctx);
  } catch (error) {
    if (error instanceof PublicError) return json({ ok: false, error: error.message }, error.status);
    console.error(error);
    return json({ ok: false, error: "服务暂时不可用，请稍后再试。" }, 500);
  }
}
