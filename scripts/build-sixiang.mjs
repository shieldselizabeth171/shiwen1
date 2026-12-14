#!/usr/bin/env node
/**
 * 只读解析本地 `../深度思考写作/思想素材库.md` 与 `../深度思考写作/北京卷参考资料.md`，
 * 脱敏并生成「思想拓展库」静态页面：
 *   - sixiang.html
 *   - sixiang/<slug>.html（23 条每日一段 + 1 篇命题作文）
 *   - sixiang/cankao.html（脱敏公开参考页：时代接口 + 哲学关系词）
 *
 * 绝不修改 `深度思考写作/` 原稿；绝不泄露居住地、学校或私人口径备注。
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const sourceDir = resolve(repoRoot, "..", "深度思考写作");

const LIBRARY_MD = join(sourceDir, "思想素材库.md");
const REF_MD = join(sourceDir, "北京卷参考资料.md");
const OUT_DIR = join(repoRoot, "sixiang");

const ENTRY_META = {
  "2026-11-12": { slug: "20261112-hanyu-yanggen", title: "韩愈《答李翊书》：养根与速成", domain: "文学" },
  "2026-11-13": { slug: "20261113-james-attention", title: "威廉·詹姆斯《心理学原理》：注意力与经验", domain: "心理学" },
  "2026-11-14": { slug: "20261114-wenyiduo-cell", title: "闻一多《一个白日梦》：个人健全与排他", domain: "社会学" },
  "2026-11-15": { slug: "20261115-smith-pins", title: "亚当·斯密《国富论》：分工与组合", domain: "经济学" },
  "2026-11-16": { slug: "20261116-qibaishi-change", title: "齐白石“衰年变法”：调整手段与坚持目标", domain: "艺术" },
  "2026-11-17": { slug: "20261117-poincare-science", title: "庞加莱《科学与假设》：事实与概括", domain: "科学" },
  "2026-11-18": { slug: "20261118-simaguang-tongjian", title: "司马光编修《资治通鉴》：规划与功夫", domain: "历史" },
  "2026-11-19": { slug: "20261119-aurelius-retreat", title: "马可·奥勒留《沉思录》：内心退隐与秩序", domain: "哲学" },
  "2026-11-20": { slug: "20261120-caiyuanpei-pku", title: "蔡元培与“兼容并包”：原则与适配", domain: "社会学" },
  "2026-11-21": { slug: "20261121-darwin-origin", title: "达尔文《物种起源》：法则与无穷形态", domain: "科学" },
  "2026-11-22": { slug: "20261122-jianzhen-voyage", title: "鉴真东渡：航程、本愿与续航", domain: "历史" },
  "2026-11-23": { slug: "20261123-shelley-westwind", title: "雪莱《西风颂》：摧毁与保存", domain: "文学" },
  "2026-11-24": { slug: "20261124-tuyouyou-qinghao", title: "屠呦呦与青蒿素：重读古方与“点铁成金”", domain: "科学" },
  "2026-11-25": { slug: "20261125-xunzi-tianlun", title: "荀子《天论》：天人之分与制天命", domain: "哲学" },
  "2026-11-26": { slug: "20261126-zhangjian-industry", title: "张謇创办大生纱厂：生逢其时与实业", domain: "历史" },
  "2026-11-27": { slug: "20261127-rodin-art", title: "罗丹《艺术论》：性格、真实与美", domain: "艺术" },
  "2026-11-28": { slug: "20261128-frankl-attitude", title: "维克多·弗兰克尔：极点中的态度与支点", domain: "心理学" },
  "2026-11-29": { slug: "20261129-weber-politics", title: "马克斯·韦伯《以政治为业》：激情与分寸感", domain: "社会学" },
  "2026-11-30": { slug: "20261130-prometheus", title: "普罗米修斯盗火被缚：事不避难与担当", domain: "文学" },
  "2026-12-01": { slug: "20261201-seneca-shortness", title: "塞涅卡《论生命之短暂》：生命之长与使用", domain: "哲学" },
  "2026-12-02": { slug: "20261202-zhuangzi-qiushui", title: "庄子《秋水》河伯望洋：认知的边界", domain: "文学" },
  "2026-12-03": { slug: "20261203-faraday-candle", title: "法拉第《蜡烛的化学史》：等待与发光", domain: "科学" },
  "2026-12-05": { slug: "20261205-licunxu-xuhang", title: "欧阳修《五代史伶官传序》：李存勖与续航", domain: "历史" },
};

const DOMAINS = ["哲学", "文学", "历史", "科学", "心理学", "经济学", "社会学", "艺术"];

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineMd(text) {
  const tokens = [];
  let s = String(text ?? "").replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label, url) => {
    const idx = tokens.length;
    tokens.push(`<a href="${esc(url)}" rel="noopener noreferrer">${esc(label)}</a>`);
    return `\u0000LINK${idx}\u0000`;
  });
  s = esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\u0000LINK(\d+)\u0000/g, (_m, idx) => tokens[Number(idx)]);
  return s;
}

function sanitizePublicText(text) {
  return String(text ?? "")
    .replace(/（北京卷实战版）/g, "")
    .replace(/主人当天太累，未进行追问练习，委托直接成文。?/g, "")
    .replace(/主人当天没时间追问，委托直接成文。?/g, "")
    .replace(/主人当天未进行追问练习，按其要求自动成文。?/g, "")
    .replace(/主人/g, "作者")
    .replace(/北京西城高中生/g, "高中生")
    .replace(/（[^）]*学校下发[^）]*）/g, "")
    .replace(/学校下发的/g, "")
    .replace(/原卷照片/g, "公开试题")
    .replace(/2027 届本届/g, "2027 届")
    .trim();
}

function paragraphsHtml(text) {
  const blocks = String(text || "")
    .trim()
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks
    .map((block) => {
      const lines = block.split(/\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length > 1 && lines.every((l) => /^\d+[.、）)]\s*/.test(l))) {
        return `<ol>${lines.map((l) => `<li>${inlineMd(l.replace(/^\d+[.、）)]\s*/, ""))}</li>`).join("")}</ol>`;
      }
      return `<p>${lines.map((l) => inlineMd(l)).join("<br>")}</p>`;
    })
    .join("\n");
}

function parseMarkdownSections(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const sections = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (current) sections.push(current);
      current = { heading: line.slice(3).trim(), bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) sections.push(current);
  return sections.map((s) => ({
    heading: s.heading,
    body: s.bodyLines.join("\n").replace(/\n---\s*$/, "").trim(),
  }));
}

function parseRevised20261116(revisedText) {
  const getBlock = (startMarker, nextMarkers) => {
    const start = revisedText.indexOf(startMarker);
    if (start < 0) return "";
    let end = revisedText.length;
    for (const m of nextMarkers) {
      const pos = revisedText.indexOf(m, start + startMarker.length);
      if (pos >= 0 && pos < end) end = pos;
    }
    return revisedText.slice(start + startMarker.length, end).trim();
  };

  const materialBlock = getBlock("「素材」", ["「解读」"]);
  const sourceMatch = materialBlock.match(/^（([^）]+)）\s*([\s\S]*)$/);
  const source = sourceMatch ? sourceMatch[1].trim() : "";
  const sourceText = sourceMatch ? sourceMatch[2].trim() : materialBlock;
  const reading = getBlock("「解读」：", ["「写作上怎么用」"]);
  const usageRaw = getBlock("「写作上怎么用」：", ["「今日一问」"]);
  const question = getBlock("「今日一问」：", []);

  const usageItems = [];
  const nums = ["①", "②", "③", "④", "⑤"];
  for (let i = 0; i < nums.length; i += 1) {
    const from = usageRaw.indexOf(nums[i]);
    if (from < 0) continue;
    const to = i + 1 < nums.length ? usageRaw.indexOf(nums[i + 1], from + 1) : usageRaw.length;
    const chunk = usageRaw.slice(from + 1, to >= 0 ? to : usageRaw.length).trim();
    usageItems.push(chunk);
  }

  return {
    sourceLabel: "素材",
    source,
    sourceText,
    reading,
    usageItems,
    question,
    revisionNote: "",
  };
}

function parseDailyBody(date, rawBody) {
  const revSplit = rawBody.split(/\n###\s+/);
  const mainBody = revSplit[0].trim();
  const revisionHeadingAndBody = revSplit.length > 1 ? revSplit.slice(1).join("\n### ").trim() : "";

  if (date === "2026-11-16" && revisionHeadingAndBody.includes("发送校订稿")) {
    return parseRevised20261116(revisionHeadingAndBody);
  }

  const sourceHeaderMatch = mainBody.match(/^\*\*(原文|素材)\*\*（([^）]+)）：\s*\n([\s\S]*?)\n\n\*\*解读\*\*：/);
  let sourceLabel = "原文";
  let source = "";
  let sourceText = "";
  let rest = mainBody;

  if (sourceHeaderMatch) {
    sourceLabel = sourceHeaderMatch[1];
    source = sourceHeaderMatch[2].trim();
    sourceText = sourceHeaderMatch[3].trim();
    rest = mainBody.slice(sourceHeaderMatch[0].length - "**解读**：".length);
  }

  const readingMatch = rest.match(/^\*\*解读\*\*：([\s\S]*?)\n\n\*\*写作上怎么用\*\*/);
  let reading = readingMatch ? readingMatch[1].trim() : "";

  const usageMatch = rest.match(/\*\*写作上怎么用\*\*[^\n]*：\s*\n([\s\S]*?)\n\n\*\*今日一问\*\*：/);
  const usageRaw = usageMatch ? usageMatch[1].trim() : "";
  const usageItems = [];
  for (let i = 1; i <= 5; i += 1) {
    const m = usageRaw.match(new RegExp(`(?:^|\\n)${i}\\.\\s+([\\s\\S]*?)(?=\\n${i + 1}\\.\\s|$)`));
    if (m) usageItems.push(m[1].trim());
  }

  const questionMatch = rest.match(/\*\*今日一问\*\*：([\s\S]*)$/);
  let question = questionMatch ? questionMatch[1].trim() : "";

  let revisionNote = "";
  if (revisionHeadingAndBody) {
    const revLines = revisionHeadingAndBody.split("\n");
    const revBody = revLines.slice(1).join("\n").trim();

    const revReadingFull = revBody.match(/^「解读」：([^\n]+(?:\n(?!「)[^\n]+)*)/m);
    const revUsageFull = revBody.match(/^「写作上怎么用」：([^\n]+(?:\n(?!「)[^\n]+)*)/m);
    const revQuestionFull = revBody.match(/^「今日一问」：([^\n]+)/m);

    const noteParts = [];
    const revMaterialFix = revBody.match(/^「(?:素材|原文|译文|原文自译)」补正：([^\n]+(?:\n(?!「)[^\n]+)*)/m);
    if (revMaterialFix) noteParts.push(`素材与译文校订：${revMaterialFix[1].trim()}`);

    const revReadingFix = revBody.match(/^「解读」补正：([^\n]+(?:\n(?!「)[^\n]+)*)/m);
    if (revReadingFull && revReadingFull[1].trim().length > 40) {
      reading = revReadingFull[1].trim();
    } else if (revReadingFix) {
      noteParts.push(`解读校订：${revReadingFix[1].trim()}`);
    }

    if (revUsageFull) {
      const uText = revUsageFull[1].trim();
      if (!/^同当日发送稿/.test(uText)) {
        if (uText.includes("①") && uText.includes("②")) {
          const override = [];
          const nums = ["①", "②", "③", "④", "⑤"];
          for (let i = 0; i < nums.length; i += 1) {
            const from = uText.indexOf(nums[i]);
            if (from < 0) continue;
            const to = i + 1 < nums.length ? uText.indexOf(nums[i + 1], from + 1) : uText.length;
            override.push(uText.slice(from + 1, to >= 0 ? to : uText.length).trim());
          }
          if (override.length >= 4) {
            usageItems.splice(0, usageItems.length, ...override);
          } else {
            noteParts.push(`写作应用校订：${uText}`);
          }
        } else {
          noteParts.push(`写作应用校订：${uText}`);
        }
      }
    }

    if (revQuestionFull && revQuestionFull[1].trim().length > 6) {
      question = revQuestionFull[1].trim();
    }

    revisionNote = noteParts.join("\n\n");
  }

  return {
    sourceLabel,
    source,
    sourceText,
    reading,
    usageItems,
    question,
    revisionNote,
  };
}

function parseSampleEssay(body) {
  const lines = body.split("\n");
  let title = "";
  const contentLines = [];
  for (const line of lines) {
    if (line.startsWith("> ")) continue;
    if (!title && line.startsWith("### ")) {
      title = line.slice(4).trim();
      continue;
    }
    contentLines.push(line);
  }
  return {
    title,
    content: sanitizePublicText(contentLines.join("\n").trim()),
  };
}

function parseComposition(body) {
  const split = body.split(/\n###\s+缩短稿[^\n]*\n/);
  const fullPart = split[0]
    .split("\n")
    .filter((l) => !l.startsWith("> ") && !l.startsWith("### "))
    .join("\n")
    .trim();
  const shortPart = split[1]
    ? split[1].replace(/^\s*用功与有功\s*\n/, "").trim()
    : "";
  return {
    title: "用功与有功",
    subtitle: "命题作文示范 · 综合运用思想拓展库多则素材",
    materialsUsed:
      "韩愈《答李翊书》（2026-11-12）、齐白石“衰年变法”（2026-11-16）、司马光编《资治通鉴》（2026-11-18）、马克斯·韦伯《以政治为业》（2026-11-29），时代接口选用嫦娥七号推迟发射条目。",
    shortText: sanitizePublicText(shortPart),
    fullText: sanitizePublicText(fullPart),
  };
}

function extractUsageField(items, prefix) {
  const hit = items.find((item) => item.startsWith(prefix));
  if (!hit) return "";
  return hit.replace(new RegExp(`^${prefix}[：:]\\s*`), "").trim();
}

function navHtml({ prefix = "", active = "sixiang" } = {}) {
  const cur = (name) => (active === name ? ' aria-current="page"' : "");
  const brandHint = prefix ? '<span class="brand-hint">回首页</span>' : "";
  return `<nav class="site-nav" aria-label="站点导航">
  <div class="nav-inner">
    <a class="brand" href="${prefix}index.html">时文细读站${brandHint}</a>
    <ul>
      <li><a href="${prefix}index.html"${cur("index")}>目录</a></li>
      <li><a href="${prefix}timu.html"${cur("timu")}>按题找</a></li>
      <li><a href="${prefix}sixiang.html"${cur("sixiang")}>思想拓展库</a></li>
      <li><a href="${prefix}about.html"${cur("about")}>关于</a></li>
      <li><a href="${prefix}p.html"${cur("p")}>自留文库</a></li>
    </ul>
  </div>
</nav>`;
}

const FOOTER_HTML = `本库整理自本地思想素材库，赏析与写作拆解按 <a href="{{PREFIX}}LICENSE">CC BY 4.0</a> 开源。优先收录公版经典与公开史实叙述；版权期内作品仅作极短引用并注明出处。`;

function pageShell({ title, prefix = "", active = "sixiang", mainClass = "wrap", bodyHtml, extraScript = "" }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<script src="${prefix}js/theme-boot.js"></script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · 时文细读站</title>
<link rel="stylesheet" href="${prefix}css/style.css">
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
${navHtml({ prefix, active })}
<main id="main" class="${mainClass}">
${bodyHtml}
</main>
<footer class="site-foot">
  <p>${FOOTER_HTML.replace("{{PREFIX}}", prefix)}</p>
  <p class="friend-links">友情链接：<a href="https://gxwtf.cn" target="_blank" rel="noopener noreferrer">广学社</a></p>
</footer>
<script type="module" src="${prefix}js/site.js"></script>
${extraScript}
</body>
</html>
`;
}

function renderUsageSection(items) {
  const defs = [
    ["对口拆题", "对口拆题"],
    ["素材入段", "素材入段"],
    ["时代接口", "时代接口"],
    ["可迁移的思辨句", "可迁移的思辨句"],
    ["可用主题", "可用主题"],
  ];
  const blocks = [];
  for (const [label, key] of defs) {
    const raw = items.find((item) => item.startsWith(key));
    if (!raw) continue;
    const cleaned = sanitizePublicText(raw.replace(new RegExp(`^${key}(?:（[^）]*）)?[：:]\\s*`), "").trim());
    blocks.push(`  <h3>${label}</h3>\n  ${paragraphsHtml(cleaned)}`);
  }
  return `<div class="deep">\n  <h2>写作上怎么用</h2>\n${blocks.join("\n")}\n</div>`;
}

function renderEntryPage(entry, prevEntry, nextEntry) {
  const kindBadge =
    entry.kind === "xiezuo"
      ? '<span class="badge own">写作向</span>'
      : '<span class="badge full">拓展向</span>';
  const essayBadge = entry.essay ? ' <span class="badge partial">附参考成文</span>' : "";

  const revisionHtml = entry.revisionNote
    ? `<aside class="revision-note"><h3>校订补记</h3>${paragraphsHtml(sanitizePublicText(entry.revisionNote))}</aside>`
    : "";

  const essayHtml = entry.essay
    ? `<details class="sample-essay">
  <summary>展开参考成文：《${esc(entry.essay.title)}》（建议先就「今日一问」独立思考后再对照）</summary>
  <div class="sample-essay-body">
    <p class="hint">本篇为针对当日「今日一问」撰写的议论文参考稿（约 600–800 字），仅供思路与结构对照。</p>
    ${paragraphsHtml(entry.essay.content)}
  </div>
</details>`
    : "";

  const prevHtml = prevEntry
    ? `<a class="prev" href="${esc(prevEntry.slug)}.html">上一则：${esc(prevEntry.title)}</a>`
    : "<span></span>";
  const nextHtml = nextEntry
    ? `<a class="next" href="${esc(nextEntry.slug)}.html">下一则：${esc(nextEntry.title)}</a>`
    : "<span></span>";

  const bodyHtml = `  <article>
    <header class="article-head">
      <h1>${esc(entry.title)}</h1>
      <p class="read-status">${kindBadge} <span class="badge">${esc(entry.domain)}</span>${essayBadge}</p>
      <div class="source-box">
        <p><strong>日期：</strong><span class="date">${esc(entry.date)}</span>（北京时间）</p>
        <p><strong>${esc(entry.sourceLabel)}出处：</strong>${inlineMd(sanitizePublicText(entry.source))}</p>
        <p>整理自本地「思想素材库」，保留最终校订版本。</p>
      </div>
    </header>
    <section class="section">
      <h2>${esc(entry.sourceLabel)}</h2>
      ${paragraphsHtml(sanitizePublicText(entry.sourceText))}
    </section>
    <section class="section">
      <h2>解读</h2>
      ${paragraphsHtml(sanitizePublicText(entry.reading))}
    </section>
    ${revisionHtml}
    ${renderUsageSection(entry.usageItems)}
    <section class="sixiang-question">
      <h2>今日一问</h2>
      <p>${inlineMd(sanitizePublicText(entry.question))}</p>
    </section>
    ${essayHtml}
  </article>
  <div class="pager">${prevHtml}${nextHtml}</div>
  <p class="step-hint"><a href="../sixiang.html">返回思想拓展库目录</a> · <a href="cankao.html">查看时代接口与哲学关系词参考</a></p>`;

  return pageShell({
    title: `${entry.title} · 思想拓展库`,
    prefix: "../",
    active: "sixiang",
    bodyHtml,
  });
}

function renderCompositionPage(comp) {
  const bodyHtml = `  <article>
    <header class="article-head">
      <h1>命题作文示范：《${esc(comp.title)}》</h1>
      <p class="read-status"><span class="badge own">命题作文</span> <span class="badge full">多素材综合运用</span></p>
      <div class="source-box">
        <p><strong>日期：</strong><span class="date">2026-11-29</span>（北京时间）</p>
        <p><strong>题目：</strong>西城 2025 届一模议论文《用功与有功》</p>
        <p><strong>综合运用库内素材：</strong>${esc(comp.materialsUsed)}</p>
      </div>
    </header>
    <section class="section">
      <h2>考场精简稿（约 880 字）</h2>
      ${paragraphsHtml(comp.shortText)}
    </section>
    <details class="sample-essay">
      <summary>展开完整初稿（展开更详尽，供结构与论证对照）</summary>
      <div class="sample-essay-body">
        ${paragraphsHtml(comp.fullText)}
      </div>
    </details>
  </article>
  <p class="step-hint"><a href="../sixiang.html">返回思想拓展库目录</a> · <a href="cankao.html">查看时代接口与哲学关系词参考</a></p>`;

  return pageShell({
    title: `命题作文《${comp.title}》 · 思想拓展库`,
    prefix: "../",
    active: "sixiang",
    bodyHtml,
  });
}

function parseMdTable(block) {
  const lines = block
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"));
  if (lines.length < 3) return "";
  const parseRow = (line) =>
    line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => sanitizePublicText(cell.trim()));
  const headers = parseRow(lines[0]);
  const rows = lines.slice(2).map(parseRow);
  const thead = `<thead><tr>${headers.map((h) => `<th>${inlineMd(h)}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join("")}</tr>`)
    .join("")}</tbody>`;
  return `<div class="ref-table-wrap"><table class="ref-table">${thead}${tbody}</table></div>`;
}

function buildReferencePage(refMd) {
  const norm = refMd.replace(/\r\n/g, "\n");
  const sec4Start = norm.indexOf("## 四、时代接口素材");
  const sec5Start = norm.indexOf("## 五、「每日一段」选材候选池");
  const sec6Start = norm.indexOf("## 六、哲学关系词规范表达");
  const secEnd = norm.indexOf("## 附：待补清单");

  const sec4 = norm.slice(sec4Start, sec5Start).replace(/\n---\s*$/, "").trim();
  const sec6 = norm.slice(sec6Start, secEnd).replace(/\n---\s*$/, "").trim();

  const eraSubsections = [];
  const subMatches = [...sec4.matchAll(/###\s+\d+\.\d+\s+([^\n]+)\n([\s\S]*?)(?=\n###\s+|\n>\s*\*\*接口的写法提醒|$)/g)];
  for (const m of subMatches) {
    eraSubsections.push({
      heading: m[1].trim(),
      tableHtml: parseMdTable(m[2]),
    });
  }
  const eraTipMatch = sec4.match(/>\s*\*\*接口的写法提醒\*\*：([^\n]+)/);
  const eraTip = eraTipMatch ? sanitizePublicText(eraTipMatch[1].trim()) : "";

  const philoTableHtml = parseMdTable(sec6);
  const checklistMatch = sec6.match(/\*\*用词校正清单\*\*[^\n]*\n([\s\S]*)$/);
  const checklistItems = checklistMatch
    ? checklistMatch[1]
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("- "))
        .map((l) => sanitizePublicText(l.slice(2).trim()))
    : [];

  const bodyHtml = `  <header class="hero">
    <h1>写作参考：时代接口与哲学关系词</h1>
    <p class="lead">脱敏整理自配套写作参考资料，收录 2024–2026 年可核实的公开时代接口事实，以及高中议论文常用的七组哲学关系词规范表达与用词校正清单。</p>
    <p class="meta-line">来源优先新华社与中国政府网公开报道；哲学关系词依据统编高中教材框架并附自拟写作例句，不含内部样文或私人备考记录。</p>
  </header>
  <p class="step-hint"><a href="../sixiang.html">返回思想拓展库目录</a> · <a href="../timu.html">按题找材料</a></p>

  <section class="section" id="era">
    <h2>一、时代接口素材（2024–2026）</h2>
    ${eraTip ? `<div class="notice">${inlineMd(eraTip)}</div>` : ""}
    ${eraSubsections
      .map((sub) => `<h3>${esc(sub.heading)}</h3>\n${sub.tableHtml}`)
      .join("\n")}
  </section>

  <section class="section" id="philosophy">
    <h2>二、哲学关系词规范表达</h2>
    <div class="notice">总原则：哲学词是<strong>骨架，不是标签</strong>。一段话里最多点一个术语，后面必须接具体的机制解释；光写「这体现了量变与质变的辩证关系」，等于没写。</div>
    ${philoTableHtml}
    <h3>用词校正清单</h3>
    <div class="deep">
      <ul>
        ${checklistItems.map((item) => `<li>${inlineMd(item)}</li>`).join("\n        ")}
      </ul>
    </div>
  </section>
  <p class="step-hint"><a href="../sixiang.html">返回思想拓展库目录</a></p>`;

  return pageShell({
    title: "写作参考：时代接口与哲学关系词 · 思想拓展库",
    prefix: "../",
    active: "sixiang",
    mainClass: "wrap wide",
    bodyHtml,
  });
}

function buildIndexPage(entries, comp) {
  const totalEssays = entries.filter((e) => e.essay).length;

  const domainButtons = DOMAINS.map(
    (d) => `<button type="button" data-filter-domain="${esc(d)}" aria-pressed="false">${esc(d)}</button>`,
  ).join("");

  const cardsHtml = [...entries]
    .reverse()
    .map((entry) => {
      const kindLabel = entry.kind === "xiezuo" ? "写作向" : "拓展向";
      const kindBadge =
        entry.kind === "xiezuo"
          ? '<span class="badge own">写作向</span>'
          : '<span class="badge full">拓展向</span>';
      const essayBadge = entry.essay ? ' <span class="badge partial">附参考成文</span>' : "";
      const sentence = sanitizePublicText(extractUsageField(entry.usageItems, "可迁移的思辨句"));
      const duikou = sanitizePublicText(extractUsageField(entry.usageItems, "对口拆题")).split("。")[0];
      const searchBlob = [
        entry.date,
        entry.title,
        entry.domain,
        kindLabel,
        entry.source,
        duikou,
        sentence,
        entry.question,
      ].join(" ");

      return `  <section class="issue sixiang-card" data-kind="${esc(entry.kind)}" data-domain="${esc(entry.domain)}" data-has-essay="${entry.essay ? "1" : "0"}" data-search="${esc(searchBlob)}">
    <h3><a href="sixiang/${esc(entry.slug)}.html">${esc(entry.title)}</a> ${kindBadge} <span class="badge">${esc(entry.domain)}</span>${essayBadge}</h3>
    <p class="meta-line sixiang-meta"><span class="date">${esc(entry.date)}</span>${duikou ? ` · 对口：${esc(duikou)}` : ""}</p>
    ${sentence ? `<p class="issue-desc">${inlineMd(sentence)}</p>` : ""}
    <p class="together"><span class="together-label">今日一问：</span>${inlineMd(sanitizePublicText(entry.question))}</p>
  </section>`;
    })
    .join("\n");

  const bodyHtml = `  <header class="hero">
    <h1>思想拓展库</h1>
    <p class="lead">收录每日精读的古今思想原文与人物典故，拆解解读、对口思路、入段方法、时代接口与可迁移思辨句，并附「今日一问」与参考成文，与公开目录的当代时文互为补充。</p>
    <p class="meta-line">目前收录 ${entries.length} 条经典与人物素材（其中 ${totalEssays} 条附参考成文），另收 1 篇多素材综合命题作文示范，按时间倒序排列。</p>
  </header>

  <div class="notice">本库整理自本地思想素材库，优先收录公版经典与公开史实叙述；版权期内作品仅作极短引用并注明出处。笔记按 CC BY 4.0 开源。</div>

  <section class="library-intro">
    <h2>配套写作参考：时代接口与哲学关系词</h2>
    <p>集中整理 2024–2026 年可核实的公开时代接口事实，以及高中议论文常用的七组哲学关系词规范表达与用词校正清单。</p>
    <p class="library-open"><a href="sixiang/cankao.html">打开写作参考页</a></p>
  </section>

  <section class="timu-find" id="sixiang-find" aria-label="筛选思想拓展库">
    <p>
      <label for="sixiang-search">按关键词检索（作者、作品、对口题、思辨句或问题）</label>
      <input type="search" id="sixiang-search" placeholder="例如：韩愈、降噪、续航、分工、内因……">
    </p>
    <fieldset>
      <legend>按类型筛选</legend>
      <div class="timu-options">
        <button type="button" data-filter-kind="all" aria-pressed="true">全部</button>
        <button type="button" data-filter-kind="xiezuo" aria-pressed="false">写作向</button>
        <button type="button" data-filter-kind="tuozhan" aria-pressed="false">拓展向</button>
        <button type="button" data-filter-kind="essay" aria-pressed="false">含参考成文</button>
      </div>
    </fieldset>
    <fieldset>
      <legend>按领域筛选</legend>
      <div class="timu-options">
        <button type="button" data-filter-domain="all" aria-pressed="true">全部领域</button>
        ${domainButtons}
      </div>
    </fieldset>
    <p class="meta-line" id="sixiang-count" style="margin:0.85rem 0 0;">当前显示全部 ${entries.length} 条素材。</p>
  </section>

  <h2>每日一段（共 ${entries.length} 条）</h2>
  <p class="timu-empty" id="sixiang-empty" hidden>没有符合筛选条件的素材，请换一个关键词或切换筛选条件。</p>
${cardsHtml}

  <h2>综合命题作文示范</h2>
  <section class="issue">
    <h3><a href="sixiang/20261129-yonggong.html">《${esc(comp.title)}》</a> <span class="badge own">命题作文</span> <span class="badge full">多素材综合</span></h3>
    <p class="issue-desc">${esc(comp.materialsUsed)}</p>
  </section>`;

  return pageShell({
    title: "思想拓展库",
    prefix: "",
    active: "sixiang",
    mainClass: "wrap wide",
    bodyHtml,
    extraScript: '<script type="module" src="js/sixiang.js"></script>',
  });
}

function main() {
  const libMd = readFileSync(LIBRARY_MD, "utf8");
  const refMd = readFileSync(REF_MD, "utf8");
  const sections = parseMarkdownSections(libMd);

  const entriesByDate = new Map();
  const essaysByDate = new Map();
  let composition = null;

  for (const sec of sections) {
    if (sec.heading.startsWith("命题作文")) {
      composition = parseComposition(sec.body);
      continue;
    }
    const essayMatch = sec.heading.match(/^(\d{4}-\d{2}-\d{2})\s*·\s*成文/);
    if (essayMatch) {
      essaysByDate.set(essayMatch[1], parseSampleEssay(sec.body));
      continue;
    }
    const dailyMatch = sec.heading.match(/^(\d{4}-\d{2}-\d{2})\s*·\s*([^（]+)（(写作向|拓展向)）(.*)/);
    if (dailyMatch) {
      const date = dailyMatch[1];
      const kind = dailyMatch[3] === "写作向" ? "xiezuo" : "tuozhan";
      const suffix = dailyMatch[4] || "";
      if (date === "2026-11-30" && !suffix.includes("再次更换稿")) {
        continue;
      }
      const meta = ENTRY_META[date];
      if (!meta) throw new Error(`Missing ENTRY_META for ${date}`);
      const parsed = parseDailyBody(date, sec.body);
      entriesByDate.set(date, {
        date,
        slug: meta.slug,
        title: meta.title,
        domain: meta.domain,
        kind,
        ...parsed,
        essay: null,
      });
    }
  }

  const entries = [...entriesByDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of entries) {
    if (essaysByDate.has(entry.date)) {
      entry.essay = essaysByDate.get(entry.date);
    }
  }

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  for (let i = 0; i < entries.length; i += 1) {
    const html = renderEntryPage(entries[i], entries[i - 1] || null, entries[i + 1] || null);
    writeFileSync(join(OUT_DIR, `${entries[i].slug}.html`), html, "utf8");
  }

  if (composition) {
    writeFileSync(join(OUT_DIR, "20261129-yonggong.html"), renderCompositionPage(composition), "utf8");
  }

  writeFileSync(join(OUT_DIR, "cankao.html"), buildReferencePage(refMd), "utf8");
  writeFileSync(join(repoRoot, "sixiang.html"), buildIndexPage(entries, composition), "utf8");

  console.log(
    `Generated sixiang.html + ${entries.length} entries (${entries.filter((e) => e.essay).length} with essays) + 1 composition + cankao.html`,
  );
}

main();
