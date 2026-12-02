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
  if (!base) throw new ApiError("个人页面的保存服务还没有接上。", 0);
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
    throw new ApiError("没有连上保存服务。请检查网络，或等站长把服务接上。", 0);
  }
  const type = response.headers.get("content-type") || "";
  if (raw && response.ok && !type.includes("json")) return response;
  const data = type.includes("json") ? await response.json().catch(() => ({})) : {};
  if (!response.ok || data.ok === false) {
    throw new ApiError(data.error || "没有完成这次操作。如果是在读取网页，请改用上传或粘贴。", response.status);
  }
  return data;
}

export const api = {
  health: () => request("/v1/health"),
  createPage: (name, password) => request("/v1/pages", { method: "POST", json: { name, password } }),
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
  fetchUrl: (id, token, url) => request("/v1/fetch", { method: "POST", token, json: { pageId: id, url }, raw: true }),
  appreciate: (id, token, text, title = "", engine = "workers") =>
    request("/v1/appreciate", { method: "POST", token, json: { pageId: id, text, title, engine } }),
  appreciateJob: (pageId, token, jobId) =>
    request(`/v1/appreciate-jobs/${encodeURIComponent(jobId)}?pageId=${encodeURIComponent(pageId)}`, { token }),
};
