# 长文赏析

高中语文时文赏析笔记的静态网站。面向高三议论文写作，把近年时评、访谈和通讯读成可迁移的思考材料。

## 这是什么

- 每则赏析保留：来源、核心观点、叙述要点、可背句、写法提示、这一则可以怎么用。
- 同一期「时文三则」另有合读。
- 额外增加对口拆题、素材入段、时代接口、可迁移的思辨句、可用主题、今日一问，便于把时文接到北京卷议论文上。
- 本项目只收中文时文。不收录英文文章，也不收录社交平台（如 X）上的英文帖。

## 版权

- 赏析笔记按 [CC BY 4.0](LICENSE) 开源。
- 原文版权归原作者和原媒体。本站不转载全文，只作适量短引，并提供原文链接。请点击链接阅读全文。

## 自己的页面

公开目录仍然只放原来的 22 则赏析。同学可以另建页面，自己添加内容，再用链接分享。那些内容只在各自的页面上，不会写进本仓库，也不会出现在目录、关于页或合读里。

建立页面的人会得到一把编辑密钥，保存在自己的浏览器里。分享链接不含密钥。只有带着密钥的请求可以增删改；只拿到链接的人只能阅读。

添加一则时有三种方式：

- 上传文档：Markdown（.md）、纯文本（.txt）、PDF、Word（.doc、.docx）。文字读出后，按本站赏析版式排好。
- 网页链接：由保存服务抓取页面，再在浏览器里判断是不是全文。读不全会用中文说明原因，并请改用上传或粘贴，不会把残缺正文当成全文保存。
- 直接粘贴或打字。文中如果有「核心观点」「叙述要点」这类小标题，可以按小标题分栏。

读到文章之后可以选择「自动赏析」。保存服务会用 Cloudflare Workers AI 按本站栏目写一版，先放进预览和编辑区，改完再保存，不会自动保存。额度用完或调用失败时，页面用中文说明，原来的「按小标题整理」仍可用。模型是 `@cf/zai-org/glm-4.7-flash`（智谱 GLM-4.7-Flash），走 Worker 的 AI binding，不把密钥写进前端。系统提示里写的是「文章视频分析」那套写法：先读完再判断，叙述要点要有原文里的事实，可背句只摘原文，没有真题库时对口拆题只写适合处理的关系。罗博深那则完整样例不放进每次请求。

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

个人页面存在这个免费数据库里。Worker 负责保存、抓取公开网页，以及自动赏析。它不提供目录列表，所以别人的页面不会出现在本站目录中。

### 接上自动赏析（仍用免费计划）

仓库里的 `worker/wrangler.toml` 已经写了 `[ai] binding = "AI"`。上线还要你自己做这几步，不要升级到付费 Workers 套餐：

1. 确认 Cloudflare 账号仍是免费 Workers 计划。不要开通付费，也不要改用必须绑定支付方式才能调用的模型。
2. 打开 `worker/wrangler.toml`，确认 `database_id` 是线上正在用的那个库。如果还是全 0 的占位符，先换成当时 `wrangler d1 create` 输出的 id。不要把占位符部署上去。
3. 在 `worker` 目录执行 `npx wrangler@latest deploy`。这次部署会给现有 Worker 加上 Workers AI 绑定。不需要把密钥写进仓库或 `js/config.js`。
4. 不要改 GitHub Pages 设置。`js/config.js` 里的地址不用为这个功能修改。
5. 用自己的页面添加一则，读到文章后点「自动赏析」。免费额度是每天 10,000 Neurons，按 UTC 零点恢复。用完或调用失败时，页面会用中文说明，仍可「按小标题整理」。

代码使用的模型是 `@cf/zai-org/glm-4.7-flash`。单次输出限制为 4096 token；按 Workers AI 标价页（2026-12-02），这个模型每百万输出 token 为 36400 Neurons，顶满该限制时输出约 149 Neurons。输入按每百万 token 5500 Neurons 另计，随文章长短变化。这里没有实测过一篇真实文章的用量。另外，保存服务按北京时间每天最多接受 24 次自动赏析（每个页面 8 次，每台网络 12 次），次数用完会提示改用手动整理。

### 本地试用

```bash
node server/local.mjs
```

把 `js/config.js` 临时改成 `http://127.0.0.1:8787`，用浏览器打开 `p.html`。试用完把地址改回空字符串或线上 Worker 地址。本地数据在 `server/data/`，不要提交。

本地接口没有 Workers AI。不设置额外变量时，「自动赏析」会提示还没接上，「按小标题整理」仍可用。若只想试按钮和预览，可以在启动前加上 `MOCK_AI=1`，它返回一段固定的假赏析，不会调用线上模型，也不要在部署时使用。

```bash
npm test
```

## 本地预览

用浏览器直接打开 `index.html` 即可，不依赖必须在线才能显示正文的外网字体。也可以把本目录作为 GitHub Pages 的站点根目录发布。

## 本地文件

若你同时使用学习文件夹里的累积文档，请以本站点的 HTML 和同步生成的 Markdown 为准。
