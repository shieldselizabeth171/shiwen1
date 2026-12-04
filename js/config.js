// 部署 Cloudflare Worker 之后，把空字符串改成 Worker 的地址，末尾不要斜杠。
// 例：window.SHIWEN_API_BASE = "https://shiwen-pages.example.workers.dev";
// 这个地址不是密钥，可以公开。不要把编辑密钥或 Cloudflare 令牌写进这个文件。
window.SHIWEN_API_BASE = "https://shiwen-pages.shiwen-pages.workers.dev";

// 站长自用文库「公共文章」只认这个页面 id。
window.SHIWEN_OWNER_LIBRARY_ID = "76ede3ef-8115-45a5-aaf7-6a41bd3a18e6";
