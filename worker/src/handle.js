import { appreciateArticle, assertAppreciable } from "./appreciate.js";
import { GROK_NOT_READY, draftFromCallback, grokReady, wakeGrok } from "./grok.js";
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
const MAX_FETCH = 1_200_000;
const MAX_JSON = 200_000;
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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS,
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
  if (text.length > MAX_JSON) throw new PublicError("内容太长，没有保存。", 413);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new PublicError("提交的内容不是有效的数据。");
  }
}

async function limit(db, day, kind, bucket, max, message) {
  const count = await db.bumpUsage(day, kind, bucket);
  if (count > max) throw new PublicError(message, 429);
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
  if (!UUID.test(pageId)) throw new PublicError("没有找到这个页面。链接可能抄错了。", 404);
  const page = await db.getPage(pageId);
  if (!page) throw new PublicError("没有找到这个页面。链接可能抄错了。", 404);
  if (!token) {
    if (required) throw new PublicError("只有建立这个页面的人可以修改。", 401);
    return { page, canEdit: false, tokenStatus: "absent" };
  }
  const canEdit = await editAllowed(db, page, token);
  if (!canEdit && required) throw new PublicError("密码不对，没有改动这一页。", 403);
  return { page, canEdit, tokenStatus: canEdit ? "ok" : "bad" };
}

function publicEntry(row) {
  const data = row.data && typeof row.data === "object" ? row.data : {};
  return {
    title: "（这条读不出来）",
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
    if (total > MAX_FETCH) {
      await reader.cancel();
      throw new PublicError("这个页面太大，没有读完。请改用上传文档，或把正文直接粘贴过来。");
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
      throw new PublicError("没有打开这个网页。请检查链接，或改用上传、粘贴。", 502);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new PublicError("网页跳转没有目标，没有读到正文。");
      current = assertPublicHttpUrl(new URL(location, current).toString(), { allowPrivate });
      if (response.body) await response.body.cancel();
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      if (response.body) await response.body.cancel();
      throw new PublicError(`网页没有打开（HTTP ${response.status}）。请确认链接能直接看到全文，或改用上传、粘贴。`);
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_FETCH) {
      if (response.body) await response.body.cancel();
      throw new PublicError("这个页面太大，没有读完。请改用上传文档，或把正文直接粘贴过来。");
    }
    const bytes = await readLimited(response);
    const contentType = response.headers.get("content-type") || "";
    const kind = kindOf(contentType, bytes, current);
    if (!kind) throw new PublicError("这个链接不是能读取的文章页面或文档。请改用上传或粘贴。");
    return { url: current.toString(), contentType, bytes, kind };
  }
  throw new PublicError("网页跳转太多次，没有读到正文。");
}

async function dispatch(request, ctx) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  const route = routeOf(url.pathname);
  const now = new Date().toISOString();
  const day = shanghaiDay(now);
  const db = ctx.db;

  if (route.name === "health" && request.method === "GET") return json({ ok: true, grok: grokReady(ctx.grok) });

  if (route.name === "pages" && request.method === "POST") {
    const body = await readJson(request);
    const name = cleanName(body.name);
    const password = cleanPassword(body.password);
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "create", ipHash, 20, "今天在这台网络上新建页面的次数已经用完，请明天再试。");
    await limit(db, day, "create", "all", 300, "今天新建页面的次数已经用完，请明天再试。");
    const lookup = await passwordLookup(password);
    if (await db.passwordTaken(lookup)) {
      throw new PublicError("这个密码已经有人用了，请换一个。", 409);
    }
    const id = crypto.randomUUID();
    const editToken = randomToken();
    const tokenHash = await sha256hex(editToken);
    const keyWrap = await wrapEditToken(password, editToken);
    try {
      await db.createPage({ id, name, tokenHash, now, passwordHash: lookup, keyWrap });
    } catch (error) {
      if (/UNIQUE|constraint/i.test(String(error && error.message))) {
        throw new PublicError("这个密码已经有人用了，请换一个。", 409);
      }
      throw error;
    }
    return json({ ok: true, id, name });
  }

  if (route.name === "fetch" && request.method === "POST") {
    const body = await readJson(request);
    const token = bearer(request);
    const access = await owner(db, String(body.pageId || ""), token, { required: true });
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "fetch-ip", ipHash, 80, "今天读取网页的次数已经用完，请明天再试，或改用上传、粘贴。");
    await limit(db, day, "fetch-page", access.page.id, 40, "这个页面今天读取链接的次数已经用完，请改用上传或粘贴。");
    if (typeof body.url !== "string" || body.url.length > 2000) {
      throw new PublicError("请输入完整的网址，以 http:// 或 https:// 开头。");
    }
    const fetched = await fetchUpstream(body.url.trim(), ctx.allowPrivate === true);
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

  if (route.name === "appreciate" && request.method === "POST") {
    const body = await readJson(request);
    const token = bearer(request);
    const access = await owner(db, String(body.pageId || ""), token, { required: true });
    const article = assertAppreciable(body.text);
    const title = typeof body.title === "string" ? body.title : "";
    if (body.engine === "grok") {
      if (!grokReady(ctx.grok)) throw new PublicError(GROK_NOT_READY, 503);
      const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
      await limit(db, day, "grok-ip", ipHash, 6, "今天这台网络上请北辰写的次数已经用完，请明天再试。你可以改用启明，或按小标题整理。");
      await limit(db, day, "grok-page", access.page.id, 4, "这个页面今天请北辰写的次数已经用完，请明天再试。你可以改用启明，或按小标题整理。");
      await limit(db, day, "grok-all", "all", 8, "今天全站请北辰写的次数已经用完，以免把站长的用量用完。请明天再试，或改用启明、按小标题整理。");
      const id = crypto.randomUUID();
      const callbackUrl = new URL(`/v1/appreciate-jobs/${id}`, request.url).toString();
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
          throw new PublicError("排队用的表还没有建好。站长需要给数据库加上 appreciate_jobs 表。在那之前，请用启明，或按小标题整理。", 503);
        }
        throw error;
      }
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
          error: error instanceof PublicError ? error.message : "没有叫醒北辰。",
          draft: null,
          now,
        });
        throw error;
      }
      return json({
        ok: true,
        status: "waiting",
        jobId: id,
        note: "已经叫醒北辰。这只表示开始写了，还没写完。网页会等它写回，不会自动保存。",
      });
    }
    if (!ctx.ai || typeof ctx.ai.run !== "function") {
      throw new PublicError(
        "启明还没有接上。站长需要给保存服务加上 Workers AI 再部署一次。你仍可以按小标题整理。",
        503,
      );
    }
    const ipHash = (await sha256hex(`shiwen:${ctx.ip || "none"}`)).slice(0, 32);
    await limit(db, day, "appreciate-ip", ipHash, 12, "今天这台网络上请启明写的次数已经用完，请明天再试。你仍可以按小标题整理。");
    await limit(
      db,
      day,
      "appreciate-page",
      access.page.id,
      8,
      "这个页面今天请启明写的次数已经用完，请明天再试。你仍可以按小标题整理。",
    );
    await limit(
      db,
      day,
      "appreciate-all",
      "all",
      24,
      "今天全站请启明写的次数已经用完，请明天再试。你仍可以按小标题整理。",
    );
    const draft = await appreciateArticle(ctx.ai, { text: article, title });
    return json({ ok: true, draft });
  }

  if (route.name === "appreciate-job" && request.method === "GET") {
    if (!UUID.test(route.jobId)) throw new PublicError("没有找到这次赏析。", 404);
    const pageId = url.searchParams.get("pageId") || "";
    const access = await owner(db, pageId, bearer(request), { required: true });
    const job = await db.getJob(route.jobId);
    if (!job || job.pageId !== access.page.id) throw new PublicError("没有找到这次赏析。", 404);
    return json({
      ok: true,
      status: job.status,
      error: job.error || "",
      draft: job.status === "done" ? job.draft : null,
    });
  }

  if (route.name === "appreciate-job" && request.method === "POST") {
    if (!UUID.test(route.jobId)) throw new PublicError("没有找到这次赏析。", 404);
    const secret = bearer(request);
    const expected = String(ctx.grok?.callbackSecret || "");
    if (!secret || !expected || !safeEqual(secret, expected)) {
      throw new PublicError("写回密钥不对，没有收下这次赏析。", 401);
    }
    const job = await db.getJob(route.jobId);
    if (!job) throw new PublicError("没有找到这次赏析。", 404);
    const body = await readJson(request);
    let draft;
    try {
      draft = draftFromCallback(body);
    } catch (error) {
      const message = error instanceof PublicError ? error.message : "写回的内容没有按栏目分开。";
      await db.finishJob(route.jobId, { status: "failed", error: message, draft: null, now });
      throw error instanceof PublicError ? error : new PublicError(message);
    }
    await db.finishJob(route.jobId, { status: "done", error: "", draft, now });
    return json({ ok: true });
  }

  if (route.name !== "page") return json({ ok: false, error: "没有这个地址。" }, 404);
  if (route.entryId && !UUID.test(route.entryId)) {
    throw new PublicError("没有找到这一则。", 404);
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
      throw new PublicError("这一页最多保存 100 则。");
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
    if (!updated) throw new PublicError("没有找到这一则。", 404);
    return json({ ok: true, entry: publicEntry({ id: route.entryId, data, createdAt: now, updatedAt: now }) });
  }

  if (route.entries && route.entryId && request.method === "DELETE") {
    const access = await owner(db, route.id, bearer(request), { required: true });
    const deleted = await db.deleteEntry(access.page.id, route.entryId, now);
    if (!deleted) throw new PublicError("没有找到这一则。", 404);
    return json({ ok: true });
  }

  return json({ ok: false, error: "没有这个地址。" }, 404);
}

export async function handle(request, ctx) {
  try {
    return await dispatch(request, ctx);
  } catch (error) {
    if (error instanceof PublicError) return json({ ok: false, error: error.message }, error.status);
    console.error(error);
    return json({ ok: false, error: "服务暂时出了问题，请稍后再试。" }, 500);
  }
}
