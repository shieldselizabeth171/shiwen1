import { api, apiBase, ApiError, SAVE_SERVICE_UNREACHABLE } from "./api.js";
import { el } from "./dom.js";
import { preparedFetched, preparedUpload } from "./files.js";
import { applyAppreciation, emptyDraft, headingArrangement, textToDraft } from "./fields.js";
import {
  appreciationComplete,
  appreciationWaitCopy,
  APPRECIATE_UNSAVED,
  beichenChoiceHint,
  beichenOwnerHint,
  beichenPollInterval,
  beichenSourceText,
  beichenStartBlock,
  beichenTimeoutMs,
  beichenWaitEnded,
  BEICHEN_FAILED,
  BEICHEN_LONG_NOTICE,
  BEICHEN_NO_JOB,
  BEICHEN_OWNER_PENDING,
  BEICHEN_STILL_WAITING,
  buildPublishBundle,
  clearPendingBeichen,
  FUXING_CHOICE_HINT,
  isLongBeichenText,
  isOwnerLibrary,
  ownerJobAfterWait,
  pollBeichenJob,
  readPendingBeichen,
  writePendingBeichen,
  previousCatalogItem,
  publicEssayFile,
  publishRequestPayload,
  QIMING_CHOICE_HINT,
  readOwnerCatalogState,
  shouldAutoStartBeichen,
  waitedLabel,
  writeOwnerCatalogEntry,
} from "./owner-catalog.js";
import { essayReturnPath, essayTransferTarget } from "./transfer.js";
import { renderEntry } from "./render.js";
import { cleanName, PublicError, validateEntry } from "../worker/src/validate.js";

const STORE_KEY = "shiwen.personal.v1";
const REVEAL_PREFIX = "shiwen.reveal.";
const BOOT_ERROR_TEXT = "自留文库这一页没有完成加载。请刷新后再试。已打开过的文库仍留在这台浏览器里，没有被清掉。";
const OPTIONAL_UNAVAILABLE = "这一项附加功能暂时不可用。已打开过的文库仍留在这台浏览器里，没有被清掉。";
// 仓库里没有更早的文库键。若浏览器里还留着未加版本号的同形记录，并入现用键，且不覆盖已有条目。
const LEGACY_LIBRARY_KEYS = ["shiwen.personal"];

const OPTIONAL_MODULES = {
  export: () => import("./export-doc.js"),
  "local-ai": () => import("./local-ai.js"),
  ocr: () => import("./ocr.js"),
};

export async function loadOptional(name) {
  const hooks = globalThis.SHIWEN_OPTIONAL_LOADERS;
  if (hooks && typeof hooks[name] === "function") return hooks[name]();
  const load = OPTIONAL_MODULES[name];
  if (!load) throw new Error(OPTIONAL_UNAVAILABLE);
  return load();
}

const MAIN_FIELDS = [
  ["core", "核心观点", 5],
  ["points", "叙述要点", 6],
  ["quotes", "可背句", 5],
  ["writingTips", "写法提示", 4],
  ["howToUse", "这一则可以怎么用", 4],
  ["body", "正文", 12],
];
const DEEP_FIELDS = [
  ["split", "对口拆题"],
  ["paragraph", "素材入段"],
  ["era", "时代接口"],
  ["sentence", "可迁移的思辨句"],
  ["themes", "可用主题"],
  ["question", "今日一问"],
];

function readStore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return { tokens: data.tokens || {}, names: data.names || {} };
  } catch {
    return { tokens: {}, names: {} };
  }
}

function writeStore(data) {
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

function remember(id, name, token) {
  const data = readStore();
  if (name) data.names[id] = name;
  if (token) data.tokens[id] = token;
  writeStore(data);
}

function forget(id) {
  const data = readStore();
  delete data.names[id];
  delete data.tokens[id];
  writeStore(data);
  sessionStorage.removeItem(REVEAL_PREFIX + id);
}

function tokenFor(id) {
  return readStore().tokens[id] || "";
}

function stringRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && item) out[key] = item;
  }
  return out;
}

function legacyLibraryKeys(storage) {
  const found = [];
  for (const key of LEGACY_LIBRARY_KEYS) {
    try {
      if (storage.getItem(key)) found.push(key);
    } catch {
      /* 读不到旧键时跳过，不改现用记录。 */
    }
  }
  if (typeof storage.length !== "number" || typeof storage.key !== "function") return found;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || key === STORE_KEY || found.includes(key)) continue;
    if (key.startsWith("shiwen.personal.")) found.push(key);
  }
  return found;
}

function migrateLegacyLibraries() {
  try {
    const current = readStore();
    let changed = false;
    for (const key of legacyLibraryKeys(localStorage)) {
      let data;
      try {
        data = JSON.parse(localStorage.getItem(key) || "");
      } catch {
        continue;
      }
      const names = stringRecord(data && data.names);
      const tokens = stringRecord(data && data.tokens);
      for (const [id, name] of Object.entries(names)) {
        if (!current.names[id]) {
          current.names[id] = name;
          changed = true;
        }
      }
      for (const [id, token] of Object.entries(tokens)) {
        if (!current.tokens[id]) {
          current.tokens[id] = token;
          changed = true;
        }
      }
    }
    if (changed) writeStore(current);
  } catch {
    /* 迁移失败时保留现有的 shiwen.personal.v1，不写成空记录。 */
  }
}

function rememberedLibrarySection() {
  const known = Object.entries(readStore().names);
  if (!known.length) return null;
  const list = el("ol");
  const safeReturn = essayReturnPath(new URLSearchParams(location.search).get("return"));
  for (const [id, title] of known) {
    const href = `p.html?id=${encodeURIComponent(id)}${safeReturn ? `&return=${encodeURIComponent(safeReturn)}` : ""}`;
    list.append(el("li", {}, [el("a", { href, text: title })]));
  }
  return el("section", { class: "issue", id: "remembered-libraries" }, [
    el("h2", { text: "本浏览器中已打开过的文库" }),
    list,
  ]);
}

function appendRemembered(main) {
  if (!main || typeof main.querySelector !== "function") return;
  const existing = main.querySelector("#remembered-libraries");
  if (existing) existing.remove();
  const section = rememberedLibrarySection();
  if (section) main.append(section);
}

function pageHref(id, entryId) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("id", id);
  if (entryId) url.searchParams.set("e", entryId);
  return url.toString();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el("textarea", { value: text });
    area.style.position = "fixed";
    area.style.left = "-999px";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function message(text, kind = "bad", alert = true) {
  const attrs = { class: kind === "ok" ? "msg ok" : "msg", text };
  if (alert) attrs.role = "alert";
  return el("div", attrs);
}

function homeHint() {
  return el("p", { class: "step-hint" }, [
    "可点击左上角「时文细读站」，或右上角「目录」，",
    el("a", { href: "index.html", text: "返回首页" }),
    "。",
  ]);
}

function transferReturnNotice(kind) {
  const back = essayTransferTarget(location.search);
  if (!back) return null;
  const text = kind === "library"
    ? "要完成转存，请回到刚才的公开赏析，确认后再保存。本页不会自动写入，也不会自动运行启明、辅星或北辰。"
    : "登录或创建可以编辑的文库之后，会回到刚才的公开赏析。转存要你再确认一次，不会自动写入，也不会自动运行启明、辅星或北辰。";
  return el("div", { class: "notice", id: "transfer-return" }, [
    el("p", { text }),
    el("p", {}, [el("a", { href: back, id: "transfer-return-link", text: "回到公开赏析" })]),
  ]);
}

function afterLibraryAuth(id) {
  const back = essayTransferTarget(location.search);
  location.href = back || pageHref(id);
}

function field(label, control) {
  return el("label", { class: "field" }, [el("span", { text: label }), control]);
}

function textInput(name, value = "") {
  return el("input", { type: "text", name, value, autocomplete: "off" });
}

function area(name, value = "", rows = 4) {
  return el("textarea", { name, value, rows: String(rows) });
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = label;
}

let appreciateWaitTimer = 0;

function stopAppreciateWait() {
  if (!appreciateWaitTimer) return;
  clearInterval(appreciateWaitTimer);
  appreciateWaitTimer = 0;
}

function waitOrigin(value) {
  const started = Number(value);
  if (!Number.isFinite(started) || started <= 0) return Date.now();
  return started;
}

function mountAppreciateWait(host, { id, summary, usual, extra, startedAt }) {
  stopAppreciateWait();
  const box = el("div", { class: "appreciate-wait", id, "aria-busy": "true" });
  const summaryNode = el("p", { class: "appreciate-wait-summary", role: "status", text: summary });
  const usualNode = el("p", { class: "hint appreciate-wait-usual", text: usual });
  const elapsedText = el("span", { class: "appreciate-wait-elapsed-text" });
  const elapsedNode = el("p", { class: "appreciate-wait-elapsed" }, [
    el("span", { class: "appreciate-wait-mark", "aria-hidden": "true" }),
    elapsedText,
  ]);
  const observedNode = el("p", { class: "hint appreciate-wait-observed", role: "status", hidden: true });
  const extraNode = extra ? el("p", { class: "hint appreciate-wait-extra", text: extra }) : null;
  box.append(summaryNode, usualNode, elapsedNode);
  if (extraNode) box.append(extraNode);
  box.append(observedNode);
  const origin = waitOrigin(startedAt);
  const tick = () => {
    elapsedText.textContent = `${waitedLabel(Date.now() - origin)}。`;
  };
  tick();
  appreciateWaitTimer = setInterval(tick, 1000);
  if (typeof appreciateWaitTimer.unref === "function") appreciateWaitTimer.unref();
  host.replaceChildren(box);
  return {
    startedAt: origin,
    setSummary(text) {
      summaryNode.textContent = text;
    },
    setObserved(text) {
      const next = String(text || "");
      if (!next) {
        observedNode.hidden = true;
        observedNode.textContent = "";
        return;
      }
      if (!observedNode.hidden && observedNode.textContent === next) return;
      observedNode.hidden = false;
      observedNode.textContent = next;
    },
  };
}

function showEngineWait(host, id, engine, phase, extra, startedAt, text = "", mode = "grok") {
  const copy = appreciationWaitCopy(engine, phase, text, mode);
  return mountAppreciateWait(host, {
    id,
    summary: copy.summary,
    usual: copy.usual,
    extra,
    startedAt,
  });
}

function beichenPollOptions(onStatus, startedAt, { once = false, text = "" } = {}) {
  const options = {
    intervalMs: beichenPollInterval(),
    timeoutMs: once ? 0 : beichenTimeoutMs(text),
    onStatus,
  };
  const origin = Number(startedAt);
  if (Number.isFinite(origin) && origin > 0) options.startedAt = origin;
  return options;
}

function entryActionBar(saveLabel, cancelHref) {
  const save = el("button", { class: "btn btn-primary entry-save", type: "submit", text: saveLabel });
  const bar = el("div", { class: "actions entry-actions" }, [
    save,
    el("a", { class: "btn btn-quiet", href: cancelHref, text: "取消" }),
  ]);
  return { bar, save };
}

function scrollBelowNav(node) {
  if (typeof window.scrollTo !== "function" || typeof node.getBoundingClientRect !== "function") {
    if (typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
    return;
  }
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  const nav = document.querySelector(".site-nav");
  const navHeight = nav ? nav.getBoundingClientRect().height : 0;
  const top = node.getBoundingClientRect().top + (window.scrollY || 0) - navHeight - 16;
  window.scrollTo(0, Math.max(0, top));
  root.style.scrollBehavior = previous;
}

function reveal(node) {
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  node.scrollIntoView({ block: "center" });
  root.style.scrollBehavior = previous;
}

function homeIntro() {
  return el("header", { class: "hero" }, [
    el("h1", { text: "自留文库" }),
    el("p", {
      class: "lead",
      text: "公开目录中的赏析不受影响。所写内容只出现在创建者的文库中。他人通过分享链接只能阅读，不能修改。换用其他浏览器时，可登录已有文库，也可另行创建一个。",
    }),
  ]);
}

async function renderHome(main) {
  document.title = "自留文库 · 时文细读站";
  if (!apiBase()) {
    const unconfigured = [
      el("header", { class: "hero" }, [el("h1", { text: "自留文库" })]),
      el("div", {
        class: "notice",
        text: "自留文库的保存服务尚未配置。请管理员按仓库说明接上免费的保存服务，并把地址写进网站配置。配置完成前，无法登录已有文库，也无法创建可分享的文库。",
      }),
    ];
    const pending = transferReturnNotice("home");
    if (pending) unconfigured.push(pending);
    main.replaceChildren(...unconfigured);
    appendRemembered(main);
    main.append(homeHint());
    return;
  }
  // 先画出标题和等待说明，再等健康检查。检查在部分网络上会挂起，不能先清空正文再干等。
  const waiting = el("p", {
    class: "step-hint",
    id: "save-service-status",
    role: "status",
    text: "正在连接保存服务…",
  });
  main.replaceChildren(homeIntro(), waiting);
  appendRemembered(main);
  let online = true;
  try {
    await api.health();
  } catch {
    online = false;
  }
  waiting.remove();
  if (!online) {
    main.append(message(SAVE_SERVICE_UNREACHABLE));
    const pending = transferReturnNotice("home");
    if (pending) main.append(pending);
    appendRemembered(main);
    main.append(homeHint());
    return;
  }

  const loginStatus = el("div");
  const loginNameInput = textInput("name");
  loginNameInput.id = "login-name";
  loginNameInput.maxLength = 40;
  loginNameInput.placeholder = "请填写文库当前的名称";
  const loginPasswordInput = el("input", {
    type: "password",
    name: "password",
    autocomplete: "current-password",
  });
  loginPasswordInput.id = "login-password";
  loginPasswordInput.maxLength = 40;
  const loginButton = el("button", { class: "btn btn-primary", type: "submit", id: "login-page", text: "登录" });
  const loginForm = el("form", { class: "panel", id: "login-form", role: "tabpanel" }, [
    el("h2", { id: "login-heading", text: "登录已有文库" }),
    el("p", {
      class: "hint",
      text: "请填写该文库当前的名称和编辑密码。名称与密码须同时正确。若曾经修改过名称，请填写修改后的名称。系统生成的旧版长密钥不能作为登录密码；打开分享链接后，仍可选择「我是创建者，在此设备上继续编辑」，输入该密钥以恢复编辑。",
    }),
    field("文库名称", loginNameInput),
    field("编辑密码", loginPasswordInput),
    el("div", { class: "actions" }, [loginButton]),
    loginStatus,
  ]);
  loginForm.setAttribute("aria-labelledby", "login-heading");
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginStatus.replaceChildren();
    const pageName = loginNameInput.value.trim();
    const pagePassword = loginPasswordInput.value.trim();
    setBusy(loginButton, true, "正在登录…");
    try {
      const loggedIn = await api.loginPage(pageName, pagePassword);
      remember(loggedIn.id, loggedIn.name, pagePassword);
      afterLibraryAuth(loggedIn.id);
    } catch (error) {
      loginStatus.append(message(error.message || "文库名称或编辑密码不正确。"));
      reveal(loginStatus);
      setBusy(loginButton, false, "登录");
    }
  });

  const createStatus = el("div");
  const name = textInput("name");
  name.id = "page-name";
  name.maxLength = 40;
  name.required = true;
  name.placeholder = "例如：小满的时文笔记";
  const password = el("input", { type: "password", name: "password", autocomplete: "new-password" });
  password.id = "page-password";
  password.maxLength = 40;
  password.required = true;
  const button = el("button", { class: "btn btn-primary", type: "submit", id: "create-page", text: "创建页面" });
  const form = el("form", { class: "panel", id: "create-form", role: "tabpanel" }, [
    el("h2", { id: "create-heading", text: "创建新文库" }),
    field("页面名称", name),
    field("编辑密码", password),
    el("p", {
      class: "hint key-soon",
      text: "请自行设置编辑密码，至少 6 个字符。请勿使用过于简单的密码，例如纯数字或与页面名称相同。此密码不可与他人重复。分享链接中不包含密码。已有文库的人仍可再创建一个。",
    }),
    el("div", { class: "actions" }, [button]),
    createStatus,
  ]);
  form.setAttribute("aria-labelledby", "create-heading");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    createStatus.replaceChildren();
    let pageName = "";
    const pagePassword = password.value.trim();
    try {
      pageName = cleanName(name.value);
    } catch (error) {
      createStatus.append(message(error.message));
      reveal(createStatus);
      return;
    }
    if ([...pagePassword].length < 6) {
      createStatus.append(message("编辑密码至少需要 6 个字符。"));
      reveal(createStatus);
      return;
    }
    setBusy(button, true, "正在创建…");
    try {
      const created = await api.createPage(pageName, pagePassword);
      remember(created.id, created.name, pagePassword);
      afterLibraryAuth(created.id);
    } catch (error) {
      createStatus.append(message(error.message || "创建未成功。"));
      reveal(createStatus);
      setBusy(button, false, "创建页面");
    }
  });

  const loginTab = el("button", { type: "button", role: "tab", id: "tab-login", text: "登录已有文库" });
  const createTab = el("button", { type: "button", role: "tab", id: "tab-create", text: "创建新文库" });
  loginTab.setAttribute("aria-controls", "login-form");
  createTab.setAttribute("aria-controls", "create-form");
  function selectHome(which) {
    const loginOn = which === "login";
    loginTab.setAttribute("aria-selected", loginOn ? "true" : "false");
    createTab.setAttribute("aria-selected", loginOn ? "false" : "true");
    loginForm.hidden = !loginOn;
    form.hidden = loginOn;
  }
  loginTab.addEventListener("click", () => {
    selectHome("login");
    loginNameInput.focus();
  });
  createTab.addEventListener("click", () => {
    selectHome("create");
    name.focus();
  });
  selectHome("login");
  const tabs = el("div", { class: "method-tabs home-tabs", role: "tablist", "aria-label": "登录或创建文库" }, [
    loginTab,
    createTab,
  ]);
  const pending = transferReturnNotice("home");
  if (pending) main.append(pending);
  main.append(tabs, loginForm, form, homeHint());
  appendRemembered(main);
}

function ownerBar(page, token) {
  const bar = el("div", { class: "owner-bar" });
  if (page.canEdit) {
    bar.append(el("a", { class: "btn btn-primary", id: "add-entry", href: `p.html?id=${encodeURIComponent(page.id)}&new=1`, text: "添加一则赏析" }));
    const rename = textInput("rename", page.name);
    const renameButton = el("button", { class: "btn btn-quiet", type: "submit", text: "修改名称" });
    const renameStatus = el("div");
    const form = el("form", { class: "rename" }, [rename, renameButton, renameStatus]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      renameStatus.replaceChildren();
      try {
        const name = cleanName(rename.value);
        await api.renamePage(page.id, token, name);
        remember(page.id, name, token);
        location.reload();
      } catch (error) {
        renameStatus.append(message(error.message));
      }
    });
    bar.append(form);
  } else {
    bar.append(el("p", { id: "read-only-note", class: "hint", text: "当前为分享页面，仅供阅读。只有创建者可以添加、修改或删除。" }));
    const details = el("details", {}, [
      el("summary", { text: "我是创建者，在此设备上继续编辑" }),
    ]);
    const input = el("input", { type: "password", name: "key", autocomplete: "current-password" });
    input.id = "restore-key";
    input.placeholder = "请输入创建时设置的密码，此前的长密钥仍可使用";
    const button = el("button", { class: "btn btn-quiet", type: "submit", id: "restore-button", text: "恢复编辑" });
    const status = el("div");
    const form = el("form", {}, [field("编辑密码", input), button, status]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      status.replaceChildren();
      const key = input.value.trim();
      if (!key) {
        status.append(message("请先填写编辑密码。"));
        return;
      }
      setBusy(button, true, "正在验证…");
      try {
        const result = await api.getPage(page.id, key);
        if (!result.page.canEdit) {
          status.append(message("密码不正确，页面未作修改。"));
          setBusy(button, false, "恢复编辑");
          return;
        }
        remember(page.id, result.page.name, key);
        location.reload();
      } catch (error) {
        status.append(message(error.message));
        setBusy(button, false, "恢复编辑");
      }
    });
    details.append(form);
    bar.append(details);
  }
  return bar;
}

async function exportBarFor(entries, baseName, idPrefix, hint) {
  try {
    const { blocksFromEntries, createExportBar } = await loadOptional("export");
    return createExportBar(document, {
      idPrefix,
      baseName,
      hint,
      getBlocks: () => blocksFromEntries(entries),
    });
  } catch {
    return el("p", {
      class: "hint",
      id: `${idPrefix}-unavailable`,
      text: "导出暂时不可用。文库内容仍在，本浏览器里已打开过的文库也没有被清掉。",
    });
  }
}

function shareButton(id, entryId, { identify = true } = {}) {
  const attrs = {
    class: "btn btn-quiet",
    type: "button",
    text: entryId ? "复制本则链接" : "复制分享链接",
  };
  if (identify) attrs.id = "share-link";
  const button = el("button", attrs);
  button.addEventListener("click", async () => {
    const ok = await copyText(pageHref(id, entryId));
    button.textContent = ok ? "已复制" : "复制未成功，请手动复制地址栏中的链接";
  });
  return button;
}

function keyReveal(pageId) {
  const token = sessionStorage.getItem(REVEAL_PREFIX + pageId);
  if (!token) return null;
  const box = el("div", { class: "notice key-reveal", id: "key-reveal" });
  box.append(
    el("p", {
      class: "key-alert",
      text: "请立即抄录或截图保存此密钥。",
    }),
    el("p", {
      text: "编辑密钥仅在此处完整显示一次。本浏览器已保存该密钥；更换浏览器或清除网站数据后，须凭抄录或截图中的密钥继续修改。分享链接中不包含此密钥。",
    }),
    el("p", { class: "token", id: "edit-token", text: token }),
  );
  const copy = el("button", { class: "btn btn-quiet", type: "button", text: "复制密钥" });
  copy.addEventListener("click", async () => {
    const ok = await copyText(token);
    copy.textContent = ok ? "已复制" : "复制未成功，请手动抄录上方密钥";
  });
  const done = el("button", { class: "btn btn-primary", type: "button", text: "我已抄录或截图保存" });
  done.addEventListener("click", () => {
    sessionStorage.removeItem(REVEAL_PREFIX + pageId);
    box.remove();
  });
  box.append(el("div", { class: "actions" }, [copy, done]));
  return box;
}

function entryList(page) {
  if (!page.entries.length) {
    return el("p", { text: page.canEdit ? "尚未添加赏析。请点击上方「添加一则赏析」撰写第一则。" : "本页尚未添加赏析。" });
  }
  const list = el("ol");
  for (const entry of page.entries) {
    list.append(
      el("li", {}, [
        el("a", {
          href: `p.html?id=${encodeURIComponent(page.id)}&e=${encodeURIComponent(entry.id)}`,
          text: entry.title || "未命名",
        }),
      ]),
    );
  }
  return el("section", { class: "issue", id: "entry-list" }, [el("h2", { text: "本页赏析" }), list]);
}

function deletePageBox(page, token) {
  const details = el("details", { class: "danger-zone" });
  details.append(el("summary", { text: "删除整个页面" }));
  const input = textInput("confirm");
  input.placeholder = "请输入页面名称以确认";
  const status = el("div");
  const button = el("button", { class: "btn btn-danger", type: "submit", text: "删除此页面" });
  const form = el("form", {}, [
    el("p", { class: "hint", text: "删除后，分享链接将失效，其中的赏析无法恢复。" }),
    field("再次输入页面名称", input),
    button,
    status,
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.replaceChildren();
    if (input.value.trim() !== page.name) {
      status.append(message("页面名称不一致，未执行删除。"));
      return;
    }
    setBusy(button, true, "正在删除…");
    try {
      await api.deletePage(page.id, token);
      forget(page.id);
      location.href = "p.html";
    } catch (error) {
      status.append(message(error.message));
      setBusy(button, false, "删除此页面");
    }
  });
  details.append(form);
  return details;
}

function readForm(form) {
  const data = {
    title: form.querySelector("[name=title]").value,
    badge: form.querySelector("[name=badge]").value,
    compiledAt: form.querySelector("[name=compiledAt]").value,
    groupLabel: form.querySelector("[name=groupLabel]").value,
    source: {
      media: form.querySelector("[name=media]").value,
      date: form.querySelector("[name=sourceDate]").value,
      author: form.querySelector("[name=author]").value,
      url: form.querySelector("[name=sourceUrl]").value,
      note: form.querySelector("[name=note]").value,
    },
    deep: {},
  };
  for (const [key] of MAIN_FIELDS) data[key] = form.querySelector(`[name=${key}]`).value;
  for (const [key] of DEEP_FIELDS) data.deep[key] = form.querySelector(`[name=deep_${key}]`).value;
  return data;
}

function editorForm(draft) {
  const badge = el("select", { name: "badge" }, [
    el("option", { value: "own", text: "手写录入" }),
    el("option", { value: "upload", text: "文档导入" }),
    el("option", { value: "url", text: "已读原文" }),
    el("option", { value: "partial", text: "暂按摘录" }),
    el("option", { value: "full", text: "已读原文（自行标注）" }),
  ]);
  badge.value = draft.badge || "own";
  const form = el("form", { id: "entry-form", class: "panel" });
  form.append(
    field("标题", textInput("title", draft.title)),
    field("标记", badge),
    el("div", { class: "grid-2" }, [
      field("来源媒体", textInput("media", draft.source.media)),
      field("来源日期", textInput("sourceDate", draft.source.date)),
      field("作者", textInput("author", draft.source.author)),
      field("原文链接", textInput("sourceUrl", draft.source.url)),
    ]),
    field("来源备注", area("note", draft.source.note, 2)),
    el("div", { class: "grid-2" }, [
      field("整理日期", textInput("compiledAt", draft.compiledAt)),
      field("组别（可选）", textInput("groupLabel", draft.groupLabel)),
    ]),
  );
  for (const [key, label, rows] of MAIN_FIELDS) form.append(field(label, area(key, draft[key], rows)));
  const deep = el("div", { class: "deep-fields" });
  for (const [key, label] of DEEP_FIELDS) deep.append(field(label, area(`deep_${key}`, draft.deep[key] || "", 3)));
  form.append(el("details", {}, [el("summary", { text: "写作上怎么用（可选）" }), deep]));
  const title = form.querySelector("[name=title]");
  title.id = "entry-title";
  form.querySelector("[name=body]").id = "entry-body";
  return form;
}

function applyDraft(form, draft) {
  form.querySelector("[name=title]").value = draft.title || "";
  form.querySelector("[name=badge]").value = draft.badge || "own";
  form.querySelector("[name=media]").value = draft.source?.media || "";
  form.querySelector("[name=sourceDate]").value = draft.source?.date || "";
  form.querySelector("[name=author]").value = draft.source?.author || "";
  form.querySelector("[name=sourceUrl]").value = draft.source?.url || "";
  form.querySelector("[name=note]").value = draft.source?.note || "";
  form.querySelector("[name=compiledAt]").value = draft.compiledAt || "";
  form.querySelector("[name=groupLabel]").value = draft.groupLabel || "";
  for (const [key] of MAIN_FIELDS) form.querySelector(`[name=${key}]`).value = draft[key] || "";
  for (const [key] of DEEP_FIELDS) form.querySelector(`[name=deep_${key}]`).value = draft.deep?.[key] || "";
  const hasDeep = DEEP_FIELDS.some(([key]) => String(draft.deep?.[key] || "").trim());
  const details = form.querySelector("details");
  if (details && hasDeep) details.open = true;
}

async function renderEditor(main, page, token, existing) {
  const status = el("div", { id: "form-error" });
  const preview = el("div", { id: "preview" });
  const form = editorForm(
    existing || {
      title: "",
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
      deep: {},
    },
  );
  if (!form.querySelector("[name=compiledAt]").value) {
    form.querySelector("[name=compiledAt]").value = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
  const editorLongNotice = !existing && isOwnerLibrary(page.id)
    ? el("p", { class: "hint", id: "editor-beichen-long-notice", hidden: true, text: BEICHEN_LONG_NOTICE })
    : null;
  if (editorLongNotice) {
    const bodyField = form.querySelector("#entry-body");
    const wrap = bodyField && bodyField.parentElement;
    if (wrap && wrap.parentElement) wrap.parentElement.insertBefore(editorLongNotice, wrap.nextSibling);
  }
  function syncEditorLongNotice() {
    if (!editorLongNotice) return;
    const body = form.querySelector("[name=body]");
    editorLongNotice.hidden = !isLongBeichenText(body ? body.value : "");
  }
  const refresh = () => {
    preview.replaceChildren(renderEntry(readForm(form)));
    syncEditorLongNotice();
  };
  form.addEventListener("input", refresh);
  const saveLabel = existing ? "保存修改" : "保存到本页";
  const cancelHref = `p.html?id=${encodeURIComponent(page.id)}`;
  const topActions = entryActionBar(saveLabel, cancelHref);
  const bottomActions = entryActionBar(saveLabel, cancelHref);
  topActions.bar.classList.add("actions-top");
  bottomActions.save.id = "save-entry";
  const topStatus = el("div", { id: "form-error-top" });
  function clearFormMessage() {
    topStatus.replaceChildren();
    status.replaceChildren();
  }
  function showFormMessage(text) {
    topStatus.replaceChildren(message(text, "bad", false));
    status.replaceChildren(message(text));
  }
  function setSaveBusy(busy, label) {
    for (const button of form.querySelectorAll(".entry-save")) setBusy(button, busy, label);
  }
  form.append(
    el("p", { class: "hint", text: "请只保存您有权使用的文字。公开目录不转载原文；自留文库的内容由创建者自行负责。" }),
    bottomActions.bar,
    status,
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormMessage();
    let entry;
    try {
      entry = validateEntry(readForm(form));
    } catch (error) {
      showFormMessage(error instanceof PublicError ? error.message : "本则内容尚不完整。");
      return;
    }
    setSaveBusy(true, "正在保存…");
    try {
      const saved = existing
        ? await api.updateEntry(page.id, token, existing.id, entry)
        : await api.createEntry(page.id, token, entry);
      const stored = { ...entry, id: saved.entry && saved.entry.id };
      if (shouldAutoStartBeichen({ pageId: page.id, entry: stored, firstSave: !existing, canEdit: Boolean(page.canEdit) })) {
        await startOwnerBeichen(page, token, stored);
      }
      location.href = pageHref(page.id, saved.entry.id);
    } catch (error) {
      showFormMessage(error.message || "保存未成功。");
      setSaveBusy(false, saveLabel);
    }
  });

  const draftNote = el("div", { id: "draft-note" });
  form.prepend(draftNote, topActions.bar, topStatus);
  const composer = el("div", { id: "composer" }, [form]);
  if (!existing) composer.hidden = true;

  function showDraft(draft, note) {
    applyDraft(form, draft);
    composer.hidden = false;
    preview.hidden = false;
    main.querySelector("#preview-heading").hidden = false;
    draftNote.replaceChildren(message(note, "ok"));
    clearFormMessage();
    refresh();
    form.querySelector("[name=title]").focus({ preventScroll: true });
    scrollBelowNav(draftNote);
  }

  const previewHeading = el("h2", { text: "预览", id: "preview-heading" });
  if (!existing) {
    previewHeading.hidden = true;
    preview.hidden = true;
  }
  main.append(composer, previewHeading, preview);
  refresh();

  if (existing) return { showDraft };

  let localAi = null;
  try {
    localAi = await loadOptional("local-ai");
  } catch {
    localAi = null;
  }
  const localMissing = "辅星暂时不可用。可以改用启明、北辰，或按小标题整理。已打开过的文库没有被清掉。";

  let article = null;
  const readSummary = el("p", { class: "hint", id: "read-summary" });
  const readyStatus = el("div", { id: "appreciate-status" });
  const autoButton = el("button", { class: "btn btn-primary", type: "button", id: "auto-appreciate", text: "启明" });
  const grokButton = el("button", { class: "btn btn-primary", type: "button", id: "grok-appreciate", text: "北辰" });
  const localButton = el("button", { class: "btn btn-primary", type: "button", id: "local-appreciate", text: "辅星" });
  const manualButton = el("button", { class: "btn btn-quiet", type: "button", id: "arrange-manual", text: "按小标题整理" });
  const grokHint = el("p", {
    class: "hint",
    id: "grok-hint",
    text: "北辰尚未配置。管理员尚未在保存服务中设置云端模型接口或兜底 webhook，目前无法将赏析回传到网页。请先使用启明或辅星，或按小标题整理。",
  });
  grokButton.disabled = true;
  const savedLocal = localAi
    ? localAi.readLocalAiSettings(localStorage)
    : { baseUrl: "http://127.0.0.1:11434/v1", model: "", apiKey: "" };
  const localBase = el("input", {
    type: "url",
    id: "local-base",
    name: "shiwen-local-base",
    value: savedLocal.baseUrl,
    autocomplete: "off",
  });
  const localModel = el("input", {
    type: "text",
    id: "local-model",
    name: "shiwen-local-model",
    value: savedLocal.model,
    placeholder: "例如 qwen2.5:7b",
    autocomplete: "off",
  });
  const localKey = el("input", {
    type: "password",
    id: "local-key",
    name: "shiwen-local-key",
    value: savedLocal.apiKey,
    placeholder: "没有密钥就留空",
    autocomplete: "off",
  });
  const localStatus = el("div", { id: "local-status" });
  const localReply = area("localReply", "", 8);
  localReply.id = "local-reply";
  localReply.placeholder = "把模型的完整回复贴在这里。可以是 JSON，也可以按「核心观点」「叙述要点」这样的小标题分段。";
  const localCopy = el("button", { class: "btn btn-quiet", type: "button", id: "local-copy", text: "复制提示词" });
  const localApply = el("button", { class: "btn btn-primary", type: "button", id: "local-apply", text: "填入回复" });
  function currentLocalSettings() {
    const settings = {
      baseUrl: localBase.value.trim(),
      model: localModel.value.trim(),
      apiKey: localKey.value,
    };
    if (!localAi) return settings;
    return localAi.writeLocalAiSettings(localStorage, settings);
  }
  for (const input of [localBase, localModel, localKey]) input.addEventListener("change", currentLocalSettings);
  const ready = el("div", { id: "read-ready", hidden: true }, [
    el("h3", { text: "文章已读取" }),
    readSummary,
    el("div", { class: "ai-choices" }, [
      el("div", { class: "ai-choice" }, [
        autoButton,
        el("p", {
          class: "hint",
          id: "qiming-choice-hint",
          text: QIMING_CHOICE_HINT,
        }),
      ]),
      el("div", { class: "ai-choice" }, [
        grokButton,
        grokHint,
        el("p", { class: "hint", id: "beichen-long-notice", hidden: true, text: BEICHEN_LONG_NOTICE }),
      ]),
      el("div", { class: "ai-choice" }, [
        localButton,
        el("p", {
          class: "hint",
          id: "local-choice-hint",
          text: FUXING_CHOICE_HINT,
        }),
      ]),
    ]),
    el("div", { id: "local-settings", hidden: true }, [
      el("p", {
        class: "hint",
        text: "辅星用你自己电脑上的模型来写。地址和密钥只留在这台浏览器里，不发给保存服务，也不占用北辰。接口地址已经填好一个常用地址，模型名需要你自己填。连不上就用下面的复制提示词。",
      }),
      el("p", {
        class: "hint",
        id: "local-device-hint",
        text: localAi ? localAi.localDeviceHint(localAi.isHandheld()) : localMissing,
      }),
      field("接口地址", localBase),
      field("模型名称", localModel),
      field("密钥（可选）", localKey),
      el("p", { class: "hint local-fallback-title", text: "如果连不上" }),
      el("p", {
        class: "hint",
        text: "复制提示词到本机模型里，生成后把完整回复贴回来。这样不需要网页直接连上辅星。",
      }),
      el("div", { class: "actions" }, [localCopy, localApply]),
      localReply,
      localStatus,
      el("p", {
        class: "tech-note",
        text: "常用地址是 http://127.0.0.1:11434/v1（Ollama）或 http://127.0.0.1:1234/v1（LM Studio），可以改成你自己的。本站是 https 时，浏览器可能拦住以 http 开头的本机地址，或要求本机允许跨域和专用网络。手机和平板通常连不到电脑。端口和模型名要和本机一致。",
      }),
    ]),
    el("div", { class: "actions" }, [manualButton]),
    readyStatus,
  ]);
  let grokReady = false;
  let beichenMode = "grok";
  function syncChoiceLength() {
    const notice = document.querySelector("#beichen-long-notice");
    if (notice) notice.hidden = beichenMode === "api" || !(article && isLongBeichenText(article.text));
    if (grokReady) grokHint.textContent = beichenChoiceHint(article ? article.text : "", beichenMode);
  }
  api.health().then((data) => {
    if (data && data.grok) {
      grokReady = true;
      beichenMode = data.beichenMode === "api" ? "api" : "grok";
      syncChoiceLength();
      if (grokButton.textContent === "北辰") grokButton.disabled = false;
    }
  }).catch(() => {});

  function stage(text, extras) {
    article = { text: String(text || "").trim(), extras };
    const found = headingArrangement(article.text);
    if (found.auto) {
      ready.hidden = true;
      showDraft(
        textToDraft(article.text, article.extras),
        `已识别小标题：${found.labels.join("、")}。请核对后保存。`,
      );
      return true;
    }
    composer.hidden = true;
    preview.hidden = true;
    main.querySelector("#preview-heading").hidden = true;
    draftNote.replaceChildren();
    status.replaceChildren();
    const count = [...article.text].length;
    const title = extras.title ? `标题暂记为「${extras.title}」。` : "";
    readSummary.textContent = `已读取约 ${count} 字。${title}请选择下方一种整理方式。`;
    syncChoiceLength();
    ready.hidden = false;
    readyStatus.replaceChildren();
    scrollBelowNav(ready);
    return false;
  }

  function runManual() {
    if (!article) return;
    readyStatus.replaceChildren();
    showDraft(
      textToDraft(article.text, article.extras),
      "已按文中小标题整理。若无此类小标题，原文将保留在「正文」中。可继续修改后再保存。",
    );
  }

  function setChoiceBusy(busy) {
    autoButton.disabled = busy;
    manualButton.disabled = busy;
    localButton.disabled = busy;
    localApply.disabled = busy;
    if (grokReady) grokButton.disabled = busy;
  }

  function localContext() {
    return {
      handheld: localAi ? localAi.isHandheld() : false,
      securePage: location.protocol === "https:",
    };
  }

  function localSettingsPanel() {
    return document.querySelector("#local-settings");
  }

  function showLocalSettings() {
    const panel = localSettingsPanel();
    if (!panel) return;
    panel.hidden = false;
    scrollBelowNav(panel);
  }

  function hideLocalSettings() {
    const panel = localSettingsPanel();
    if (panel) panel.hidden = true;
  }

  async function runLocal() {
    if (!article) return;
    showLocalSettings();
    localStatus.replaceChildren();
    readyStatus.replaceChildren();
    if ([...article.text].length < 80) {
      localStatus.append(message("这篇文章太短，无法生成赏析。请更换一篇完整文章，或改为按小标题整理。"));
      return;
    }
    if (!localAi) {
      localStatus.append(message(localMissing));
      return;
    }
    const settings = currentLocalSettings();
    setChoiceBusy(true);
    setBusy(localButton, true, "正在请辅星撰写…");
    showEngineWait(localStatus, "local-appreciate-wait", "local", "started", APPRECIATE_UNSAVED);
    try {
      const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
      const parsed = await localAi.callLocalModel(settings, article.text, titleHint, localContext());
      showAppreciation(parsed.draft, localAi.localResultNote(parsed.via));
      localStatus.replaceChildren();
    } catch (error) {
      stopAppreciateWait();
      localStatus.replaceChildren(message(error.message || "辅星没有写完。仍可复制提示词，或按小标题整理。"));
      if (error.kind === "connect") localReply.focus();
    } finally {
      stopAppreciateWait();
      setBusy(localButton, false, "辅星");
      setChoiceBusy(false);
    }
  }

  function applyLocalReply() {
    if (!article) return;
    localStatus.replaceChildren();
    if (!localAi) {
      localStatus.append(message(localMissing));
      return;
    }
    try {
      const parsed = localAi.parseLocalReply(localReply.value);
      showAppreciation(parsed.draft, localAi.localResultNote(parsed.via));
    } catch (error) {
      localStatus.append(message(error.message || "这段回复还不能填入栏目。"));
    }
  }

function showAppreciation(draft, note) {
  const base = emptyDraft(article.extras);
  base.replaceTitle = Boolean(article.extras.replaceTitle);
  base.articleText = article.text;
  showDraft(applyAppreciation(base, draft), note);
}

async function runAuto() {
    if (!article) return;
    hideLocalSettings();
    readyStatus.replaceChildren();
    if ([...article.text].length < 80) {
      readyStatus.append(message("这篇文章太短，无法生成赏析。请更换一篇完整文章，或改为按小标题整理。"));
      return;
    }
    setChoiceBusy(true);
    setBusy(autoButton, true, "正在请启明撰写…");
    showEngineWait(readyStatus, "appreciate-wait", "workers", "started", APPRECIATE_UNSAVED);
    try {
      const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
      const result = await api.appreciate(page.id, token, article.text, titleHint, "workers");
      if (!result.draft || !result.draft.core) {
        throw new Error("启明未能完成。请再试一次，或改为按小标题整理。");
      }
      showAppreciation(result.draft, "启明已撰写完成。请修改并核对可背句是否出自原文，然后再保存。当前尚未保存。");
      readyStatus.replaceChildren();
    } catch (error) {
      stopAppreciateWait();
      readyStatus.replaceChildren(message(error.message || "启明未能完成。仍可按小标题整理。"));
    } finally {
      stopAppreciateWait();
      setBusy(autoButton, false, "启明");
      setChoiceBusy(false);
    }
  }

  async function pollGrok(jobId, onStatus, startedAt, text = "", once = false) {
    return pollBeichenJob(
      () => api.appreciateJob(page.id, token, jobId),
      beichenPollOptions(onStatus, startedAt, { once, text }),
    );
  }

  async function settleComposerJob(jobId, wait, once) {
    try {
      const pending = readPendingBeichen(localStorage, page.id);
      const draft = await pollGrok(
        jobId,
        (info) => {
          if (wait && info.status === "waiting") wait.setObserved(BEICHEN_STILL_WAITING);
        },
        wait ? wait.startedAt : pending && pending.startedAt,
        article ? article.text : "",
        once,
      );
      showAppreciation(draft, "北辰已回传。请修改并核对可背句是否出自原文，然后再保存。当前尚未保存。");
      clearPendingBeichen(localStorage);
      readyStatus.replaceChildren();
    } catch (error) {
      stopAppreciateWait();
      if (beichenWaitEnded(error)) {
        const current = readPendingBeichen(localStorage, page.id);
        if (current && current.jobId) writePendingBeichen(localStorage, { ...current, waitEnded: true });
        readyStatus.replaceChildren(message(error.message));
      } else {
        clearPendingBeichen(localStorage);
        readyStatus.replaceChildren(message(error.message || `${BEICHEN_FAILED}可改用启明，或按小标题整理。`));
      }
    } finally {
      stopAppreciateWait();
      setBusy(grokButton, false, "北辰");
      setChoiceBusy(false);
    }
  }

  async function runGrok() {
    if (!article) return;
    hideLocalSettings();
    readyStatus.replaceChildren();
    if ([...article.text].length < 80) {
      readyStatus.append(message("这篇文章太短，无法生成赏析。请更换一篇完整文章，或改为按小标题整理。"));
      return;
    }
    setChoiceBusy(true);
    setBusy(grokButton, true, "正在等待北辰…");
    const wait = showEngineWait(readyStatus, "appreciate-wait", "grok", "starting", APPRECIATE_UNSAVED, 0, article.text, beichenMode);
    try {
      const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
      const started = await api.appreciate(page.id, token, article.text, titleHint, "grok");
      if (started && started.status === "done" && started.draft && started.draft.core) {
        stopAppreciateWait();
        clearPendingBeichen(localStorage);
        readyStatus.replaceChildren();
        showAppreciation(started.draft, "北辰已写好。请修改并核对可背句是否出自原文，然后再保存。当前尚未保存。");
        setBusy(grokButton, false, "北辰");
        setChoiceBusy(false);
        return;
      }
      if (!started.jobId) throw new Error(BEICHEN_NO_JOB);
      writePendingBeichen(localStorage, {
        pageId: page.id,
        jobId: started.jobId,
        startedAt: wait.startedAt,
        waitEnded: false,
        text: article.text,
        extras: article.extras || {},
      });
      wait.setSummary(appreciationWaitCopy("grok", "accepted", article.text).summary);
      await settleComposerJob(started.jobId, wait, false);
    } catch (error) {
      stopAppreciateWait();
      clearPendingBeichen(localStorage);
      readyStatus.replaceChildren(message(error.message || `${BEICHEN_FAILED}可改用启明，或按小标题整理。`));
      setBusy(grokButton, false, "北辰");
      setChoiceBusy(false);
    }
  }

  autoButton.addEventListener("click", () => {
    runAuto();
  });
  grokButton.addEventListener("click", () => {
    runGrok();
  });
  localButton.addEventListener("click", () => {
    runLocal();
  });
  localCopy.addEventListener("click", async () => {
    if (!article) return;
    currentLocalSettings();
    if (!localAi) {
      localStatus.replaceChildren(message(localMissing));
      return;
    }
    const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
    const ok = await copyText(localAi.promptForCopy(article.text, titleHint));
    localCopy.textContent = ok ? "已复制" : "复制未成功，请再试一次";
  });
  localApply.addEventListener("click", applyLocalReply);
  manualButton.addEventListener("click", runManual);

  const fileStatus = el("div");
  const fileInput = el("input", { type: "file", id: "file-input", accept: ".md,.markdown,.txt,.pdf,.doc,.docx,text/plain,application/pdf" });
  const drop = el("div", { class: "drop" }, [
    el("p", { text: "将文件拖到此处，或点击选择。支持 Markdown、PDF、Word（.doc、.docx）和纯文本（.txt）。" }),
    fileInput,
  ]);
  async function takeFile(file) {
    fileStatus.replaceChildren();
    if (!file) return;
    try {
      const loaded = await preparedUpload(file);
      const arranged = stage(loaded.text, loaded.extras);
      if (!arranged) {
        fileStatus.append(message("已从文档中读出文字。请核对是否为全文，再选择整理方式。", "ok"));
      }
    } catch (error) {
      fileStatus.append(message(error.message || "未能读取此文档。"));
    }
  }
  fileInput.addEventListener("change", () => takeFile(fileInput.files && fileInput.files[0]));
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("over");
    takeFile(event.dataTransfer.files && event.dataTransfer.files[0]);
  });

  const urlInput = el("input", { type: "url", id: "url-input", placeholder: "https://", autocomplete: "off" });
  const fetchButton = el("button", { class: "btn btn-primary", type: "button", id: "fetch-url", text: "读取全文" });
  const urlStatus = el("div");
  fetchButton.addEventListener("click", async () => {
    urlStatus.replaceChildren();
    const url = urlInput.value.trim();
    if (!/^https?:\/\//i.test(url)) {
      urlStatus.append(message("请输入完整的网址，以 http:// 或 https:// 开头。"));
      return;
    }
    setBusy(fetchButton, true, "正在读取…");
    try {
      const fetched = await api.fetchUrl(page.id, token, url);
      const loaded = await preparedFetched(fetched);
      const arranged = stage(loaded.text, loaded.extras);
      if (!arranged) {
        urlStatus.append(message("已读到全文。请核对内容，再选择整理方式。", "ok"));
      }
    } catch (error) {
      const text = error instanceof ApiError ? error.message : error.message;
      urlStatus.append(message(text || "没有读到全文。请改用上传文档，或直接粘贴正文。"));
    } finally {
      setBusy(fetchButton, false, "读取全文");
    }
  });

  const paste = area("paste", "", 12);
  paste.id = "paste-text";
  paste.placeholder = "请在此粘贴或输入正文。读入后若识别出至少两个赏析小标题，将自动填入对应栏目。";
  const usePaste = el("button", { class: "btn btn-primary", type: "button", id: "use-paste", text: "使用这段文字" });
  const pasteStatus = el("div");
  usePaste.addEventListener("click", () => {
    pasteStatus.replaceChildren();
    const raw = paste.value.trim();
    if ([...raw].length < 10) {
      pasteStatus.append(message("请先粘贴或输入正文。"));
      return;
    }
    stage(raw, { badge: "own", note: "直接撰写的文字。" });
  });

  const photoStatus = el("div", { id: "photo-status" });
  const photoInput = el("input", {
    type: "file",
    class: "file-native",
    id: "photo-input",
    accept: "image/png,image/jpeg,image/webp,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.heic,.heif",
  });
  const photoPick = el("button", { type: "button", class: "btn btn-primary photo-pick", id: "photo-pick", text: "选择图片" });
  const photoName = el("p", { class: "hint", id: "photo-file-name", text: "还没有选择图片。" });
  photoPick.addEventListener("click", () => photoInput.click());
  const photoDrop = el("div", { class: "drop", id: "photo-drop" }, [
    el("p", { text: "选择截图或照片。支持 PNG、JPG、JPEG、WEBP，以及浏览器能打开的 HEIC。" }),
    photoPick,
    photoName,
    photoInput,
  ]);
  const photoText = area("photoText", "", 12);
  photoText.id = "photo-text";
  const photoUse = el("button", { class: "btn btn-primary", type: "button", id: "photo-use", text: "使用这段文字" });
  const photoReview = el("div", { id: "photo-review", hidden: true }, [
    el("p", { class: "hint", text: "请先改掉认错的字，确认这是全文。确认前不会保存，也不会自动赏析。" }),
    photoText,
    el("div", { class: "actions" }, [photoUse]),
  ]);
  async function takeImage(file) {
    photoStatus.replaceChildren();
    photoReview.hidden = true;
    if (!file) return;
    photoStatus.append(message("正在识别图片中的文字，请稍等。图片只在这台设备上处理。", "ok", false));
    let ocr;
    try {
      ocr = await loadOptional("ocr");
    } catch {
      photoStatus.replaceChildren(message("截图识别暂时不可用。请改为粘贴正文或上传文档。图片没有上传，已打开过的文库也没有被清掉。"));
      return;
    }
    try {
      const result = await ocr.ocrRuntime.recognize(file);
      const text = ocr.tidyOcrText(result?.text || "");
      const assessed = ocr.assessRecognition(text, result?.confidence);
      photoText.value = text;
      photoReview.hidden = false;
      photoStatus.replaceChildren(message(assessed.message, assessed.ok ? "ok" : "bad"));
      photoText.focus();
    } catch (error) {
      photoStatus.replaceChildren(message(error.message || "这张图片没有识别成文字。"));
    }
  }
  photoInput.addEventListener("change", () => {
    const file = photoInput.files && photoInput.files[0];
    photoName.textContent = file ? `已选择：${file.name}` : "还没有选择图片。";
    takeImage(file);
  });
  photoDrop.addEventListener("dragover", (event) => {
    event.preventDefault();
    photoDrop.classList.add("over");
  });
  photoDrop.addEventListener("dragleave", () => photoDrop.classList.remove("over"));
  photoDrop.addEventListener("drop", (event) => {
    event.preventDefault();
    photoDrop.classList.remove("over");
    takeImage(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]);
  });
  photoUse.addEventListener("click", async () => {
    photoStatus.replaceChildren();
    let ocr;
    try {
      ocr = await loadOptional("ocr");
    } catch {
      photoStatus.append(message("截图识别暂时不可用。请改为粘贴正文或上传文档。"));
      return;
    }
    let text = "";
    try {
      text = ocr.assertReviewedText(photoText.value);
    } catch (error) {
      photoStatus.append(message(error.message || "请先把识别结果改完整。"));
      return;
    }
    stage(text, { badge: "own", note: "由截图或照片识别，并经人工核对。" });
  });

  const panels = {
    file: el("div", { role: "tabpanel", id: "panel-file" }, [drop, fileStatus]),
    url: el("div", { role: "tabpanel", id: "panel-url" }, [
      el("p", { class: "hint", text: "请填写原文网址。仅在读到全文后才会放入编辑区。若网页需要登录、只有摘要，或正文由脚本临时加载，将停止读取，请改用上传或粘贴。" }),
      field("文章网址", urlInput),
      el("div", { class: "actions" }, [fetchButton]),
      urlStatus,
    ]),
    paste: el("div", { role: "tabpanel", id: "panel-paste" }, [
      el("p", { class: "hint", text: "请在此粘贴正文，或直接输入。点击「使用这段文字」后，若识别出至少两个赏析小标题，将直接填入对应栏目；否则再选择启明、辅星、北辰，或按小标题整理。" }),
      paste,
      el("div", { class: "actions" }, [usePaste]),
      pasteStatus,
    ]),
    photo: el("div", { role: "tabpanel", id: "panel-photo" }, [
      el("p", {
        class: "hint",
        text: "用截图或照片读入文章。识别在这台浏览器里完成，不把图片发给保存服务，也不会自动调用北辰。请先核对文字，再保存，或另行选择启明、辅星、北辰。",
      }),
      photoDrop,
      photoReview,
      photoStatus,
    ]),
  };
  const tabs = el("div", { class: "method-tabs", role: "tablist" });
  const buttons = [
    ["file", "上传文档"],
    ["url", "网页链接"],
    ["photo", "截图或照片"],
    ["paste", "粘贴正文"],
  ];
  function selectTab(name) {
    for (const [key, button] of Object.entries(tabButtons)) {
      const on = key === name;
      button.setAttribute("aria-selected", on ? "true" : "false");
      panels[key].hidden = !on;
    }
  }
  const tabButtons = {};
  for (const [key, label] of buttons) {
    const button = el("button", { type: "button", role: "tab", id: `tab-${key}`, text: label });
    button.addEventListener("click", () => selectTab(key));
    tabButtons[key] = button;
    tabs.append(button);
  }
  selectTab("paste");
  const methods = el("section", { class: "panel", id: "methods" }, [
    el("h2", { text: "导入文章" }),
    el("p", { class: "hint", text: "四种方式任选其一。读入后若识别出至少两个赏析小标题，将直接填入对应栏目，供核对后保存；否则可选择启明、辅星、北辰，或按小标题整理。结果不会自动保存。" }),
    tabs,
    panels.file,
    panels.url,
    panels.photo,
    panels.paste,
    ready,
  ]);
  main.insertBefore(methods, composer);
  const resumed = readPendingBeichen(localStorage, page.id);
  if (resumed && resumed.text) {
    article = { text: String(resumed.text), extras: resumed.extras || {} };
    ready.hidden = false;
    const count = [...article.text].length;
    readSummary.textContent = `已读取约 ${count} 字。正在查看北辰是否已经写好。`;
    syncChoiceLength();
    if (resumed.waitEnded) {
      await settleComposerJob(resumed.jobId, null, true);
    } else {
      const wait = showEngineWait(
        readyStatus,
        "appreciate-wait",
        "grok",
        "accepted",
        APPRECIATE_UNSAVED,
        resumed.startedAt,
        article.text,
      );
      setChoiceBusy(true);
      setBusy(grokButton, true, "正在等待北辰…");
      void settleComposerJob(resumed.jobId, wait, false);
    }
  }
  return { showDraft };
}

let ownerWatch = 0;

async function startOwnerBeichen(page, token, entry, startedAt = 0) {
  const block = beichenStartBlock(entry);
  if (block) {
    return writeOwnerCatalogEntry(localStorage, entry.id, {
      autoStarted: true,
      jobId: "",
      error: block,
      pendingDraft: null,
      startedAt: 0,
      waitEnded: false,
    });
  }
  const origin = startedAt || Date.now();
  try {
    const started = await api.appreciate(page.id, token, beichenSourceText(entry), entry.title || "", "grok");
    if (!started || !started.jobId) throw new Error(BEICHEN_NO_JOB);
    const saved = writeOwnerCatalogEntry(localStorage, entry.id, {
      autoStarted: true,
      jobId: started.jobId,
      error: "",
      pendingDraft: null,
      startedAt: origin,
      waitEnded: false,
    });
    const immediateDraft = started.status === "done" && started.draft && started.draft.core ? started.draft : null;
    return { ...saved, immediateDraft };
  } catch (error) {
    const messageText = error.message || `${BEICHEN_FAILED}可改用启明，或按小标题整理。`;
    return writeOwnerCatalogEntry(localStorage, entry.id, {
      autoStarted: true,
      jobId: "",
      error: messageText,
      pendingDraft: null,
      startedAt: 0,
      waitEnded: false,
    });
  }
}

function ownerEntryState(entryId) {
  const data = readOwnerCatalogState(localStorage);
  const state = data[entryId];
  return state && typeof state === "object" ? state : {};
}

function mountOwnerCatalog(page, entry, token) {
  if (!page.canEdit || !isOwnerLibrary(page.id)) return null;
  const watch = ++ownerWatch;
  const status = el("div", { id: "owner-catalog-status" });
  const actions = el("div", { class: "actions", id: "owner-catalog-actions" });
  const result = el("div", { id: "owner-catalog-result" });
  const panel = el("section", { class: "panel", id: "owner-catalog" }, [
    el("h2", { text: "核对后收入公开目录" }),
    el("p", {
      class: "hint",
      text: "只有你确认之后，才会准备公开页面。未确认的只留在这本文库。公开要另开拉取请求，你同意合并之前，网站不会改变。",
    }),
    status,
    actions,
    result,
  ]);

  let ownerWaitView = null;
  let ownerBeichenMode = "grok";

  function paint() {
    ownerWaitView = null;
    stopAppreciateWait();
    const state = ownerEntryState(entry.id);
    const complete = appreciationComplete(entry);
    const source = beichenSourceText(entry);
    status.replaceChildren();
    actions.replaceChildren();
    if (state.jobId && !state.waitEnded) {
      const copy = appreciationWaitCopy("grok", "accepted", source);
      ownerWaitView = mountAppreciateWait(status, {
        id: "owner-beichen-wait",
        summary: copy.summary,
        usual: copy.usual,
        extra: BEICHEN_OWNER_PENDING,
        startedAt: waitOrigin(state.startedAt),
      });
      return;
    }
    if (state.error) status.append(message(state.error));
    if (state.pendingDraft && complete) {
      status.append(message("北辰已写好。本则已有完整赏析，没有替换。", "ok", false));
      const keep = el("button", { type: "button", class: "btn btn-quiet", id: "keep-appreciation", text: "保留现有赏析" });
      const replace = el("button", { type: "button", class: "btn btn-primary", id: "use-beichen-draft", text: "改用北辰这一版" });
      keep.addEventListener("click", () => {
        writeOwnerCatalogEntry(localStorage, entry.id, { pendingDraft: null, error: "" });
        paint();
      });
      replace.addEventListener("click", () => {
        applyOwnerDraft(state.pendingDraft, { force: true });
      });
      actions.append(keep, replace);
      return;
    }
    if (state.pendingDraft) {
      const fill = el("button", { type: "button", class: "btn btn-primary", id: "apply-beichen-draft", text: "填入北辰稿" });
      fill.addEventListener("click", () => applyOwnerDraft(state.pendingDraft, { force: true }));
      actions.append(fill);
    }
    if (state.confirmed) {
      status.append(message("上次已经准备过发布文件。网站还没有更新，要等拉取请求合并。", "ok", false));
    }
    const publish = el("button", {
      type: "button",
      class: "btn btn-primary",
      id: "publish-catalog",
      text: "发布到公开目录",
    });
    publish.disabled = !complete;
    if (!complete) {
      status.append(message("赏析栏目还没有写齐。北辰写完，或你补全并保存之后，才能确认发布。", "ok", false));
    }
    publish.addEventListener("click", () => confirmPublish());
    actions.append(publish);
    const ask = el("button", { type: "button", class: "btn btn-quiet", id: "owner-beichen", text: "请北辰撰写" });
    ask.addEventListener("click", () => askBeichen(complete));
    actions.append(ask);
    if (ownerBeichenMode !== "api" && !state.waitEnded && isLongBeichenText(source)) {
      status.append(el("p", { class: "hint", id: "owner-beichen-long-notice", text: BEICHEN_LONG_NOTICE }));
    }
    status.append(el("p", { class: "hint", id: "owner-beichen-duration", text: beichenOwnerHint(source, ownerBeichenMode) }));
  }

  async function askBeichen(complete) {
    if (complete && !window.confirm("本则已有完整赏析。改用北辰会替换这些栏目，正文不会改。确定继续吗？")) return;
    for (const button of actions.querySelectorAll("button")) button.disabled = true;
    const startedAt = Date.now();
    const source = beichenSourceText(entry);
    ownerWaitView = showEngineWait(status, "owner-beichen-wait", "grok", "starting", BEICHEN_OWNER_PENDING, startedAt, source, ownerBeichenMode);
    const state = await startOwnerBeichen(page, token, entry, startedAt);
    if (watch !== ownerWatch) return;
    if (state.immediateDraft) {
      stopAppreciateWait();
      await applyOwnerDraft(state.immediateDraft, { force: false });
      return;
    }
    paint();
    if (state.jobId) followOwnerJob(watch, state.jobId);
  }

  async function applyOwnerDraft(draft, { force }) {
    try {
      const fresh = await api.getPage(page.id, token);
      const current = (fresh.page.entries || []).find((item) => item.id === entry.id) || entry;
      if (!force && appreciationComplete(current)) {
        writeOwnerCatalogEntry(localStorage, entry.id, { jobId: "", error: "", pendingDraft: draft, startedAt: 0, waitEnded: false });
        if (watch === ownerWatch) {
          paint();
          location.href = pageHref(page.id, entry.id);
        }
        return;
      }
      const next = applyAppreciation(
        { ...current, articleText: current.body || "", replaceTitle: !String(current.title || "").trim() },
        draft,
      );
      await api.updateEntry(page.id, token, entry.id, next);
      writeOwnerCatalogEntry(localStorage, entry.id, { jobId: "", error: "", pendingDraft: null, autoStarted: true, startedAt: 0, waitEnded: false });
      if (watch === ownerWatch) location.href = pageHref(page.id, entry.id);
    } catch (error) {
      writeOwnerCatalogEntry(localStorage, entry.id, {
        jobId: "",
        error: error.message || `${BEICHEN_FAILED}可改用启明，或按小标题整理。`,
        pendingDraft: draft,
        startedAt: 0,
        waitEnded: false,
      });
      if (watch === ownerWatch) paint();
    }
  }

  async function followOwnerJob(currentWatch, jobId, { once = false } = {}) {
    const source = beichenSourceText(entry);
    const startedAt = (ownerWaitView && ownerWaitView.startedAt) || ownerEntryState(entry.id).startedAt || 0;
    try {
      const draft = await pollBeichenJob(
        () => api.appreciateJob(page.id, token, jobId),
        beichenPollOptions((info) => {
          if (currentWatch !== ownerWatch) return;
          if (info.status === "waiting" && ownerWaitView) ownerWaitView.setObserved(BEICHEN_STILL_WAITING);
        }, startedAt, { once, text: source }),
      );
      if (currentWatch !== ownerWatch) return;
      await applyOwnerDraft(draft, { force: false });
    } catch (error) {
      if (currentWatch !== ownerWatch) return;
      const prior = ownerEntryState(entry.id);
      writeOwnerCatalogEntry(
        localStorage,
        entry.id,
        ownerJobAfterWait({ ...prior, jobId: prior.jobId || jobId }, error),
      );
      paint();
    }
  }

  async function confirmPublish() {
    if (!appreciationComplete(entry)) return;
    const agreed = window.confirm("确定准备发布到公开目录？这只生成文件，网站要等拉取请求合并之后才会更新。同意之前不要合并。");
    if (!agreed) return;
    result.replaceChildren();
    let indexHtml = "";
    let previousHtml = "";
    try {
      const indexResponse = await fetch("index.html");
      if (indexResponse.ok) indexHtml = await indexResponse.text();
    } catch {
      indexHtml = "";
    }
    if (indexHtml) {
      const earlier = previousCatalogItem(indexHtml, publicEssayFile(entry));
      if (earlier) {
        try {
          const essayResponse = await fetch(earlier.href);
          if (essayResponse.ok) previousHtml = await essayResponse.text();
        } catch {
          previousHtml = "";
        }
      }
    }
    const bundle = buildPublishBundle({ entry, indexHtml, previousHtml });
    writeOwnerCatalogEntry(localStorage, entry.id, { confirmed: true, error: "" });
    const payload = publishRequestPayload(bundle);
    const paths = bundle.files.map((file) => file.path).join("、");
    const box = el("div", {}, [
      el("p", { id: "publish-instructions", text: bundle.instructions }),
      el("p", { id: "publish-files", text: paths }),
    ]);
    for (const warning of bundle.warnings) box.append(el("p", { class: "hint", text: warning }));
    const area = el("textarea", { id: "publish-request", readonly: "readonly" });
    area.value = JSON.stringify(payload, null, 2);
    area.rows = 8;
    box.append(area);
    try {
      const blob = new Blob([area.value], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { id: "download-publish-request", href: url, download: "shiwen-publish-request.json", text: "下载发布请求" });
      box.append(el("p", {}, [link]));
    } catch {
      /* 复制框里已经有同一份发布请求。 */
    }
    result.append(message("已生成发布文件。公开目录尚未更新。", "ok"));
    result.append(box);
    paint();
  }

  paint();
  api.health().then((data) => {
    if (watch !== ownerWatch) return;
    if (data && data.beichenMode === "api" && ownerBeichenMode !== "api") {
      ownerBeichenMode = "api";
      if (!ownerWaitView) paint();
    }
  }).catch(() => {});
  const pendingJob = ownerEntryState(entry.id);
  if (pendingJob.jobId) followOwnerJob(watch, pendingJob.jobId, { once: Boolean(pendingJob.waitEnded) });
  return panel;
}

async function renderPage(main, id, mode) {
  const token = tokenFor(id);
  let result;
  try {
    result = await api.getPage(id, token);
  } catch (error) {
    document.title = "自留文库 · 时文细读站";
    const keptName = readStore().names[id];
    const nodes = [
      el("header", { class: "hero" }, [el("h1", { text: "页面无法打开" })]),
      message(error.message || "未找到该页面。"),
    ];
    if (keptName) {
      nodes.push(el("p", {
        class: "hint",
        id: "kept-library",
        text: `「${keptName}」这次没有打开，但没有从本浏览器已打开过的文库里删掉。可以稍后再试，或从下面的列表重新打开。`,
      }));
    }
    main.replaceChildren(...nodes);
    appendRemembered(main);
    main.append(el("p", {}, [el("a", { href: "p.html", text: "返回自留文库" })]));
    main.append(homeHint());
    return;
  }
  const page = result.page;
  if (token && page.canEdit) remember(page.id, page.name, token);
  document.title = `${page.name} · 时文细读站`;
  main.replaceChildren();
  const header = el("header", { class: "hero" }, [
    el("h1", { text: page.name }),
    el("p", { class: "meta-line", text: "本页不在公开目录中。只有创建者可以修改。" }),
  ]);
  main.append(header);
  const pendingTransfer = transferReturnNotice("library");
  if (pendingTransfer) main.append(pendingTransfer);
  const reveal = keyReveal(page.id);
  if (reveal && page.canEdit) main.append(reveal);
  main.append(el("div", { class: "actions" }, [shareButton(page.id), ownerBar(page, token)]));
  main.append(homeHint());
  if (page.tokenStatus === "bad") main.append(message("此设备上保存的编辑密码不正确。请在下方重新填写。"));

  if ((mode.creating || mode.editing) && !page.canEdit) {
    main.append(message("只有本页创建者可以添加或修改。"));
    main.append(entryList(page));
    if (page.entries.length) {
      main.append(await exportBarFor(
        page.entries,
        `${page.name}-文库`,
        "export-library",
        "导出这本文库里已经保存的全部赏析。文件在你的设备上生成，不会上传到别处。",
      ));
    }
    return;
  }
  if (mode.creating) {
    main.append(el("h2", { text: "添加一则赏析" }));
    await renderEditor(main, page, token, null);
    return;
  }
  if (mode.entryId) {
    const entry = page.entries.find((item) => item.id === mode.entryId);
    if (!entry) {
      main.append(message("未找到本则赏析，可能已被删除。"));
      main.append(el("p", {}, [el("a", { href: `p.html?id=${encodeURIComponent(page.id)}`, text: "返回本页" })]));
      return;
    }
    if (mode.editing) {
      main.append(el("h2", { text: "修改本则赏析" }));
      await renderEditor(main, page, token, entry);
      return;
    }
    const view = el("div", { id: "entry-view" }, [renderEntry(entry)]);
    main.append(await exportBarFor(
      [entry],
      entry.title || page.name,
      "export-entry",
      "导出这一则，文件会下载到你的设备上，不会上传到别处。",
    ));
    const backHref = `p.html?id=${encodeURIComponent(page.id)}`;
    const editHref = `${backHref}&e=${encodeURIComponent(entry.id)}&edit=1`;
    const deleteButtons = [];
    async function removeEntry() {
      if (!window.confirm("确定删除本则赏析？删除后无法恢复。")) return;
      for (const button of deleteButtons) button.disabled = true;
      try {
        await api.deleteEntry(page.id, token, entry.id);
        location.href = pageHref(page.id);
      } catch (error) {
        for (const button of deleteButtons) button.disabled = false;
        main.append(message(error.message));
      }
    }
    function readingBar(place) {
      const nodes = [
        shareButton(page.id, entry.id, { identify: place === "bottom" }),
        el("a", { href: backHref, text: "返回本页" }),
        el("a", { href: "index.html", text: "返回首页" }),
      ];
      if (page.canEdit) {
        nodes.push(el("a", { href: editHref, text: "修改" }));
        const remove = el("button", { class: "btn btn-danger delete-entry", type: "button", text: "删除本则" });
        remove.addEventListener("click", removeEntry);
        if (place === "bottom") remove.id = "delete-entry";
        deleteButtons.push(remove);
        nodes.push(remove);
      }
      return el("div", { class: place === "top" ? "pager reading-actions-top" : "pager" }, nodes);
    }
    const ownerPanel = mountOwnerCatalog(page, entry, token);
    const reading = [readingBar("top"), view];
    if (ownerPanel) reading.push(ownerPanel);
    reading.push(readingBar("bottom"));
    main.append(...reading);
    return;
  }
  main.append(entryList(page));
  if (page.entries.length) {
    main.append(await exportBarFor(
      page.entries,
      `${page.name}-文库`,
      "export-library",
      "导出这本文库里已经保存的全部赏析。文件在你的设备上生成，不会上传到别处。",
    ));
  }
  if (page.canEdit) main.append(deletePageBox(page, token));
}

function showBootError(main) {
  let box = main && main.parentNode ? main : document.getElementById("main");
  if (!box && document.body) {
    box = el("main", { id: "main", class: "wrap personal" });
    document.body.prepend(box);
  }
  if (!box) return;
  box.replaceChildren(
    el("header", { class: "hero" }, [el("h1", { text: "自留文库" })]),
    el("p", { class: "msg", role: "alert", "data-boot-error": "", text: BOOT_ERROR_TEXT }),
  );
  appendRemembered(box);
}

export async function boot() {
  stopAppreciateWait();
  const main = document.getElementById("main");
  try {
    migrateLegacyLibraries();
    const params = new URLSearchParams(location.search);
    const id = params.get("id") || "";
    if (!id) {
      await renderHome(main);
      return;
    }
    if (main) main.replaceChildren(el("p", { text: "正在加载…" }));
    await renderPage(main, id, {
      entryId: params.get("e") || "",
      editing: params.get("edit") === "1",
      creating: params.get("new") === "1",
    });
  } catch {
    showBootError(main);
  }
}

if (!globalThis.SHIWEN_NO_BOOT) {
  boot().catch(() => {
    showBootError(document.getElementById("main"));
  });
}
