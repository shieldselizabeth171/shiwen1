# Shiwen Close-Reading Studio (时文细读站)

A full-stack Chinese close-reading and argumentative writing platform for senior secondary students, pairing a static GitHub Pages frontend with Cloudflare Workers, D1 (SQLite), and multi-tier AI analysis.

- **Live Site:** <https://shieldselizabeth171.github.io/shiwen1/>
- **Source Repository:** <https://github.com/shieldselizabeth171/shiwen1>
- **Chinese Documentation:** [中文详细文档与更新记录](#时文细读站)

## English Overview & Architecture

### Problem & Product
Standard high school essay preparation often relies on memorizing generic templates and recycled quotes. Shiwen Close-Reading Studio reframes recent editorials, interviews, and essays into structured critical reading notes and transferable exam prompts, and also lets students create private study libraries to import texts, run structured analysis, export documents locally, and share read-only links. The site was built from daily study needs and adopted by classmates for regular reading practice.

### Key Engineering Highlights & Code Map
- **Usable-Security Personal Library Auth** ([`worker/src/security.js`](worker/src/security.js), [`worker/schema.sql`](worker/schema.sql)): Replaced opaque external random keys with a 1-to-1 binding between a user-chosen library name and edit password (`page_passwords`), implemented via `SHA-256` lookup (`passwordLookup`) and salted `AES-GCM` token wrapping (`wrapEditToken` / `unwrapEditToken`). Read-only share links expose no password or edit token, and URL fetching enforces constant-time token checks (`safeEqual`) and SSRF private-IP filtering (`isBlockedHost`, `assertPublicHttpUrl`).
- **Three-Tier AI Analysis Pipeline** ([`worker/src/appreciate.js`](worker/src/appreciate.js), [`worker/src/beichen.js`](worker/src/beichen.js), [`worker/src/grok.js`](worker/src/grok.js), [`js/local-ai.js`](js/local-ai.js)):
  1. **Qiming:** Cloudflare Workers AI (`@cf/zai-org/glm-4.7-flash`) invoked through server-side AI bindings with zero client-side key exposure.
  2. **Beichen:** Direct OpenAI-compatible cloud LLM API (default Google AI Studio Gemini) with async Grok Bot webhook fallback and D1-persisted job polling and reload recovery (`appreciate_jobs`).
  3. **Fuxing:** Browser-to-local OpenAI-compatible inference (Ollama or LM Studio) keeping user endpoints and keys strictly on-device.
- **Anti-Hallucination Prompt Grounding & Structured Corpus** ([`worker/src/brief.js`](worker/src/brief.js), [`timu.html`](timu.html), [`sixiang.html`](sixiang.html)): Grounds automated analysis prompts in an inverted index of 26 Beijing and National Gaokao prompts (2019–2026), alongside 26 curated essay studies ([`essays/`](essays/)), 8 thematic comparative dossiers ([`hedu/`](hedu/)), and 25 extended reference texts ([`sixiang/`](sixiang/)).
- **Multi-Format Ingestion & Local Document Export** ([`js/files.js`](js/files.js), [`js/ocr.js`](js/ocr.js), [`js/export-doc.js`](js/export-doc.js), [`js/docx.js`](js/docx.js)): Supports `.md`, `.txt`, `.pdf`, `.doc`, and `.docx` uploads, 5 MB Worker HTML text extraction with login-wall and stub rejection, in-browser Simplified Chinese OCR with manual review before saving, heuristic heading detection, and client-side PDF/Word export with CJK punctuation line-break protection.

### Testing & Local Verification
- **Development Workflow:** Designed, specified, deployed, and manually QA-tested through an AI-agent-assisted workflow (Grokbot prototyping to Antigravity modular iteration), combining structured requirement specification with cross-device verification.
- **140 automated tests across 20 test suites** ([`test/`](test/)) using Node's built-in `node:test`, `linkedom`, and `puppeteer-core`, paired with manual cross-device QA across desktop, tablet split-screen, and mobile viewports.
- Run tests and local API preview:

```bash
npm install
npm test
node server/local.mjs
```

---

# 时文细读站

高中语文时文赏析笔记的静态网站。面向高三议论文写作，把近年时评、访谈和通讯读成可迁移的思考材料。

## 这是什么

- 每则赏析保留：来源、核心观点、叙述要点、可背句、写法提示、这一则可以怎么用。
- 同一期「时文三则」另有同题共读。
- 额外增加对口拆题、素材入段、时代接口、可迁移的思辨句、可用主题、今日一问，便于把时文接到北京卷议论文上。
- 本项目只收中文时文。不收录英文文章，也不收录社交平台（如 X）上的英文帖。

## 版权

- 赏析笔记按 [CC BY 4.0](LICENSE) 开源。
- 原文版权归原作者和原媒体。本站不转载全文，只作适量短引，并提供原文链接。请点击链接阅读全文。

## 自己的页面

公开目录仍然只放已经整理好的 27 则赏析。同学可以另建页面，自己添加内容，再用链接分享。那些内容只在各自的页面上，不会写进本仓库，也不会出现在目录、关于页或同题共读里。

打开导航中的「自留文库」，可以选择「登录已有文库」或「创建新文库」。已有文库的人仍可再创建一个。

创建时自己设一个编辑密码，至少 6 个字符，且不能和别人重复。系统仍会生成编辑密钥，但页面不把它显示出来。分享链接不含密码，也不含密钥。密码和密钥都只以哈希或加密形式保存在数据库里。

换浏览器或清除本站数据后，选择「登录已有文库」，填写文库当前的名称和编辑密码。名称与密码须同时正确，才会进入该文库，并在这台浏览器中记住。只对一项时，页面只提示「文库名称或编辑密码不正确」，不说明是名称错了还是密码错了。若修改过名称，须填写修改后的名称。系统生成的旧版长密钥不能当作登录密码；打开分享链接后，仍可点「我是创建者，在此设备上继续编辑」，输入该密钥以恢复编辑。

登录或创建成功后，该文库会出现在「本浏览器中已打开过的文库」中。只有这台已记住密码的浏览器，或在分享页面输入正确编辑密码（旧页面仍可用当时的编辑密钥）的人，可以增删改。

登录接口在保存服务里。这次改了保存服务 Worker，合并后需要重新部署保存服务，否则线上登录接口还不可用。

添加一则时有四种方式：

- 上传文档：Markdown（.md）、纯文本（.txt）、PDF、Word（.doc、.docx）。
- 网页链接：由保存服务下载网页源代码（上限约 5 MB）。HTML 会先去掉脚本、样式和图片、视频，只把正文文字传回；PDF、Word 与纯文本仍在浏览器中提取。读不全（需要登录、只有摘要或片段，或正文靠脚本才出现）会用中文说明原因，并请改用上传或粘贴，不会把残缺正文当成全文保存。
- 截图或照片：在浏览器里识别图片中的简体中文。识别结果先给人改，确认前不保存，也不会自动调用北辰。识别明显不全时会说明，不当成全文。
- 直接粘贴或打字。

四种方式读出文字后，都会自动识别小标题。若认出至少两个赏析栏目，即填入对应栏目，供核对后保存；认不出时，仍可选择启明、辅星、北辰，或按小标题整理。编号、括号、同一行冒号和常见近义说法都可以识别。

「辅星」只在这台浏览器里调用用户自己的 OpenAI 兼容接口（如 Ollama、LM Studio）。接口地址和密钥不会发给保存服务。若浏览器拦住了本机连接，可复制提示词，再把模型回复贴回来。手机和平板通常连不到电脑里的辅星。

已保存的一则或整本文库，可以在本机导出 PDF 或 Word，不把文库内容上传到转换网站。公开目录里打开的一则赏析也可以导出。

导航中的「深色 / 浅色」会记住选择。第一次打开仍是原来的浅色纸张，不会按系统主题自动切换。

若小标题未能识别，读到文章之后仍可选择自动赏析。保存服务会用 Cloudflare Workers AI 按本站栏目写一版，先放进预览和编辑区，改完再保存，不会自动保存。额度用完或调用失败时，页面用中文说明，原来的「按小标题整理」仍可用。模型是 `@cf/zai-org/glm-4.7-flash`（智谱 GLM-4.7-Flash），走 Worker 的 AI binding，不把密钥写进前端。系统提示里写的是「文章视频分析」那套写法，并附上北京高考和四区高三的对口题池，以及罗博深那则完整样例。对口拆题只能从题池里选，不编题干；西城、东城期中不当成区统考。样例只学写法，不把其中的句子抄进新文章。

### 站长部署（免费，做一次）

用 Cloudflare 的免费计划即可，不要升级付费。不需要把密钥写进仓库。

1. 注册 Cloudflare 账号：<https://dash.cloudflare.com/sign-up>
2. 安装 Node.js 20 或更新版本。在本仓库的 `worker` 目录执行：

```bash
cd worker
npx wrangler@latest login
npx wrangler@latest d1 create shiwen-pages
```

3. 把命令输出的 `database_id` 填进 `worker/wrangler.toml`，替换那串全 0 的占位符。
4. 如果第一次部署要求设置 workers.dev 子域，在 Cloudflare 控制台里选一个免费子域即可。
5. 建表并发布：

```bash
npx wrangler@latest d1 execute shiwen-pages --remote --file=schema.sql
npx wrangler@latest deploy
```

6. 复制终端里的 `https://shiwen-pages.<子域>.workers.dev`。
7. 打开仓库根目录的 `js/config.js`，把 `window.SHIWEN_API_BASE` 改成这个地址，末尾不要斜杠。这个地址不是密钥，可以提交。
8. 把改过的 `worker/wrangler.toml` 和 `js/config.js` 提交到 `main`。GitHub Pages 仍从 main 分支根目录发布，不用改 Pages 设置。

`npx wrangler login` 的登录信息留在你自己的电脑上。不要提交编辑密钥、Cloudflare 令牌或 `.env`。

自留文库存在这个免费数据库里。Worker 负责保存、抓取公开网页，以及自动赏析。它不提供目录列表，所以别人的页面不会出现在本站目录中。

### 接上自动赏析（仍用免费计划）

仓库里的 `worker/wrangler.toml` 已经写了 `[ai] binding = "AI"`。上线还要你自己做这几步，不要升级到付费 Workers 套餐：

1. 确认 Cloudflare 账号仍是免费 Workers 计划。不要开通付费，也不要改用必须绑定支付方式才能调用的模型。
2. 打开 `worker/wrangler.toml`，确认 `database_id` 是线上正在用的那个库。如果还是全 0 的占位符，先换成当时 `wrangler d1 create` 输出的 id。不要把占位符部署上去。
3. 在 `worker` 目录执行 `npx wrangler@latest deploy`。这次部署会给现有 Worker 加上 Workers AI 绑定。不需要把密钥写进仓库或 `js/config.js`。
4. 不要改 GitHub Pages 设置。`js/config.js` 里的地址不用为这个功能修改。
5. 用自己的页面添加一则，读到文章后点「启明」。免费额度是每天 10,000 Neurons，按 UTC 零点恢复。用完或调用失败时，页面会用中文说明，仍可「按小标题整理」。

### 接上「北辰」（Google AI Studio 云端 API，保留旧 Grok 兜底）

自留文库还有一路「北辰」。现在支持优先直连 **Google AI Studio（或任意 OpenAI 兼容云端模型 API）**，并保留原有的 Grok Bot webhook 作为兜底。仍不升级 Cloudflare 付费套餐，密钥只放在 Worker 服务端，不要写进仓库或网页。每页每天 4 次，全站每天 8 次。

#### 方式一：接 Google AI Studio（优先推荐，免绑卡免费层可用）

1. 用 Google 账号登录 <https://aistudio.google.com/>，免费创建一个 Gemini API Key，并查看免费层可用的模型名称（例如 `gemini-2.5-flash` 等，以 AI Studio 页面实际显示为准）。
2. 在 `worker` 目录执行下面命令写入服务端密钥（不填 `BEICHEN_API_URL` 时默认连 Google AI Studio 的 OpenAI 兼容地址 `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`；若想换其他 OpenAI 兼容平台，再补配 `BEICHEN_API_URL`）：

```bash
npx wrangler@latest secret put BEICHEN_API_KEY
npx wrangler@latest secret put BEICHEN_MODEL
# 可选：换用其他 OpenAI 兼容云端平台时再设置
# npx wrangler@latest secret put BEICHEN_API_URL
```

3. 执行 `npx wrangler@latest deploy` 重新部署保存服务。部署后，`GET /v1/health` 会返回 `{"ok":true,"grok":true,"beichenMode":"api"}`，网页里的「北辰」将自动切换为云端 API 直连（几十秒内直接返回结果）。

#### 方式二：原有 Grok Bot 兜底（未配置 `BEICHEN_API_KEY` / `BEICHEN_MODEL` 时自动启用）

Grok Bot 的 webhook 返回 200 只表示这次运行开始了，不表示写完。结果默认留在助手的聊天里。网页要看到赏析，助手写完后必须再把栏目 JSON 写回保存服务。密钥只放在 Worker 的服务端，不要写进仓库或网页。

1. 在「文章视频分析」里做一条带 webhook 的例行任务。指令要读请求正文里的文章，按平时的写法写完，然后向 `callbackUrl` 发 POST，请求头 `Authorization: Bearer <写回密钥>`，正文是栏目 JSON。
2. 在 `worker` 目录执行下面三条，按提示输入，不要把值写进文件：

```bash
npx wrangler@latest secret put GROK_ROUTINE_URL
npx wrangler@latest secret put GROK_ROUTINE_KEY
npx wrangler@latest secret put APPRECIATE_CALLBACK_SECRET
```

3. 给数据库加上排队用的表（已有的表不会被清掉）：

```bash
npx wrangler@latest d1 execute shiwen-pages --remote --file=schema.sql
```

4. 再执行一次 `npx wrangler@latest deploy`。在这之前，网页上的「北辰」会用中文说明还没接上，不能把赏析送回网页。「启明」那一路不受影响。

### 站长文库「公共文章」

只给站长自己用，不出现在首页、关于页、公开目录或简介里。`js/config.js` 里的 `window.SHIWEN_OWNER_LIBRARY_ID` 已填入 `76ede3ef-8115-45a5-aaf7-6a41bd3a18e6`。页面只认这个 id，不认文库名称。

这个页面 id 已经填好。只有创建者本人在这本文库里编辑时才会这样：新保存的一则如果赏析栏目还不齐，会自动请北辰撰写；以后再改同一则，不会再次自动请。栏目已经齐全时，不悄悄覆盖。分享链接仍然只能阅读。

站长在这一则上确认之后，浏览器只生成公开页面文件和一份发布说明，供另开拉取请求。不要直接推到 main，站长同意之前不要合并。这一步不用重新部署保存服务。北辰怎么写，仍由「文章视频分析」负责，这里不改它的写法。

代码使用的模型是 `@cf/zai-org/glm-4.7-flash`。单次输出限制为 4096 token；按 Workers AI 标价页（2026-12-02），这个模型每百万输出 token 为 36400 Neurons，顶满该限制时输出约 149 Neurons。输入按每百万 token 5500 Neurons 另计，随文章长短变化。这里没有实测过一篇真实文章的用量。系统提示里的题池和罗博深样例每次都会附上。标价按 token 计，没有分词器，不能当成实测。若按偏高的「一字一 token」估算，样例约 3200 字、约 18 个输入 Neurons，题池约 4700 字、约 26 个输入 Neurons，整段系统提示约 9500 字、约 52 个输入 Neurons。相对每天 10,000 Neurons，这不算明显消耗，所以样例用了全文。题池去掉了来源网址和重复的写作要求套话，题目和材料仍是原文。另外，保存服务按北京时间每天最多接受 24 次自动赏析（每个页面 8 次，每台网络 12 次），次数用完会提示改用手动整理。

### 同步北京语文作文题库（广学题库）

[按题找材料](timu.html) 下方的「北京语文作文题库」由开放 API 静态同步落库，前端不接触任何密钥，也无需重新部署 Worker。需要更新题库时，仅在本地或受控终端通过环境变量传入只读密钥运行同步脚本：

```bash
GXEXERCISE_API_KEY=<你的只读密钥> node scripts/sync-gxexercise.mjs
```

脚本只读取北京高三语文作文题干并生成静态数据文件 `js/gxexercise-data.js`，不导出参考答案与解析，也不会将密钥写入任何仓库文件。

### 本地试用

```bash
node server/local.mjs
```

把 `js/config.js` 临时改成 `http://127.0.0.1:8787`，用浏览器打开 `p.html`。试用完把地址改回空字符串或线上 Worker 地址。本地数据在 `server/data/`，不要提交。

本地接口没有 Workers AI，也没有 Grok Bot 的 webhook。「启明」在没接上时会说明；「北辰」会说明还不能把赏析送回网页。「按小标题整理」仍可用。若只想试「启明」的按钮和预览，可以在启动前加上 `MOCK_AI=1`，它返回一段固定的假赏析，不会调用线上模型，也不要在部署时使用。

```bash
npm test
```

## 本地预览

用浏览器直接打开 `index.html` 即可，不依赖必须在线才能显示正文的外网字体。也可以把本目录作为 GitHub Pages 的站点根目录发布。

## 本地文件

若你同时使用学习文件夹里的累积文档，请以本站点的 HTML 和同步生成的 Markdown 为准。

## 更新记录

以下时间均为北京时间，按从早到晚排列。已进入主分支的事项以仓库提交记录为准。部署与线上配置单独列出：这些事项后来已经完成，但不是仓库中的新提交。本文前述部署步骤仍保留原文。

### 已合并的代码

1. 2026-12-02 14:26，建立长文赏析静态网站，作为 GitHub Pages 的站点。同日 14:36，拉取请求 #1 合并入主分支。
2. 2026-12-02 16:06，增加个人页面。读者自行添加的内容只显示在其个人页面，并以链接分享，不进入公开目录。公开目录仍为原来的 22 则中文时文。同日 16:32，拉取请求 #2 合并入主分支。
3. 2026-12-02 22:28，将个人页面所用免费保存服务的地址写入 `js/config.js`。
4. 2026-12-02 22:47，调整站点导航、编辑密钥提醒和返回首页的提示，使之更清楚。同日 22:52，拉取请求 #3 合并入主分支。
5. 2026-12-02 23:39，为个人页面增加免费自动赏析。
6. 2026-12-02 23:41，将赏析写法写入自动赏析的系统提示。
7. 2026-12-02 23:44，为自动赏析附上北京高考及东城、西城、海淀、朝阳四区的议论文题池，并以公开笔记中罗博深一则作为写法样例。
8. 2026-12-02 23:51，个人页面增加由「文章视频分析」撰写赏析的路径。
9. 2026-12-02 23:59，两条赏析选项曾命名为「木星」与「氢」。
10. 2026-12-03 00:01，上述选项改名为「北辰」与「氦」。
11. 2026-12-03 00:02，站内赏析的名称由「氦」改为「启明」。此后两个选项确定为「北辰」与「启明」。北辰由用户的 Grok Bot 助手「文章视频分析」撰写，赏析更为深入，完成较慢。启明使用网站保存服务上的 Cloudflare Workers AI，速度较快，深度略逊。
12. 2026-12-03 00:11，建立个人页面时，由用户自行设置编辑密码，且不得与他人所用密码重复。系统仍生成编辑密钥，页面不显示该密钥。
13. 2026-12-03 00:24，拉取请求 #4 合并入主分支。其中包含个人页面的免费自动赏析、北辰与启明两个选项，以及编辑密码。
14. 2026-12-03（北京时间），个人页面在文章读入后自动识别小标题。支持编号、括号、同一行冒号和常见近义说法。认出至少两个赏析栏目时，直接填入对应栏目，并提示核对后保存；认不出时，仍可选择启明、北辰，或按小标题整理。本次只改网页，没有改保存服务，不需要重新部署。
15. 2026-12-03（北京时间），读取链接时将网页源代码的下载上限提高到约 5 MB。保存服务会先去掉脚本、样式和图片、视频，再只把正文文字传回浏览器。登录墙、过短摘录和靠脚本才出现的正文仍会用中文拒绝，不会当成全文保存。本次改了保存服务 Worker，合并后需要重新部署，否则线上仍是旧上限。撰写本条时尚未部署。
16. 2026-12-03（北京时间），个人页面增加「登录已有文库」和「创建新文库」。登录须同时填写文库当前名称与编辑密码，两者都正确才成功；名称或密码有误时，统一提示「文库名称或编辑密码不正确」，不说明是哪一项有误。修改名称后须用新名称登录。系统生成的旧版长密钥不能当作登录密码，仍可在分享页面恢复编辑。本次改了保存服务 Worker，合并后需要重新部署保存服务，否则线上登录接口还不可用。
17. 2026-12-03（北京时间），启明或北辰写完赏析后，「正文」仍放入读入的原文。赏析各栏照常填入。若「正文」里已经有文字，不会被清空，也不会换成更短或另写的一段；若套用赏析后「正文」是空的，则放入此前从粘贴、上传文档或链接读入的文章。原因是套用结果时把「正文」写成了空字符串，而启明与北辰的回传按约定都不带正文。本次只改网页，没有改保存服务，不需要重新部署。
18. 2026-12-03（北京时间），个人页面在赏析结果和修改已保存的一则时，表单顶部增加与底部相同的「保存到本页」或「保存修改」，以及「取消」。底部原有按钮保留。上下两组都在同一张表单里提交，保存过程中一并显示「正在保存…」；校验未通过时，同一句提示同时出现在两组按钮旁。取消仍回到本页。阅读已保存的一则时，底部「删除本则」和确认框没有改动，因为那一组是分享、返回和删除，不是编辑表单上的保存按钮。编辑表单本身很长，顶部这一组不会只出现在短屏幕上。本次只改网页，没有改保存服务，不需要重新部署。
19. 2026-12-03（北京时间），阅读已保存的一则时，创建者在正文上方也能看到「删除本则」。底部原有的分享、返回、修改和删除保留。上下两个删除按钮共用一次确认，须先同意「确定删除本则赏析？删除后无法恢复。」才会删除。分享链接打开的只读页面不显示删除。编辑表单仍只有保存和取消。本次只改网页，没有改保存服务，不需要重新部署。
20. 2026-12-03（北京时间），个人页面在联系保存服务时，先显示标题、说明和「正在连接保存服务…」，不再把正文留空。若约 15 秒内仍无回应，或当前网络访问不到该服务，则说明暂时连不上，稍后刷新可能会恢复，不再写成「若尚未部署」。只有 `js/config.js` 里的地址仍为空时，才显示原来的「尚未配置」。登录、创建和读取等请求若连不上保存服务，同样不再提示「等待管理员完成配置」。本次只改网页，没有改保存服务，不需要重新部署。
21. 2026-12-04（北京时间），站点对外名称由「长文赏析」改为「时文细读站」，导航品牌、首页标题和带后缀「· 长文赏析」的文档标题一并更新。「合读」在目录链接「本期合读」、文章页「三则合读」、合读页标题「合读 · …」、关于页和本说明的现行正文中改为「同题共读」；「时文三则」未改，文件夹仍为 hedu/。「个人页面」改为「自留文库」，出现在首页与关于页导航、自留文库页标题和说明中；「登录已有文库」「创建新文库」和「公开目录」等原有说法保留。文章页和同题共读页的导航仍只有目录和关于。阅读已保存的一则时，正文上方改为与底部相同的一组操作：复制本则链接、返回本页、返回首页；创建者另外看到修改和删除本则。底部原有一组保留，上下删除仍共用同一次确认。只读分享页上下都只有复制和返回，没有修改和删除。打印时隐藏上方这一组。本次只改网页，没有改保存服务，不需要重新部署。
22. 2026-12-04（北京时间），增加四项，都在网页里完成，没有改保存服务，不需要重新部署。其一，导航中增加「深色 / 浅色」。第一次打开仍是原来的浅色纸张，不会跟着系统主题自动切换；选定后记在这台浏览器里，与自留文库的登录记录分开。打印仍用浅色。其二，自留文库的编辑者可以点「辅星」，用自己电脑上的 OpenAI 兼容接口写赏析，栏目与启明、北辰相同，对口拆题仍只用站内 2019–2026 北京卷和东城、西城、海淀、朝阳题池。接口地址和密钥只留在这台浏览器，不发给保存服务。连不上时可以复制提示词再贴回回复；手机和平板会说明直接连接通常不可用。不会自动调用北辰。其三，已保存的一则或整本文库可在本机导出 PDF 或 Word；公开目录中打开的一则也可以导出。内容不上传到第三方转换服务。其四，添加文章增加「截图或照片」，在浏览器里识别简体中文，先给人核对修改，确认前不保存，也不自动调用北辰。识别明显不全时会说明，不当成全文。另，首页在版权说明与目录之间增加「自留文库」简介，说明自建页面、分享链接、四种添加方式、启明、辅星、北辰和本机导出。文章页与同题共读页的导航仍只有目录和关于。试用后作了这些调整：首页「打开自留文库」单独成行且不从中间断开，简介加上与版权说明相近的衬底；自留文库滚动时让开顶栏；辅星与启明、北辰并排，接口地址默认填上本机常用地址；选择图片改为中文按钮；导出的 PDF 不再把句号、逗号或后引号单独放在下一行行首。各页增加「回到顶部」，向下滚动后才出现，打印时不显示。关于页里如何用浏览器打开文件夹、以及首页简介中的链接写法和文件后缀，改放到页脚较小的说明里；辅星面板里的软件名、本机地址和跨域说明改到该面板底部的小字。未点辅星时，它与启明、北辰一样只显示按钮和一句说明，这句是「用你自己的 AI 写赏析」；点了才展开设置和粘贴回复，再点启明或北辰则收起。正文里的「时代接口」没有改。
23. 2026-12-04（北京时间），自留文库首页在保存服务尚未配置、暂时连不上，或仍显示「正在连接保存服务…」时，只要这台浏览器里还有已打开过的文库，就继续列出「本浏览器中已打开过的文库」，链接仍可点击。打开已记住的链接时，若页面不存在或网络出错，不从这台浏览器的记录里删掉，并用中文说明仍可从列表再打开。登录和首页不再在一开始载入辅星、导出和截图识别；这些模块改为用到时再载入。若页面没有完成加载，不再一直停在「正在加载…」，改为显示中文说明。若浏览器里还留着同形的旧文库键，会并入 `shiwen.personal.v1`，不覆盖其中已有条目，也不改动深浅色和辅星的设置。本次只改网页，没有改保存服务，不需要重新部署。
24. 2026-12-04（北京时间），公开目录每一则赏析，在原有「导出 PDF」「导出 Word」旁增加「转存到自留文库」。这 22 则文章页本来就由阅读页脚本挂上导出，按钮仍是这一组，没有再做一套；同题共读页没有单篇赏析结构，仍不导出，也不转存。转存只复制该页已有的标题、来源和栏目，例如核心观点、叙述要点，不抓取原文全文，也不自动运行启明、辅星或北辰。这台浏览器若已记住可编辑的文库，会先写出文库名称：只有一本就确认，有多本就选择。还没有记住，或当前不能编辑，则用中文说明，并转到自留文库登录或创建；完成后再回到该页，仍须确认才保存。文库里已有同题时，要另存一份，不会替换或删除原来的。新的一则可以继续修改，来源备注写明转自公开目录，并链回该页。文章页和同题共读页的导航仍只有目录和关于。本次只改网页，没有改保存服务，不需要重新部署。
25. 2026-12-04（北京时间），自留文库创建者打开文库时，「复制分享链接」「添加一则赏析」、名称输入框和「修改名称」在平板及相近分屏宽度上分成对齐的两行：上面是两个按钮，下面是输入框和「修改名称」。分屏再窄一些时，输入框单独占一行，「修改名称」落到下一行，不再悬在两行中间。约 440px 及更窄的手机仍逐行排列；1280px 及以上的电脑窗口仍保持原来的并排。阅读已保存的一则时，分屏窄到字会折进圆角按钮，则整颗换到下一行。导出 PDF 与导出 Word 本来就会整颗换行，排列没有改。浅色和深色都按手机、平板、电脑三类宽度看过。本次只改网页样式，没有改保存服务，不需要重新部署。
26. 2026-12-04（北京时间），站长自用文库「公共文章」可以在本人核对后，准备进入公开目录。文库只由 `js/config.js` 的 `window.SHIWEN_OWNER_LIBRARY_ID` 认出，该值已填入 `76ede3ef-8115-45a5-aaf7-6a41bd3a18e6`。只有这一本文库、并且是创建者本人在编辑时：新保存的一则若赏析栏目还不齐，会自动请北辰撰写；以后再改同一则，不会再次自动请北辰。启明和辅星仍不自动运行。栏目已经齐全时，不悄悄覆盖，由站长决定是否改用北辰。北辰的额度和原有中文报错不变，写法仍由「文章视频分析」负责，这次没有改那套提示。北辰写完，或站长已经有核对过的赏析之后，须在该则页面上确认，才会生成与现有赏析相同版式的公开页面：米色纸张、同样的栏目和导航（只有目录和关于），没有「正文」全文，只保留短引和原文链接，并准备首页目录里的新条目以及上一则的「下一则」链接。不生成同题共读。确认只生成文件和一份发布说明，不直接改网站。公开仍须另开拉取请求，站长同意前不要合并。其他文库没有自动北辰，也没有「发布到公开目录」。首页、关于页和简介都不宣传这个入口。本次只改网页，没有改保存服务，不需要重新部署。
27. 2026-12-04（北京时间），`window.SHIWEN_OWNER_LIBRARY_ID` 已填入 `76ede3ef-8115-45a5-aaf7-6a41bd3a18e6`。行为没有改。本次只改网页配置和说明，没有改保存服务，不需要重新部署。
28. 2026-12-05（北京时间），公开目录增加一期「先别急着拿“大结果”」（2026-12-04）。四则赏析为《“拿大结果”的风，越刮越迷茫》《在追寻结果的路上，别忘了体验过程的美好》《目标可以指引一段前路，却无力定义整个人生》《满屏“大结果”，你中招了吗？》，并收入同题共读页。首页收录由 22 则改为 26 则。上一则《当生活越来越方便，我们为什么还是感到疲惫？》的「下一则」接到第一则。本次只改静态页面，没有改保存服务，不需要重新部署。站长同意前不要合并。
29. 2026-12-05（北京时间），自留文库在点启明、北辰或辅星之前，写明大致要等多久。北辰通常大约 2 到 5 分钟，本页最多等待约 6 分钟。启明通常比北辰快，大约一两分钟内；仓库里没有更精确的计时，所以不写具体秒数。辅星取决于自己的模型和电脑，没有固定时长。撰写过程中，页面会显示已经开始、不断更新的已等待时间，并重复这一路通常要多久。北辰还会说明本页正在等待回传；只有查询到保存服务仍是「等待」时，才加上这一句。不显示百分比，也不编造看不到的中间步骤。等到上限仍无回传时，仍说明网页可能收不到稍后才写回的结果，并写上实际等了多久；上限仍是约 6 分钟。站长文库里保存后自动请北辰，以及「请北辰撰写」，用同一套说明。只读分享页没有这些按钮。本次只改网页，没有改保存服务，不需要重新部署。
30. 2026-12-05（北京时间），自留文库创建者那一行按钮，在电脑窗口里也改成与平板相同的两行：上面是「复制分享链接」和「添加一则赏析」，下面是名称和「修改名称」。此前只有约 450px 到 1279px 这样做；1280px 及以上仍是旧的并排，分享按钮会竖在名称输入框旁边。正文栏大约 760px，四个控件并成一行会挤在一起，所以宽窗口也用这两行。约 440px 及更窄的手机仍逐行排列。浅色和深色都看过。本次只改网页样式，没有改保存服务，不需要重新部署。
31. 2026-12-05（北京时间），北辰在本页停止等待之后，仍可取回已经写好的稿。默认最多等待由约 6 分钟改为约 8 分钟。正文达到四千字（大约是两篇以上拼在一起；约六千八百字的合集属于这一档）时，等待上限改为约 10 分钟，并在请北辰之前用一句短说明提醒：比较长或几篇放在一起时，可能更久，也更容易用完等待时间；若这一页先停下来，刷新或稍后再打开，仍可取回。停止等待时不再丢掉这次任务的编号。刷新或重新打开同一则，以及添加文章时仍留着这次任务的那一页，会再向保存服务查询；已经写好就填入栏目，仍在写就继续说明可以稍后取回，不必重新请北辰。等待过程中若已经写好，仍会立刻填入。已等待时间的显示保留。页面上的时长说明与上述上限一致。本次只改网页和本说明，没有改保存服务，不需要重新部署。
32. 2026-12-05（北京时间），增加「按题找材料」。公开目录 26 则赏析里已经写明的对口题，收成 11 道题的倒排目录：一道题下列出对上的则，可点进赏析。同题共读里明确点到某道题时，才在该题下给出链接。《先别急着拿“大结果”》写明了《说“降噪”》《做规划与下功夫》《用功与有功》《续航》怎么合着写，这四道题下附有这段说明。页面可按北京卷、东城、西城、海淀、朝阳和年份筛选，也可在本页已有文字里查找题名、区名或年份。首页目录下加了一句入口，各页导航增加「按题找」。赏析页和同题共读页的导航仍没有自留文库。本次只改静态页面，没有改保存服务，不需要重新部署。
33. 2026-12-05（北京时间），「按题找材料」增加 2022–2026 年教育部教育考试院统一命制的全国卷大作文 15 道，筛选里增加「全国卷」。题名和卷别按教育考试院解析，以及新华网、人民网、中国新闻网、中国教育新闻网的转载核对。26 则赏析和 8 篇同题共读都没有点名这些全国卷。对照权威解析里的写作任务后，只有《当生活越来越方便，我们为什么还是感到疲惫？》挂在 2023 年全国甲卷《人·技术·时间》下；其余 14 道仍列出题名，并写明「本站暂时没有对口的则」。北京地区原来的 11 道题没有改。没有改各则赏析和同题共读的正文，也没有改保存服务，不需要重新部署，也没有新跑北辰。
34. 2026-12-05（北京时间），「北辰」增加直连云端 OpenAI 兼容模型 API 的路径（默认对接 Google AI Studio，亦可通过 `BEICHEN_API_URL` 切换其他兼容服务），并保留原有 Grok Bot webhook 作为兜底。保存服务服务端若配置了 `BEICHEN_API_KEY` 与 `BEICHEN_MODEL`，将优先直连云端模型撰写并立即返回赏析结果（同时记入 `appreciate_jobs`），未配置时自动退回原有 Grok webhook。`GET /v1/health` 新增 `beichenMode`（`api` / `grok` / `none`），前端据此展示对应的用时说明并在直连返回后立刻填入预览区。本次改动了保存服务 Worker，合并后需写入密钥并重新部署保存服务才会生效。
35. 2026-12-05（北京时间），新增独立静态栏目「思想拓展库」（`sixiang.html`、`sixiang/*.html` 与 `sixiang/cankao.html`），收录经脱敏整理后的 23 条「每日一段」经典与人物素材（2026-11-30 只收入最终版《普罗米修斯》）、21 篇「今日一问」参考成文、1 篇综合命题作文示范《用功与有功》，以及脱敏后的「时代接口与哲学关系词」公开参考页；仅在顶层导航（首页、按题找、自留文库、关于）加入入口，未改现有 26 则时文赏析正文、关于页简介与保存服务，无需重新部署 Worker。
36. 2026-12-11（北京时间），公开目录单独收入微信公众号「浙江宣传」《器可以日新月异，道不能改途易辙》（`essays/qi-yu-dao.html`），首页收录由 26 则改为 27 则，上一则《满屏“大结果”，你中招了吗？》补上「下一则」链接，「按题找材料」新增「朝阳 2026 年 1 月期末《常量与变量》」一题（北京地区由 11 道题增至 12 道题）。本次只改静态页面与测试，没有改保存服务，不需要重新部署。
37. 2026-12-14（北京时间），通过广学题库开放 API（`scripts/sync-gxexercise.mjs`）静态同步 102 道北京高三语文作文题（含 2011–2026 年北京高考真题及各区一模、二模、期中、期末考试），加入 [按题找材料](timu.html) 下方的「北京语文作文题库」（`js/gxexercise-data.js`、`js/gxexercise.js`）并明确注明题库数据来源于广学题库；同步在全站 65 个页面及页面生成模板的页尾添加「广学社（`https://gxwtf.cn`）」友情链接，并新增 `test/gxexercise.test.js` 覆盖题库筛选、友情链接与防密钥泄露检查。密钥仅从环境变量临时读取、未进入代码与仓库，未改动保存服务 Worker，无需重新部署。

### 线上配置

下列事项属于部署和配置，不是仓库里的新提交。前述部署说明中要求上线时另行完成的配置，后来已经完成；原文予以保留。

- 保存服务的 Worker 已部署，并已绑定线上 D1 数据库和 Workers AI。
- 线上 D1 数据库已有密码表 `page_passwords`，以及赏析排队表 `appreciate_jobs`。
- 保存服务已写入三个密钥，名称分别为 `APPRECIATE_CALLBACK_SECRET`、`GROK_ROUTINE_URL`、`GROK_ROUTINE_KEY`。此处不记录密钥的值。
- 2026-12-05（北京时间）核对：以普通浏览器标识请求 `GET /v1/health`，返回 `{"ok":true,"grok":true}`，北辰的配置仍然接上。
- 同日核对 `appreciate_jobs`：共 3 条，状态都是 done，错误为空，都已有稿。时间均为北京时间。（1）2026-12-03 08:25:30–08:30:29，约 5 分钟，页面「试验文库」。（2）2026-12-04 23:31:00–23:37:06，约 6 分 6 秒，页面「公共文章」中的《学生版-拿大结果四篇-20261127》，篇幅较长，略超过当时约 6 分钟的页面等待。（3）同日 23:40:38–23:44:45，约 4 分 8 秒，同一则，在当时的等待上限内写完。该则赏析栏目已经写齐，保存于 2026-12-05 00:00:44，大约在第三次写完之后 16 分钟。因此，即使当时打开的页面已经停止等待，写回保存服务仍然可以成功。此处不记录正文或稿子。
- 2026-12-03 01:24，保存服务 Worker `shiwen-pages` 已按主分支重新部署，使保存服务返回的书面语提示生效。已核对：线上脚本含「尚未配置」「未予保存」「请填写页面名称」，不再含旧说法「还没有接上」。D1 绑定仍是 `db3e727d-491c-474e-b4c9-9379345038e2`，Workers AI 绑定仍在，三个密钥名称仍在，健康检查 `/v1/health` 返回 `{"ok":true,"grok":true}`。空请求建立页面时返回「请填写页面名称。」。没有升级付费套餐。

2026-12-03 01:19，拉取请求 #5 合并入主分支。其中包含界面文案的书面化修改，以及本节更新记录。
