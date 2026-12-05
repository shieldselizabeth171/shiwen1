// 思想拓展库前端筛选与检索（零依赖，纯浏览器本地过滤）。

export function normalizeQuery(value) {
  return String(value || "").trim().toLowerCase();
}

export function applySixiangFilter(root, { query = "", kind = "all", domain = "all" } = {}) {
  const q = normalizeQuery(query);
  const cards = [...root.querySelectorAll(".sixiang-card")];
  let shown = 0;

  for (const card of cards) {
    const cardKind = card.dataset.kind || "";
    const cardDomain = card.dataset.domain || "";
    const hasEssay = card.dataset.hasEssay === "1";
    const haystack = (card.dataset.search || card.textContent || "").toLowerCase();

    let visible = true;
    if (kind === "xiezuo" && cardKind !== "xiezuo") visible = false;
    else if (kind === "tuozhan" && cardKind !== "tuozhan") visible = false;
    else if (kind === "essay" && !hasEssay) visible = false;

    if (visible && domain !== "all" && cardDomain !== domain) visible = false;
    if (visible && q && !haystack.includes(q)) visible = false;

    card.hidden = !visible;
    if (visible) shown += 1;
  }

  const empty = root.querySelector("#sixiang-empty");
  if (empty) empty.hidden = shown > 0;

  const count = root.querySelector("#sixiang-count");
  if (count) {
    count.textContent = shown === cards.length
      ? `当前显示全部 ${shown} 条素材。`
      : `已筛选出 ${shown} / ${cards.length} 条素材。`;
  }

  return { shown, total: cards.length };
}

export function mountSixiangFinder(doc = document) {
  const root = doc.querySelector("#main");
  const panel = doc.querySelector("#sixiang-find");
  if (!root || !panel) return null;

  const input = panel.querySelector("#sixiang-search");
  const kindButtons = [...panel.querySelectorAll("[data-filter-kind]")];
  const domainButtons = [...panel.querySelectorAll("[data-filter-domain]")];

  const state = { query: "", kind: "all", domain: "all" };

  function syncButtons() {
    for (const btn of kindButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.filterKind === state.kind ? "true" : "false");
    }
    for (const btn of domainButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.filterDomain === state.domain ? "true" : "false");
    }
  }

  function update() {
    syncButtons();
    applySixiangFilter(root, state);
  }

  if (input) {
    input.addEventListener("input", () => {
      state.query = input.value;
      update();
    });
  }

  for (const btn of kindButtons) {
    btn.addEventListener("click", () => {
      state.kind = btn.dataset.filterKind || "all";
      update();
    });
  }

  for (const btn of domainButtons) {
    btn.addEventListener("click", () => {
      state.domain = btn.dataset.filterDomain || "all";
      update();
    });
  }

  update();
  return state;
}

if (typeof document !== "undefined" && !globalThis.SHIWEN_NO_BOOT) {
  mountSixiangFinder(document);
}
