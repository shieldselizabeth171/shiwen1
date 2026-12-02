import { api, apiBase, ApiError } from "./api.js";
import { el } from "./dom.js";
import { preparedFetched, preparedUpload } from "./files.js";
import { applyAppreciation, emptyDraft, textToDraft } from "./fields.js";
import { renderEntry } from "./render.js";
import { cleanName, PublicError, validateEntry } from "../worker/src/validate.js";

const STORE_KEY = "shiwen.personal.v1";
const REVEAL_PREFIX = "shiwen.reveal.";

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

function message(text, kind = "bad") {
  return el("div", { class: kind === "ok" ? "msg ok" : "msg", role: "alert", text });
}

function homeHint() {
  return el("p", { class: "step-hint" }, [
    "点左上角「长文赏析」，或右上角「目录」，",
    el("a", { href: "index.html", text: "返回首页" }),
    "。",
  ]);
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

async function renderHome(main) {
  document.title = "自己的页面 · 长文赏析";
  main.replaceChildren();
  if (!apiBase()) {
    main.append(
      el("header", { class: "hero" }, [el("h1", { text: "自己的页面" })]),
      el("div", {
        class: "notice",
        text: "个人页面的保存服务还没有接上。站长需要按仓库说明部署免费的 Cloudflare Worker，并把地址写进 js/config.js。接上之前，不能建立可以分享的页面。",
      }),
      homeHint(),
    );
    return;
  }
  let online = true;
  try {
    await api.health();
  } catch {
    online = false;
  }
  main.append(
    el("header", { class: "hero" }, [
      el("h1", { text: "建立自己的页面" }),
      el("p", {
        class: "lead",
        text: "公开目录里的赏析不会改动。你写的内容只出现在你自己的页面上。别人打开分享链接只能阅读，不能修改。",
      }),
    ]),
  );
  if (!online) {
    main.append(message("暂时连不上保存服务。如果站长还没部署，请先看仓库说明里的步骤。"));
    main.append(homeHint());
    return;
  }
  const status = el("div");
  const name = textInput("name");
  name.id = "page-name";
  name.maxLength = 40;
  name.required = true;
  name.placeholder = "例如：小满的时文笔记";
  const password = el("input", { type: "password", name: "password", autocomplete: "new-password" });
  password.id = "page-password";
  password.maxLength = 40;
  password.required = true;
  const button = el("button", { class: "btn btn-primary", type: "submit", id: "create-page", text: "建立页面" });
  const form = el("form", { class: "panel" }, [
    field("页面名称", name),
    field("编辑密码", password),
    el("p", {
      class: "hint key-soon",
      text: "请自己设一个编辑密码，至少 6 个字。不要用太简单的，比如纯数字或和页面名称一样。这个密码不能和别人重复。分享链接里没有它。",
    }),
    el("div", { class: "actions" }, [button]),
    status,
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.replaceChildren();
    let pageName = "";
    const pagePassword = password.value.trim();
    try {
      pageName = cleanName(name.value);
    } catch (error) {
      status.append(message(error.message));
      return;
    }
    if ([...pagePassword].length < 6) {
      status.append(message("编辑密码至少要 6 个字。"));
      return;
    }
    setBusy(button, true, "正在建立…");
    try {
      const created = await api.createPage(pageName, pagePassword);
      remember(created.id, created.name, pagePassword);
      location.href = pageHref(created.id);
    } catch (error) {
      status.append(message(error.message || "没有建立成功。"));
      setBusy(button, false, "建立页面");
    }
  });
  main.append(form, homeHint());
  const known = Object.entries(readStore().names);
  if (known.length) {
    const list = el("ol");
    for (const [id, title] of known) {
      list.append(el("li", {}, [el("a", { href: `p.html?id=${encodeURIComponent(id)}`, text: title })]));
    }
    main.append(el("section", { class: "issue" }, [el("h2", { text: "这台浏览器上建立过的页面" }), list]));
  }
}

function ownerBar(page, token) {
  const bar = el("div", { class: "owner-bar" });
  if (page.canEdit) {
    bar.append(el("a", { class: "btn btn-primary", id: "add-entry", href: `p.html?id=${encodeURIComponent(page.id)}&new=1`, text: "添加一则赏析" }));
    const rename = textInput("rename", page.name);
    const renameButton = el("button", { class: "btn btn-quiet", type: "submit", text: "改名称" });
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
    bar.append(el("p", { id: "read-only-note", class: "hint", text: "你正在阅读分享页面。只有建立者可以添加、修改或删除。" }));
    const details = el("details", {}, [
      el("summary", { text: "我是建立者，要在这台设备上编辑" }),
    ]);
    const input = el("input", { type: "password", name: "key", autocomplete: "current-password" });
    input.id = "restore-key";
    input.placeholder = "填入建立时设的密码。以前的长密钥也可以";
    const button = el("button", { class: "btn btn-quiet", type: "submit", id: "restore-button", text: "恢复编辑" });
    const status = el("div");
    const form = el("form", {}, [field("编辑密码", input), button, status]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      status.replaceChildren();
      const key = input.value.trim();
      if (!key) {
        status.append(message("请先填入编辑密码。"));
        return;
      }
      setBusy(button, true, "正在核对…");
      try {
        const result = await api.getPage(page.id, key);
        if (!result.page.canEdit) {
          status.append(message("密码不对，页面没有改动。"));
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

function shareButton(id, entryId) {
  const button = el("button", {
    class: "btn btn-quiet",
    type: "button",
    id: "share-link",
    text: entryId ? "复制这一则的链接" : "复制分享链接",
  });
  button.addEventListener("click", async () => {
    const ok = await copyText(pageHref(id, entryId));
    button.textContent = ok ? "已复制" : "请手动复制地址栏里的链接";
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
      text: "请把这把密钥抄在本子上，或者截屏保存。",
    }),
    el("p", {
      text: "编辑密钥只在这里完整显示一次。这台浏览器已经记住它；换了浏览器或清掉网站数据之后，要靠抄下来或截屏里的密钥才能继续修改。分享链接里没有这把密钥。",
    }),
    el("p", { class: "token", id: "edit-token", text: token }),
  );
  const copy = el("button", { class: "btn btn-quiet", type: "button", text: "复制密钥" });
  copy.addEventListener("click", async () => {
    const ok = await copyText(token);
    copy.textContent = ok ? "已复制" : "请手动抄下上面的密钥";
  });
  const done = el("button", { class: "btn btn-primary", type: "button", text: "我已抄下或截好屏" });
  done.addEventListener("click", () => {
    sessionStorage.removeItem(REVEAL_PREFIX + pageId);
    box.remove();
  });
  box.append(el("div", { class: "actions" }, [copy, done]));
  return box;
}

function entryList(page) {
  if (!page.entries.length) {
    return el("p", { text: page.canEdit ? "还没有赏析。点上面的「添加一则赏析」写第一则。" : "这一页还没有赏析。" });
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
  return el("section", { class: "issue", id: "entry-list" }, [el("h2", { text: "这一页的赏析" }), list]);
}

function deletePageBox(page, token) {
  const details = el("details", { class: "danger-zone" });
  details.append(el("summary", { text: "删除整个页面" }));
  const input = textInput("confirm");
  input.placeholder = "输入页面名称以确认";
  const status = el("div");
  const button = el("button", { class: "btn btn-danger", type: "submit", text: "删除这个页面" });
  const form = el("form", {}, [
    el("p", { class: "hint", text: "删除后分享链接会失效，里面的赏析也不能恢复。" }),
    field("再次输入页面名称", input),
    button,
    status,
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.replaceChildren();
    if (input.value.trim() !== page.name) {
      status.append(message("页面名称没有对上，所以没有删除。"));
      return;
    }
    setBusy(button, true, "正在删除…");
    try {
      await api.deletePage(page.id, token);
      forget(page.id);
      location.href = "p.html";
    } catch (error) {
      status.append(message(error.message));
      setBusy(button, false, "删除这个页面");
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
    el("option", { value: "full", text: "已读原文（自标）" }),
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

function renderEditor(main, page, token, existing) {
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
  const refresh = () => {
    preview.replaceChildren(renderEntry(readForm(form)));
  };
  form.addEventListener("input", refresh);
  const save = el("button", { class: "btn btn-primary", type: "submit", id: "save-entry", text: existing ? "保存修改" : "保存到这个页面" });
  form.append(
    el("p", { class: "hint", text: "请只保存你有权使用的文字。公开目录不转载原文；你的页面由你自己负责。" }),
    el("div", { class: "actions" }, [
      save,
      el("a", { class: "btn btn-quiet", href: `p.html?id=${encodeURIComponent(page.id)}`, text: "取消" }),
    ]),
    status,
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.replaceChildren();
    let entry;
    try {
      entry = validateEntry(readForm(form));
    } catch (error) {
      status.append(message(error instanceof PublicError ? error.message : "这一则还不完整。"));
      return;
    }
    setBusy(save, true, "正在保存…");
    try {
      const saved = existing
        ? await api.updateEntry(page.id, token, existing.id, entry)
        : await api.createEntry(page.id, token, entry);
      location.href = pageHref(page.id, saved.entry.id);
    } catch (error) {
      status.append(message(error.message || "没有保存成功。"));
      setBusy(save, false, existing ? "保存修改" : "保存到这个页面");
    }
  });

  const composer = el("div", { id: "composer" }, [form]);
  if (!existing) composer.hidden = true;

  function showDraft(draft, note) {
    applyDraft(form, draft);
    composer.hidden = false;
    preview.hidden = false;
    main.querySelector("#preview-heading").hidden = false;
    status.replaceChildren(message(note, "ok"));
    refresh();
    form.querySelector("[name=title]").focus();
  }

  const previewHeading = el("h2", { text: "预览", id: "preview-heading" });
  if (!existing) {
    previewHeading.hidden = true;
    preview.hidden = true;
  }
  main.append(composer, previewHeading, preview);
  refresh();

  if (existing) return { showDraft };

  let article = null;
  const readSummary = el("p", { class: "hint", id: "read-summary" });
  const readyStatus = el("div", { id: "appreciate-status" });
  const autoButton = el("button", { class: "btn btn-primary", type: "button", id: "auto-appreciate", text: "启明" });
  const grokButton = el("button", { class: "btn btn-primary", type: "button", id: "grok-appreciate", text: "北辰" });
  const manualButton = el("button", { class: "btn btn-quiet", type: "button", id: "arrange-manual", text: "按小标题整理" });
  const grokHint = el("p", {
    class: "hint",
    id: "grok-hint",
    text: "北辰还没有接上。站长还没在保存服务里配好 webhook 和写回密钥，这一路现在不能把赏析送回网页。请先用启明，或按小标题整理。",
  });
  grokButton.disabled = true;
  const ready = el("div", { id: "read-ready", hidden: true }, [
    el("h3", { text: "文章已经读到" }),
    readSummary,
    el("div", { class: "ai-choices" }, [
      el("div", { class: "ai-choice" }, [
        autoButton,
        el("p", {
          class: "hint",
          text: "由站内模型撰写。速度较快，深度不及北辰。",
        }),
      ]),
      el("div", { class: "ai-choice" }, [
        grokButton,
        grokHint,
      ]),
    ]),
    el("div", { class: "actions" }, [manualButton]),
    readyStatus,
  ]);
  const grokConnectedHint = "由「文章视频分析」撰写。赏析更为深入，完成较慢，使用站长的 Grok Bot 用量。";
  api.health().then((data) => {
    if (data && data.grok) {
      grokButton.disabled = false;
      grokHint.textContent = grokConnectedHint;
    }
  }).catch(() => {});

  function stage(text, extras) {
    article = { text: String(text || "").trim(), extras };
    const count = [...article.text].length;
    const title = extras.title ? `标题先记成「${extras.title}」。` : "";
    readSummary.textContent = `已经读到约 ${count} 字。${title}请选择下面一种整理方式。`;
    ready.hidden = false;
    readyStatus.replaceChildren();
    ready.scrollIntoView({ block: "nearest" });
  }

  function runManual() {
    if (!article) return;
    readyStatus.replaceChildren();
    showDraft(
      textToDraft(article.text, article.extras),
      "已经按文中小标题整理。没有这些小标题时，原文会留在「正文」里。可以继续改，再保存。",
    );
  }

  function setChoiceBusy(busy) {
  autoButton.disabled = busy;
  manualButton.disabled = busy;
  if (grokHint.textContent === grokConnectedHint) grokButton.disabled = busy;
}

function showAppreciation(draft, note) {
  const base = emptyDraft(article.extras);
  base.replaceTitle = Boolean(article.extras.replaceTitle);
  showDraft(applyAppreciation(base, draft), note);
}

async function runAuto() {
    if (!article) return;
    readyStatus.replaceChildren();
    if ([...article.text].length < 80) {
      readyStatus.append(message("这篇太短，赏析写不起来。请换一篇完整的文章，或改用按小标题整理。"));
      return;
    }
    setChoiceBusy(true);
    setBusy(autoButton, true, "正在赏析…");
    try {
      const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
      const result = await api.appreciate(page.id, token, article.text, titleHint, "workers");
      if (!result.draft || !result.draft.core) {
        throw new Error("启明没有写成。请再试一次，或改用按小标题整理。");
      }
      showAppreciation(result.draft, "启明已经写好。请改一改，核对可背句是不是原文，再保存。现在还没有保存。");
    } catch (error) {
      readyStatus.append(message(error.message || "启明没有写成。你仍可以按小标题整理。"));
    } finally {
      setBusy(autoButton, false, "启明");
      setChoiceBusy(false);
    }
  }

  async function pollGrok(jobId) {
    const started = Date.now();
    while (Date.now() - started < 6 * 60 * 1000) {
      const job = await api.appreciateJob(page.id, token, jobId);
      if (job.status === "done" && job.draft && job.draft.core) return job.draft;
      if (job.status === "failed") throw new Error(job.error || "北辰没有把赏析写回网页。");
      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
    throw new Error("等了几分钟，网页还没收到写回。如果助手只把结果留在聊天里，这个页面收不到。你可以过一会儿再看，或改用启明。");
  }

  async function runGrok() {
    if (!article) return;
    readyStatus.replaceChildren();
    if ([...article.text].length < 80) {
      readyStatus.append(message("这篇太短，赏析写不起来。请换一篇完整的文章，或改用按小标题整理。"));
      return;
    }
    setChoiceBusy(true);
    setBusy(grokButton, true, "正在等助手…");
    readyStatus.append(message("已经交给北辰。要等它写完并写回这个网页。现在还没有保存。", "ok"));
    try {
      const titleHint = article.extras.replaceTitle ? "" : article.extras.title || "";
      const started = await api.appreciate(page.id, token, article.text, titleHint, "grok");
      if (!started.jobId) throw new Error("北辰没有开始。");
      const draft = await pollGrok(started.jobId);
      showAppreciation(draft, "北辰已经写回。请改一改，核对可背句是不是原文，再保存。现在还没有保存。");
    } catch (error) {
      readyStatus.append(message(error.message || "北辰没有把赏析送回网页。你可以改用启明，或按小标题整理。"));
    } finally {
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
  manualButton.addEventListener("click", runManual);

  const fileStatus = el("div");
  const fileInput = el("input", { type: "file", id: "file-input", accept: ".md,.markdown,.txt,.pdf,.doc,.docx,text/plain,application/pdf" });
  const drop = el("div", { class: "drop" }, [
    el("p", { text: "把文件拖到这里，或点击选择。支持 Markdown、PDF、Word（.doc、.docx）和纯文本（.txt）。" }),
    fileInput,
  ]);
  async function takeFile(file) {
    fileStatus.replaceChildren();
    if (!file) return;
    try {
      const loaded = await preparedUpload(file);
      stage(loaded.text, loaded.extras);
      fileStatus.append(message("已经从文档里读出文字。请对一下是不是全文，再选择怎么整理。", "ok"));
    } catch (error) {
      fileStatus.append(message(error.message || "这份文档没有读出来。"));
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
      const response = await api.fetchUrl(page.id, token, url);
      const kind = response.headers.get("X-Fetch-Kind") || "";
      const finalUrl = response.headers.get("X-Final-Url") || url;
      const contentType = response.headers.get("X-Upstream-Content-Type") || "";
      const bytes = new Uint8Array(await response.arrayBuffer());
      const loaded = await preparedFetched({ kind, bytes, finalUrl, contentType });
      stage(loaded.text, loaded.extras);
      urlStatus.append(message("已经读到全文。请对一下内容，再选择怎么整理。", "ok"));
    } catch (error) {
      const text = error instanceof ApiError ? error.message : error.message;
      urlStatus.append(message(text || "没有读到全文。请改用上传文档，或把正文直接粘贴过来。"));
    } finally {
      setBusy(fetchButton, false, "读取全文");
    }
  });

  const paste = area("paste", "", 12);
  paste.id = "paste-text";
  paste.placeholder = "在这里粘贴或打字。读入之后可以选择自动赏析，或按文中已有小标题整理。";
  const usePaste = el("button", { class: "btn btn-primary", type: "button", id: "use-paste", text: "使用这段文字" });
  const pasteStatus = el("div");
  usePaste.addEventListener("click", () => {
    pasteStatus.replaceChildren();
    const raw = paste.value.trim();
    if ([...raw].length < 10) {
      pasteStatus.append(message("请先粘贴或写下正文。"));
      return;
    }
    stage(raw, { badge: "own", note: "直接写下的文字。" });
  });

  const panels = {
    file: el("div", { role: "tabpanel", id: "panel-file" }, [drop, fileStatus]),
    url: el("div", { role: "tabpanel", id: "panel-url" }, [
      el("p", { class: "hint", text: "填写文章原文的网址。只有读到全文才会放进编辑区。如果网页要登录、只有摘要，或正文由脚本临时加载，会停下来，请改用上传或粘贴。" }),
      field("文章网址", urlInput),
      el("div", { class: "actions" }, [fetchButton]),
      urlStatus,
    ]),
    paste: el("div", { role: "tabpanel", id: "panel-paste" }, [
      el("p", { class: "hint", text: "把正文贴在这里，或直接打字。点「使用这段文字」之后，再选择自动赏析或按小标题整理。" }),
      paste,
      el("div", { class: "actions" }, [usePaste]),
      pasteStatus,
    ]),
  };
  const tabs = el("div", { class: "method-tabs", role: "tablist" });
  const buttons = [
    ["file", "上传文档"],
    ["url", "网页链接"],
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
    el("h2", { text: "先放入文章" }),
    el("p", { class: "hint", text: "三种方式任选一种。读出文字之后，可以选择自动赏析，或按文中已有小标题整理。结果先给你改，不会自动保存。" }),
    tabs,
    panels.file,
    panels.url,
    panels.paste,
    ready,
  ]);
  main.insertBefore(methods, composer);
  return { showDraft };
}

async function renderPage(main, id, mode) {
  const token = tokenFor(id);
  let result;
  try {
    result = await api.getPage(id, token);
  } catch (error) {
    document.title = "自己的页面 · 长文赏析";
    main.replaceChildren(
      el("header", { class: "hero" }, [el("h1", { text: "这一页打不开" })]),
      message(error.message || "没有找到这个页面。"),
      el("p", {}, [el("a", { href: "p.html", text: "建立自己的页面" })]),
      homeHint(),
    );
    return;
  }
  const page = result.page;
  if (token && page.canEdit) remember(page.id, page.name, token);
  document.title = `${page.name} · 长文赏析`;
  main.replaceChildren();
  const header = el("header", { class: "hero" }, [
    el("h1", { text: page.name }),
    el("p", { class: "meta-line", text: "这一页不在公开目录里。只有建立者可以修改。" }),
  ]);
  main.append(header);
  const reveal = keyReveal(page.id);
  if (reveal && page.canEdit) main.append(reveal);
  main.append(homeHint());
  main.append(el("div", { class: "actions" }, [shareButton(page.id), ownerBar(page, token)]));
  if (page.tokenStatus === "bad") main.append(message("这台设备上保存的编辑密码不对。可以在下面重新填入。"));

  if ((mode.creating || mode.editing) && !page.canEdit) {
    main.append(message("只有建立这个页面的人可以添加或修改。"));
    main.append(entryList(page));
    return;
  }
  if (mode.creating) {
    main.append(el("h2", { text: "添加一则赏析" }));
    renderEditor(main, page, token, null);
    return;
  }
  if (mode.entryId) {
    const entry = page.entries.find((item) => item.id === mode.entryId);
    if (!entry) {
      main.append(message("没有找到这一则。它可能已经删掉了。"));
      main.append(el("p", {}, [el("a", { href: `p.html?id=${encodeURIComponent(page.id)}`, text: "返回这一页" })]));
      return;
    }
    if (mode.editing) {
      main.append(el("h2", { text: "修改这则赏析" }));
      renderEditor(main, page, token, entry);
      return;
    }
    const view = el("div", { id: "entry-view" }, [renderEntry(entry)]);
    main.append(view);
    const actions = [
      shareButton(page.id, entry.id),
      el("a", { href: `p.html?id=${encodeURIComponent(page.id)}`, text: "返回这一页" }),
      el("a", { href: "index.html", text: "返回首页" }),
    ];
    if (page.canEdit) {
      actions.push(el("a", { href: `p.html?id=${encodeURIComponent(page.id)}&e=${encodeURIComponent(entry.id)}&edit=1`, text: "修改" }));
      const remove = el("button", { class: "btn btn-danger", type: "button", id: "delete-entry", text: "删除这则" });
      remove.addEventListener("click", async () => {
        if (!window.confirm("删除这则赏析？删除后不能恢复。")) return;
        remove.disabled = true;
        try {
          await api.deleteEntry(page.id, token, entry.id);
          location.href = pageHref(page.id);
        } catch (error) {
          remove.disabled = false;
          main.append(message(error.message));
        }
      });
      actions.push(remove);
    }
    main.append(el("div", { class: "pager" }, actions));
    return;
  }
  main.append(entryList(page));
  if (page.canEdit) main.append(deletePageBox(page, token));
}

async function boot() {
  const main = document.getElementById("main");
  const params = new URLSearchParams(location.search);
  const id = params.get("id") || "";
  if (!id) {
    await renderHome(main);
    return;
  }
  main.replaceChildren(el("p", { text: "正在打开…" }));
  await renderPage(main, id, {
    entryId: params.get("e") || "",
    editing: params.get("edit") === "1",
    creating: params.get("new") === "1",
  });
}

boot();
