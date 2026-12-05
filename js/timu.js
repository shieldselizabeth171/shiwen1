const DUOKOU_RE = /对口\s*(东城|西城|海淀|朝阳)?\s*(\d{4})\s*年\s*(北京高考|\d{1,2}\s*月\s*(?:期末|期中|一模|二模))\s*《([^》]+)》/g;

export const DISTRICT_IDS = {
  北京: "beijing",
  东城: "dongcheng",
  西城: "xicheng",
  海淀: "haidian",
  朝阳: "chaoyang",
};

export const DISTRICT_LABELS = {
  北京: "北京卷",
  东城: "东城",
  西城: "西城",
  海淀: "海淀",
  朝阳: "朝阳",
};

const DISTRICT_ORDER = Object.keys(DISTRICT_IDS);

export function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[「」“”"『』《》\s]/g, "");
}

export function textMatches(haystack, query) {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  return normalizeSearchText(haystack).includes(needle);
}

export function normalizeTitle(title) {
  return normalizeSearchText(title);
}

export function displayTitle(title) {
  return String(title || "").replaceAll("“", "「").replaceAll("”", "」");
}

function plainText(value) {
  return String(value || "").replace(/<[^>]+>/g, "");
}

export function extractDuikouText(html) {
  const match = String(html).match(/<h3>对口拆题<\/h3>\s*<p>([\s\S]*?)<\/p>/);
  if (!match) return "";
  return match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function duikouMatches(text) {
  const plain = plainText(text);
  return [...plain.matchAll(DUOKOU_RE)].map((match) => ({
    district: match[1] || (match[3].replace(/\s+/g, "") === "北京高考" ? "北京" : ""),
    year: match[2],
    exam: match[3].replace(/\s+/g, ""),
    title: match[4].trim(),
  }));
}

export function parseDuikou(text) {
  const found = duikouMatches(text);
  if (!found.length) return null;
  const question = found[0];
  if (!question.district) return null;
  return question;
}

export function questionKey(question) {
  return `${question.district}|${question.year}|${question.exam}|${normalizeTitle(question.title)}`;
}

export function questionHeading(question) {
  const title = `《${displayTitle(question.title)}》`;
  if (question.exam === "北京高考") return `${question.year} 年北京高考${title}`;
  const exam = question.exam.replace(/(\d+)月/, "$1 月");
  return `${question.district} ${question.year} 年 ${exam}${title}`;
}

export function buildQuestionIndex(items) {
  const map = new Map();
  for (const item of items) {
    const question = parseDuikou(item.duikouText);
    if (!question) continue;
    const key = questionKey(question);
    if (!map.has(key)) map.set(key, { ...question, essays: [] });
    map.get(key).essays.push({ href: item.href, title: item.title });
  }
  return [...map.values()].sort(compareQuestions);
}

function monthOf(exam) {
  const match = String(exam).match(/(\d+)月/);
  return match ? Number(match[1]) : 0;
}

function compareQuestions(a, b) {
  const district = DISTRICT_ORDER.indexOf(a.district) - DISTRICT_ORDER.indexOf(b.district);
  if (district) return district;
  if (a.year !== b.year) return Number(b.year) - Number(a.year);
  return monthOf(b.exam) - monthOf(a.exam);
}

export function writingNotes(text) {
  const plain = plainText(text);
  return [...plain.matchAll(/写《([^》]+)》[^。；]*/g)].map((match) => ({
    title: match[1],
    note: match[0],
  }));
}

export function notesForQuestion(question, notes) {
  const key = normalizeTitle(question.title);
  return notes.filter((note) => normalizeTitle(note.title) === key);
}

export function cardSearchText(card) {
  const group = card.closest(".timu-group");
  const heading = group?.querySelector("h2")?.textContent || "";
  return `${heading} ${card.textContent || ""}`;
}

function setHidden(element, hidden) {
  if (hidden) element.setAttribute("hidden", "");
  else element.removeAttribute("hidden");
}

export function applyTimuFilter(root, { query = "", district = "all", year = "all" } = {}) {
  const cards = [...root.querySelectorAll(".timu-group .issue")];
  let shown = 0;
  for (const card of cards) {
    const districtOk = district === "all" || card.dataset.district === district;
    const yearOk = year === "all" || card.dataset.year === year;
    const visible = districtOk && yearOk && textMatches(cardSearchText(card), query);
    setHidden(card, !visible);
    if (visible) shown += 1;
  }
  for (const group of root.querySelectorAll(".timu-group")) {
    const anyVisible = [...group.querySelectorAll(".issue")].some((card) => !card.hasAttribute("hidden"));
    setHidden(group, !anyVisible);
  }
  const empty = root.querySelector("#timu-empty");
  if (empty) setHidden(empty, shown !== 0);
  return { shown, total: cards.length };
}

function pressOnly(buttons, current) {
  for (const button of buttons) {
    button.setAttribute("aria-pressed", button === current ? "true" : "false");
  }
}

export function mountTimuFinder(doc = document) {
  const root = doc.querySelector("#timu-app");
  const form = doc.querySelector(".timu-find");
  if (!root || !form) return null;
  const input = form.querySelector('input[type="search"]');
  const status = doc.querySelector("#timu-status");
  const initialStatus = status ? status.textContent : "";
  const districtButtons = [...form.querySelectorAll("button[data-district]")];
  const yearButtons = [...form.querySelectorAll("button[data-year]")];
  let district = districtButtons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.district || "all";
  let year = yearButtons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.year || "all";

  function paint() {
    const result = applyTimuFilter(root, { query: input ? input.value : "", district, year });
    if (!status) return result;
    const idle = normalizeSearchText(input?.value) === "" && district === "all" && year === "all";
    status.textContent = idle ? initialStatus : `显示出 ${result.shown} 道题。`;
    return result;
  }

  input?.addEventListener("input", paint);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    paint();
  });
  for (const button of districtButtons) {
    button.addEventListener("click", () => {
      district = button.dataset.district || "all";
      pressOnly(districtButtons, button);
      paint();
    });
  }
  for (const button of yearButtons) {
    button.addEventListener("click", () => {
      year = button.dataset.year || "all";
      pressOnly(yearButtons, button);
      paint();
    });
  }
  return { paint };
}

if (typeof document !== "undefined" && document.querySelector?.("#timu-app")) {
  mountTimuFinder(document);
}
