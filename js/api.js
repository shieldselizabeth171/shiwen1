export function apiBase() {
  const value = typeof window === "undefined" ? "" : window.SHIWEN_API_BASE || "";
  return String(value).trim().replace(/\/$/, "");
}

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = "GET", token = "", json, raw = false } = {}) {
  const base = apiBase();
  if (!base) throw new ApiError("个人页面的保存服务尚未配置。", 0);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${encodeURIComponent(token)}`;
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  }
  let response;
  try {
    response = await fetch(`${base}${path}`, { method, headers, body });
  } catch {
    throw new ApiError("未能连接保存服务。请检查网络，或等待管理员完成配置。", 0);
  }
  const type = response.headers.get("content-type") || "";
  if (raw && response.ok && !type.includes("json")) return response;
  const data = type.includes("json") ? await response.json().catch(() => ({})) : {};
  if (!response.ok || data.ok === false) {
    throw new ApiError(data.error || "本次操作未能完成。若正在读取网页，请改用上传或粘贴。", response.status);
  }
  return data;
}

function isFetchResponse(result) {
  return Boolean(result && typeof result.arrayBuffer === "function" && result.headers && typeof result.headers.get === "function");
}

function textField(data, key) {
  return data && typeof data[key] === "string" ? data[key] : "";
}

function articlePayload(data, finalUrl) {
  const url = textField(data, "url") || finalUrl || "";
  return {
    kind: "article",
    finalUrl: url,
    article: {
      text: textField(data, "text"),
      title: textField(data, "title"),
      author: textField(data, "author"),
      date: textField(data, "date"),
      siteName: textField(data, "siteName") || textField(data, "media"),
      url,
    },
  };
}

/**
 * 新的保存服务对 HTML 返回已提取的正文 JSON（X-Fetch-Kind: article）。
 * 尚未重新部署时仍是原始字节（X-Fetch-Kind: html、pdf、doc、docx、text）。
 */
export async function interpretFetchResult(result, url) {
  if (!isFetchResponse(result)) {
    if (result && result.ok === false) {
      throw new ApiError(result.error || "本次操作未能完成。若正在读取网页，请改用上传或粘贴。", 400);
    }
    return articlePayload(result, url);
  }
  const kind = result.headers.get("X-Fetch-Kind") || "";
  const contentType = result.headers.get("content-type") || "";
  const finalUrl = result.headers.get("X-Final-Url") || url;
  if (kind === "article" || contentType.includes("json")) {
    const data = await result.json().catch(() => ({}));
    if (!data || data.ok === false) {
      throw new ApiError(data?.error || "本次操作未能完成。若正在读取网页，请改用上传或粘贴。", result.status || 400);
    }
    return articlePayload(data, finalUrl);
  }
  return {
    kind,
    bytes: new Uint8Array(await result.arrayBuffer()),
    finalUrl,
    contentType: result.headers.get("X-Upstream-Content-Type") || "",
  };
}

export const api = {
  health: () => request("/v1/health"),
  createPage: (name, password) => request("/v1/pages", { method: "POST", json: { name, password } }),
  loginPage: (name, password) => request("/v1/login", { method: "POST", json: { name, password } }),
  getPage: (id, token) => request(`/v1/pages/${encodeURIComponent(id)}`, { token }),
  renamePage: (id, token, name) => request(`/v1/pages/${encodeURIComponent(id)}`, { method: "PATCH", token, json: { name } }),
  deletePage: (id, token) => request(`/v1/pages/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  createEntry: (id, token, entry) =>
    request(`/v1/pages/${encodeURIComponent(id)}/entries`, { method: "POST", token, json: { entry } }),
  updateEntry: (id, token, entryId, entry) =>
    request(`/v1/pages/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`, {
      method: "PUT",
      token,
      json: { entry },
    }),
  deleteEntry: (id, token, entryId) =>
    request(`/v1/pages/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`, { method: "DELETE", token }),
  fetchUrl: async (id, token, url) =>
    interpretFetchResult(await request("/v1/fetch", { method: "POST", token, json: { pageId: id, url }, raw: true }), url),
  appreciate: (id, token, text, title = "", engine = "workers") =>
    request("/v1/appreciate", { method: "POST", token, json: { pageId: id, text, title, engine } }),
  appreciateJob: (pageId, token, jobId) =>
    request(`/v1/appreciate-jobs/${encodeURIComponent(jobId)}?pageId=${encodeURIComponent(pageId)}`, { token }),
};
