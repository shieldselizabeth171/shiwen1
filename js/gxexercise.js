import { GXEXERCISE_ESSAYS, GXEXERCISE_SOURCE } from "./gxexercise-data.js";

const DISTRICT_PRIORITY = [
  "北京卷",
  "海淀",
  "西城",
  "东城",
  "朝阳",
  "丰台",
  "石景山",
  "昌平",
  "顺义",
  "房山",
  "通州",
  "门头沟",
  "延庆",
  "怀柔",
  "平谷",
  "密云",
  "燕山",
  "北京其他",
];

const EXAM_PRIORITY = [
  "高考真题",
  "二模",
  "一模",
  "上期末",
  "下期末",
  "期末",
  "上期中",
  "期中",
  "模拟",
];

const RECENT_YEARS = ["2026", "2025", "2024", "2023", "2022", "2021"];

export function normalizeGxSearch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[「」“”"『』《》'‘’\s]/g, "");
}

function essaySearchText(essay) {
  return [
    essay.year,
    essay.district,
    essay.examType,
    essay.title,
    essay.source,
    ...(Array.isArray(essay.promptTitles) ? essay.promptTitles : []),
    essay.promptText,
  ]
    .filter(Boolean)
    .join(" ");
}

export function filterGxEssays(essays, { query = "", district = "all", exam = "all", year = "all" } = {}) {
  const needle = normalizeGxSearch(query);
  return (Array.isArray(essays) ? essays : []).filter((essay) => {
    if (district !== "all" && essay.districtId !== district) return false;
    if (exam !== "all" && essay.examType !== exam) return false;
    if (year === "earlier") {
      if (Number(essay.year || 0) > 2020) return false;
    } else if (year !== "all" && String(essay.year || "") !== year) {
      return false;
    }
    if (needle && !normalizeGxSearch(essaySearchText(essay)).includes(needle)) return false;
    return true;
  });
}

function collectDistrictOptions(essays) {
  const seen = new Map();
  for (const essay of essays) {
    if (essay.districtId && essay.district && !seen.has(essay.districtId)) {
      seen.set(essay.districtId, essay.district);
    }
  }
  return [...seen.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => {
      const idxA = DISTRICT_PRIORITY.indexOf(a.label);
      const idxB = DISTRICT_PRIORITY.indexOf(b.label);
      return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
    });
}

function collectExamOptions(essays) {
  const seen = new Set();
  for (const essay of essays) {
    if (essay.examType) seen.add(essay.examType);
  }
  return [...seen].sort((a, b) => {
    const idxA = EXAM_PRIORITY.indexOf(a);
    const idxB = EXAM_PRIORITY.indexOf(b);
    return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
  });
}

function collectYearOptions(essays) {
  const years = new Set(essays.map((essay) => String(essay.year || "")).filter(Boolean));
  const options = [];
  for (const year of RECENT_YEARS) {
    if (years.has(year)) options.push({ value: year, label: year });
  }
  if ([...years].some((year) => Number(year) <= 2020)) {
    options.push({ value: "earlier", label: "2020 及更早" });
  }
  return options;
}

function collectMatchedCatalogKeys(doc) {
  const keys = new Set();
  const cards = doc.querySelectorAll?.("#timu-app .timu-group .issue") || [];
  for (const card of cards) {
    const districtId = card.dataset?.district || "";
    const year = card.dataset?.year || "";
    if (!districtId || districtId === "quanguo" || !year) continue;
    const heading = card.querySelector("h3")?.textContent || "";
    const match = heading.match(/《([^》]+)》/);
    if (!match) continue;
    keys.add(`${districtId}|${year}|${normalizeGxSearch(match[1])}`);
  }
  return keys;
}

function hasMatchingCatalogEssay(essay, matchedKeys) {
  if (!matchedKeys.size || !Array.isArray(essay.promptTitles)) return false;
  return essay.promptTitles.some((title) =>
    matchedKeys.has(`${essay.districtId}|${essay.year}|${normalizeGxSearch(title)}`),
  );
}

function formatHeading(essay) {
  const base =
    essay.district === "北京卷"
      ? `${essay.year} 年北京高考真题`
      : `${essay.year} 年北京${essay.district}${essay.examType}`;
  if (Array.isArray(essay.promptTitles) && essay.promptTitles.length) {
    return `${base}：${essay.promptTitles.map((title) => `《${title}》`).join(" / ")}`;
  }
  return base;
}

function renderFilterButtons(doc, container, options, attrName, allLabel = "全部") {
  if (!container) return [];
  const buttons = [];
  const makeButton = (value, label, pressed) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.setAttribute(attrName, value);
    btn.setAttribute("aria-pressed", pressed ? "true" : "false");
    btn.textContent = label;
    container.appendChild(btn);
    buttons.push(btn);
  };
  container.replaceChildren();
  makeButton("all", allLabel, true);
  for (const option of options) {
    if (typeof option === "string") makeButton(option, option, false);
    else makeButton(option.id ?? option.value, option.label, false);
  }
  return buttons;
}

function pressOnly(buttons, active) {
  for (const button of buttons) {
    button.setAttribute("aria-pressed", button === active ? "true" : "false");
  }
}

function createEssayCard(doc, essay, matchedKeys) {
  const card = doc.createElement("article");
  card.className = "gx-card";
  card.setAttribute("data-gx-id", essay.id);
  card.setAttribute("data-gx-district", essay.districtId);
  card.setAttribute("data-gx-exam", essay.examType);
  card.setAttribute("data-gx-year", essay.year);

  const heading = doc.createElement("h3");
  heading.textContent = formatHeading(essay);
  card.appendChild(heading);

  const meta = doc.createElement("p");
  meta.className = "gx-meta";
  const badges = [essay.district, essay.examType, `${essay.year} 年`];
  if (essay.grade) badges.push(essay.grade);
  for (const text of badges) {
    const span = doc.createElement("span");
    span.className = "badge";
    span.textContent = text;
    meta.appendChild(span);
  }
  if (hasMatchingCatalogEssay(essay, matchedKeys)) {
    const matchedBadge = doc.createElement("span");
    matchedBadge.className = "badge full";
    matchedBadge.textContent = "本站已有对口赏析";
    meta.appendChild(matchedBadge);
  }
  card.appendChild(meta);

  const details = doc.createElement("details");
  details.className = "gx-detail";
  const summary = doc.createElement("summary");
  summary.textContent = "查看完整题干";
  details.appendChild(summary);

  const promptWrap = doc.createElement("div");
  promptWrap.className = "gx-prompt";
  const paragraphs = String(essay.promptText || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const paragraph of paragraphs) {
    const p = doc.createElement("p");
    p.textContent = paragraph;
    promptWrap.appendChild(p);
  }
  details.appendChild(promptWrap);
  card.appendChild(details);

  const sourceLine = doc.createElement("p");
  sourceLine.className = "timu-source";
  sourceLine.appendChild(doc.createTextNode(`数据来源：${GXEXERCISE_SOURCE.name} · `));
  const link = doc.createElement("a");
  link.href = essay.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "在广学题库查看原题";
  sourceLine.appendChild(link);
  card.appendChild(sourceLine);

  return card;
}

export function mountGxBank(doc = document, essays = GXEXERCISE_ESSAYS) {
  const section = doc.querySelector("#gxexercise-bank");
  const list = doc.querySelector("#gx-list");
  if (!section || !list) return null;

  const form = section.querySelector(".gx-find");
  const input = doc.querySelector("#gx-q");
  const status = doc.querySelector("#gx-status");
  const empty = doc.querySelector("#gx-empty");
  const districtWrap = doc.querySelector("#gx-districts");
  const examWrap = doc.querySelector("#gx-exams");
  const yearWrap = doc.querySelector("#gx-years");

  const matchedKeys = collectMatchedCatalogKeys(doc);
  const districtButtons = renderFilterButtons(doc, districtWrap, collectDistrictOptions(essays), "data-gx-district");
  const examButtons = renderFilterButtons(doc, examWrap, collectExamOptions(essays), "data-gx-exam");
  const yearButtons = renderFilterButtons(doc, yearWrap, collectYearOptions(essays), "data-gx-year");

  const state = {
    query: "",
    district: "all",
    exam: "all",
    year: "all",
    shown: essays.length,
    total: essays.length,
  };

  function paint() {
    state.query = input ? input.value : "";
    const filtered = filterGxEssays(essays, state);
    state.shown = filtered.length;

    list.replaceChildren();
    for (const essay of filtered) {
      list.appendChild(createEssayCard(doc, essay, matchedKeys));
    }

    if (empty) {
      if (filtered.length === 0) empty.removeAttribute("hidden");
      else empty.setAttribute("hidden", "");
    }

    if (status) {
      const idle =
        normalizeGxSearch(state.query) === "" &&
        state.district === "all" &&
        state.exam === "all" &&
        state.year === "all";
      status.textContent = idle
        ? `共收录 ${state.total} 道北京语文作文题（数据来源于${GXEXERCISE_SOURCE.name}，同步于 ${GXEXERCISE_SOURCE.syncedAt}）。`
        : `当前显示 ${state.shown} / ${state.total} 道北京语文作文题（数据来源于${GXEXERCISE_SOURCE.name}）。`;
    }
    return { shown: state.shown, total: state.total };
  }

  input?.addEventListener("input", paint);
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    paint();
  });

  for (const button of districtButtons) {
    button.addEventListener("click", () => {
      state.district = button.getAttribute("data-gx-district") || "all";
      pressOnly(districtButtons, button);
      paint();
    });
  }
  for (const button of examButtons) {
    button.addEventListener("click", () => {
      state.exam = button.getAttribute("data-gx-exam") || "all";
      pressOnly(examButtons, button);
      paint();
    });
  }
  for (const button of yearButtons) {
    button.addEventListener("click", () => {
      state.year = button.getAttribute("data-gx-year") || "all";
      pressOnly(yearButtons, button);
      paint();
    });
  }

  paint();
  return { paint, state };
}

if (!globalThis.SHIWEN_NO_BOOT && typeof document !== "undefined" && document.querySelector?.("#gxexercise-bank")) {
  mountGxBank(document);
}
