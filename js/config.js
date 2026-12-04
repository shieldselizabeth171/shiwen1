// 部署 Cloudflare Worker 之后，把空字符串改成 Worker 的地址，末尾不要斜杠。
// 例：window.SHIWEN_API_BASE = "https://shiwen-pages.example.workers.dev";
// 这个地址不是密钥，可以公开。不要把编辑密钥或 Cloudflare 令牌写进这个文件。
window.SHIWEN_API_BASE = "https://shiwen-pages.shiwen-pages.workers.dev";

// 站长自用文库「公共文章」只认这个页面 id。文库还没有时保持空字符串。
// 协调人建好文库后，把页面 id 填进引号。只认 id，不认名称或编辑密码。
// 这不是密钥。不要把编辑密码或令牌写进这个文件。
window.SHIWEN_OWNER_LIBRARY_ID = "";
