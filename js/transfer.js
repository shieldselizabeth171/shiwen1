import { api, apiBase, ApiError, SAVE_SERVICE_UNREACHABLE } from "./api.js";
import { todayShanghai } from "./fields.js";
import { validateEntry } from "../worker/src/validate.js";

export const STORE_KEY = "shiwen.personal.v1";

export const TRANSFER_MARK =
  "本则转存自时文细读站公开目录，只含本页已有的赏析，不是原文全文。";

const MAIN_FIELDS = new Map([
  ["核心观点", "core"],
  ["叙述要点", "points"],
  ["可背句", "quotes"],
  ["写法提示", "writingTips"],
  ["这一则可以怎么用", "howToUse"],
  ["正文", "body"],
]);

const DEEP_FIELDS = new Map([
  ["对口拆题", "split"],
  ["素材入段", "paragraph"],
  ["时代接口", "era"],
  ["可迁移的思辨句", "sentence"],
  ["可用主题", "themes"],
  ["今日一问", "question"],
]);

const BLOCK_TAGS = new Set(["P", "LI", "DIV", "BLOCKQUOTE", "H1", "H2", "H3"]);

export function essayReturnPath(value) {
  const text = String(value || "").trim();
  if (!/^essays\/[a-z0-9-]+\.html$/.test(text)) return "";
  return text;
}

export function essayTransferTarget(search) {
  const raw = String(search || "");
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const path = essayReturnPath(params.get("return"));
  return path ? `${path}?transfer=1` : "";
}

export function catalogEssayFile(pathname) {
  const path = String(pathname || "").replace(/\\/g, "/");
  const match = path.match(/(?:^|\/)essays\/([a-z0-9-]+\.html)$/i);
  return match ? match[1].toLowerCase() : "";
}

export function catalogPageUrl(loc) {
  try {
    const url = new URL(loc.href);
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function chars(text) {
  return [...String(text || "")].length;
}

function httpUrl(href, base) {
  const value = String(href || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value, base || undefined);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
    return "";
  }
  return "";
}

function bare(text) {
  return tidy(String(text || "").replace(/\*\*/g, ""));
}

function plain(node, bold = true) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out += child.textContent;
    else if (child.nodeType === 1) {
      const tag = child.tagName;
      if (tag === "BR") out += "\n";
      else if (bold && (tag === "STRONG" || tag === "B")) out += `**${plain(child, false)}**`;
      else {
        const inner = plain(child, bold);
        out += BLOCK_TAGS.has(tag) ? `\n${inner}\n` : inner;
      }
    }
  }
  return out;
}

function tidy(text) {
  return String(text || "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function listText(list) {
  const items = [...list.children].filter((child) => child.tagName === "LI");
  const rendered = items.map((item, index) => {
    const parts = tidy(plain(item))
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    const body = parts.length ? parts : [""];
    if (list.tagName === "OL") {
      const [first, ...rest] = body;
      return [`${index + 1}. ${first}`, ...rest].join("\n\n");
    }
    return body.map((part) => (part.startsWith("- ") ? part : `- ${part}`)).join("\n\n");
  });
  if (!rendered.length) return "";
  const single = rendered.every((item) => !item.includes("\n"));
  return rendered.join(single ? "\n" : "\n\n");
}

function blockText(node) {
  if (!node) return "";
  if (node.tagName === "OL" || node.tagName === "UL") return listText(node);
  if (node.tagName === "BLOCKQUOTE") return tidy(plain(node)).replace(/\n{2,}/g, "\n");
  return tidy(plain(node));
}

function containerText(root, skipTag) {
  const parts = [];
  for (const child of root.children) {
    if (skipTag && child.tagName === skipTag) continue;
    const text = blockText(child);
    if (text) parts.push(text);
  }
  return parts.join("\n\n");
}

function textAfter(heading) {
  const parts = [];
  let node = heading.nextSibling;
  while (node && !(node.nodeType === 1 && node.tagName === "H3")) {
    if (node.nodeType === 1) {
      const text = blockText(node);
      if (text) parts.push(text);
    }
    node = node.nextSibling;
  }
  return parts.join("\n\n");
}

function withLinks(node, base) {
  const text = tidy(plain(node));
  const extras = [];
  for (const link of node.querySelectorAll("a[href]")) {
    const abs = httpUrl(link.getAttribute("href"), base);
    if (abs && !text.includes(abs)) extras.push(abs);
  }
  return [text, ...extras].filter(Boolean).join("\n");
}

function fitNote(parts, transferLine) {
  const kept = parts.filter(Boolean);
  const join = () => [...kept, transferLine].filter(Boolean).join("\n\n");
  while (chars(join()) > 2000 && kept.length) kept.shift();
  let note = join();
  if (chars(note) > 2000) note = [...note].slice(0, 2000).join("");
  return note;
}

export function entryFromArticle(article, catalogUrl, now = todayShanghai()) {
  const title = tidy(plain(article.querySelector("h1")));
  const badgeEl = article.querySelector(".badge");
  let badge = "own";
  if (badgeEl?.classList.contains("partial")) badge = "partial";
  else if (badgeEl?.classList.contains("full")) badge = "full";

  const entry = {
    title,
    badge,
    compiledAt: now,
    groupLabel: "",
    core: "",
    points: "",
    quotes: "",
    writingTips: "",
    howToUse: "",
    body: "",
    source: { media: "", date: "", author: "", url: "", note: "" },
    deep: { split: "", paragraph: "", era: "", sentence: "", themes: "", question: "" },
  };

  const notes = [];
  const alt = article.querySelector(".alt-title");
  if (alt) {
    const text = tidy(plain(alt));
    if (text) notes.push(text);
  }

  const source = article.querySelector(".source-box");
  if (source) {
    for (const para of source.querySelectorAll("p")) {
      const text = bare(plain(para));
      if (!text) continue;
      if (/^来源[：:]/.test(text)) {
        entry.source.media = text.replace(/^来源[：:]\s*/, "").replace(/。$/u, "");
      } else if (/^原文[：:]/.test(text)) {
        const href = para.querySelector("a[href]")?.getAttribute("href") || "";
        const abs = httpUrl(href, catalogUrl);
        if (abs) entry.source.url = abs;
        else notes.push(text);
      } else if (/^整理[：:]/.test(text)) {
        const date = text.match(/\d{4}-\d{2}-\d{2}/);
        if (date) entry.compiledAt = date[0];
        notes.push(text);
      } else if (/^组别[：:]/.test(text)) {
        const label = text.replace(/^组别[：:]\s*/, "");
        if (label && chars(label) <= 80) entry.groupLabel = label;
        else notes.push(text);
      } else notes.push(withLinks(para, catalogUrl));
    }
  }

  for (const section of article.querySelectorAll(".section")) {
    const heading = tidy(plain(section.querySelector("h2")));
    const key = MAIN_FIELDS.get(heading);
    if (key) entry[key] = containerText(section, "H2");
  }
  const deep = article.querySelector(".deep");
  if (deep) {
    for (const heading of deep.querySelectorAll("h3")) {
      const key = DEEP_FIELDS.get(tidy(plain(heading)));
      if (key) entry.deep[key] = textAfter(heading);
    }
  }

  const page = httpUrl(catalogUrl, catalogUrl);
  const transferLine = page ? `${TRANSFER_MARK}\n\n公开赏析页：\n${page}` : TRANSFER_MARK;
  entry.source.note = fitNote(notes, transferLine);
  if (chars(entry.source.media) > 2000) {
    notes.unshift(entry.source.media);
    entry.source.media = [...entry.source.media].slice(0, 1999).join("") + "…";
    entry.source.note = fitNote(notes, transferLine);
  }
  return entry;
}

export function rememberedLibraries(storage) {
  if (!storage) return [];
  try {
    const data = JSON.parse(storage.getItem(STORE_KEY) || "{}");
    const tokens = data.tokens && typeof data.tokens === "object" ? data.tokens : {};
    const names = data.names && typeof data.names === "object" ? data.names : {};
    return Object.entries(tokens)
      .filter(([id, token]) => id && typeof token === "string" && token)
      .map(([id, token]) => ({ id, token, name: typeof names[id] === "string" ? names[id] : "" }));
  } catch {
    return [];
  }
}

async function ensureApiBase() {
  if (apiBase()) return;
  try {
    await import("./config.js");
  } catch {
    // 文章页不另写脚本标签。这里补上 js/config.js 里的保存服务地址。读不到就保持未配置。
  }
}

function paragraph(doc, text) {
  const node = doc.createElement("p");
  node.textContent = text;
  return node;
}

function actionRow(doc) {
  const row = doc.createElement("div");
  row.className = "transfer-actions";
  return row;
}

function button(doc, id, text) {
  const node = doc.createElement("button");
  node.type = "button";
  node.className = "btn";
  node.id = id;
  node.textContent = text;
  return node;
}

function anchor(doc, href, text, id) {
  const node = doc.createElement("a");
  node.className = "btn";
  node.href = href;
  if (id) node.id = id;
  node.textContent = text;
  return node;
}

function message(doc, text, kind) {
  const node = doc.createElement("div");
  node.className = kind === "ok" ? "msg ok" : "msg";
  if (kind !== "ok") node.setAttribute("role", "alert");
  node.textContent = text;
  return node;
}

function loginHref(file) {
  return `../p.html?return=${encodeURIComponent(`essays/${file}`)}`;
}

function savedHref(pageId, entryId) {
  const params = new URLSearchParams({ id: pageId, e: entryId });
  return `../p.html?${params.toString()}`;
}

function clearTransferFlag(loc) {
  let url;
  try {
    url = new URL(loc.href);
  } catch {
    return;
  }
  if (url.searchParams.get("transfer") !== "1") return;
  url.searchParams.delete("transfer");
  const live = typeof loc.assign === "function";
  if (live && typeof history !== "undefined" && typeof history.replaceState === "function") {
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    return;
  }
  loc.search = url.search;
  loc.href = url.toString();
}

export function mountEssayTransfer(doc = document, options = {}) {
  const main = doc.querySelector("main");
  if (!main || main.classList.contains("personal")) return null;
  const loc = options.location || doc.defaultView?.location || globalThis.location;
  if (!loc) return null;
  const file = catalogEssayFile(loc.pathname);
  if (!file) return null;
  const article = main.querySelector("article");
  const bar = article?.querySelector("#essay-export-actions");
  if (!article || !bar || bar.querySelector("#essay-transfer")) return null;

  const storage = options.storage || globalThis.localStorage;
  const client = options.api || api;
  const transfer = button(doc, "essay-transfer", "转存到自留文库");
  const word = bar.querySelector("#essay-export-docx");
  if (word?.parentNode) word.parentNode.insertBefore(transfer, word.nextSibling);
  else bar.append(transfer);

  const panel = doc.createElement("div");
  panel.id = "essay-transfer-panel";
  panel.className = "transfer-panel";
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "转存到自留文库");
  panel.hidden = true;
  bar.append(panel);

  let busy = false;

  function showLogin(text) {
    panel.hidden = false;
    panel.replaceChildren(
      paragraph(doc, text),
      anchor(doc, loginHref(file), "前往自留文库登录或创建", "essay-transfer-login"),
    );
  }

  function showDestination(libraries, entry) {
    panel.hidden = false;
    panel.replaceChildren();
    const intro = paragraph(doc, "");
    intro.id = "essay-transfer-destination";
    if (libraries.length === 1) {
      intro.textContent = `将转入文库「${libraries[0].name}」。转存的是本页已有的赏析：标题、来源，以及核心观点、叙述要点等栏目。不会另外抓取原文，也不会自动运行启明、辅星或北辰。请确认后再保存。`;
    } else {
      intro.textContent = "这台浏览器记住了多本文库。请选择要转入的一本。转存的是本页已有的赏析，不会另外抓取原文，也不会自动运行启明、辅星或北辰。";
    }
    panel.append(intro);
    if (libraries.length > 1) {
      const choices = doc.createElement("div");
      choices.className = "transfer-choices";
      choices.setAttribute("role", "radiogroup");
      choices.setAttribute("aria-label", "选择文库");
      for (const lib of libraries) {
        const label = doc.createElement("label");
        const input = doc.createElement("input");
        input.type = "radio";
        input.name = "transfer-library";
        input.value = lib.id;
        input.setAttribute("value", lib.id);
        label.append(input, doc.createTextNode(lib.name));
        choices.append(label);
      }
      panel.append(choices);
    }
    const row = actionRow(doc);
    const confirm = button(doc, "essay-transfer-confirm", "确认转存");
    const cancel = button(doc, "essay-transfer-cancel", "取消");
    const status = doc.createElement("div");
    status.className = "transfer-status";
    row.append(confirm, cancel);
    panel.append(row, status);
    cancel.addEventListener("click", () => {
      panel.hidden = true;
      panel.replaceChildren();
    });
    confirm.addEventListener("click", () => {
      let picked = libraries.length === 1 ? libraries[0] : null;
      if (!picked) {
        const inputs = [...panel.querySelectorAll('input[name="transfer-library"]')];
        const chosen = inputs.find((input) => input.checked || input.hasAttribute("checked"));
        const value = chosen ? chosen.value || chosen.getAttribute("value") : "";
        picked = libraries.find((lib) => lib.id === value) || null;
      }
      if (!picked) {
        status.replaceChildren(message(doc, "请先选择要转入的文库。"));
        return;
      }
      save(picked, entry, false);
    });
  }

  function askCopy(lib, entry, title) {
    panel.hidden = false;
    panel.replaceChildren();
    const text = paragraph(
      doc,
      `文库「${lib.name}」里已经有同题「${title}」。转存会另存一份，不会替换或删除原来的。`,
    );
    text.id = "essay-transfer-duplicate";
    const row = actionRow(doc);
    const copy = button(doc, "essay-transfer-copy", "另存一份");
    const cancel = button(doc, "essay-transfer-cancel", "取消");
    const status = doc.createElement("div");
    status.className = "transfer-status";
    row.append(copy, cancel);
    panel.append(text, row, status);
    cancel.addEventListener("click", () => {
      panel.hidden = true;
      panel.replaceChildren();
    });
    copy.addEventListener("click", () => {
      save(lib, entry, true);
    });
  }

  async function save(lib, entry, copy) {
    if (busy) return;
    busy = true;
    transfer.disabled = true;
    for (const node of panel.querySelectorAll("button")) node.disabled = true;
    const copying = panel.querySelector("#essay-transfer-copy");
    if (copying) copying.textContent = "正在转存…";
    const confirming = panel.querySelector("#essay-transfer-confirm");
    if (confirming) confirming.textContent = "正在转存…";
    try {
      let result;
      try {
        result = await client.getPage(lib.id, lib.token);
      } catch (error) {
        panel.append(message(doc, error?.message || SAVE_SERVICE_UNREACHABLE));
        return;
      }
      const page = result?.page;
      if (!page?.canEdit) {
        showLogin("这本文库目前不能编辑。请到自留文库登录，或在分享页输入正确的编辑密码，然后再回到本页完成转存。");
        return;
      }
      const title = entry.title.trim();
      const same = (page.entries || []).some((item) => String(item.title || "").trim() === title);
      if (same && !copy) {
        askCopy({ ...lib, name: page.name || lib.name }, entry, title);
        return;
      }
      let saved;
      try {
        saved = await client.createEntry(lib.id, lib.token, entry);
      } catch (error) {
        panel.append(message(doc, error?.message || "转存没有完成。"));
        return;
      }
      const entryId = saved?.entry?.id || "";
      panel.hidden = false;
      panel.replaceChildren(paragraph(doc, `已转入文库「${page.name || lib.name}」。可以在文库里继续修改。`));
      if (entryId) panel.append(anchor(doc, savedHref(lib.id, entryId), "打开这一则", "essay-transfer-open"));
    } finally {
      busy = false;
      transfer.disabled = false;
      for (const node of panel.querySelectorAll("button")) node.disabled = false;
      const copying = panel.querySelector("#essay-transfer-copy");
      if (copying && copying.textContent === "正在转存…") copying.textContent = "另存一份";
      const confirming = panel.querySelector("#essay-transfer-confirm");
      if (confirming && confirming.textContent === "正在转存…") confirming.textContent = "确认转存";
    }
  }

  async function openChooser() {
    if (busy) return;
    busy = true;
    transfer.disabled = true;
    panel.hidden = false;
    panel.replaceChildren(paragraph(doc, "正在查看这台浏览器记住的文库…"));
    try {
      const remembered = rememberedLibraries(storage);
      if (!remembered.length) {
        showLogin("这台浏览器还没有记住可以编辑的文库。请先登录已有文库，或创建一本新的，再回到本页完成转存。");
        return;
      }
      await ensureApiBase();
      if (!apiBase()) {
        panel.replaceChildren(message(doc, "自留文库的保存服务尚未配置。"));
        return;
      }
      let entry;
      try {
        entry = validateEntry(entryFromArticle(article, catalogPageUrl(loc)));
      } catch (error) {
        panel.replaceChildren(message(doc, error?.message || "这一则未能整理成可保存的赏析。"));
        return;
      }
      const editable = [];
      let network = false;
      let locked = 0;
      await Promise.all(remembered.map(async (lib) => {
        try {
          const result = await client.getPage(lib.id, lib.token);
          const page = result?.page;
          if (page?.canEdit) {
            editable.push({ ...lib, name: page.name || lib.name || "未命名文库" });
          } else locked += 1;
        } catch (error) {
          if (error instanceof ApiError && error.status === 0) network = true;
          else if (!error?.status) network = true;
        }
      }));
      editable.sort((a, b) => a.name.localeCompare(b.name, "zh") || a.id.localeCompare(b.id));
      if (!editable.length) {
        if (network && !locked) {
          panel.replaceChildren(message(doc, SAVE_SERVICE_UNREACHABLE));
          return;
        }
        showLogin("这台浏览器记住的文库目前不能编辑。请到自留文库登录，或在分享页输入正确的编辑密码，然后再回到本页完成转存。");
        return;
      }
      showDestination(editable, entry);
    } catch (error) {
      panel.replaceChildren(message(doc, error?.message || "转存没有完成。"));
    } finally {
      busy = false;
      transfer.disabled = false;
    }
  }

  transfer.addEventListener("click", () => {
    openChooser();
  });

  if (new URLSearchParams(String(loc.search || "")).get("transfer") === "1") {
    clearTransferFlag(loc);
    openChooser();
  }
  return transfer;
}
