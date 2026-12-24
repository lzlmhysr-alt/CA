# PaperAtlas · 科研论文阅读追踪与个人知识库

极简现代学术风（支持浅色 / 暗黑 / 护眼纸张三套主题），**零依赖、免安装 Node.js**，本地 IndexedDB 毫秒级加载 + **Google Drive 15GB 免费双向云同步**。

## 快速启动（本地）

- **方式一**：双击目录里的 `start.command`（macOS）自动启动并打开浏览器。
- **方式二**：终端运行：
  ```bash
  python3 server.py
  ```
  然后访问 `http://localhost:8765`。

## 免费上线部署（0 元）

本项目为纯前端静态架构（附带可选 `functions/api/fetch-paper.js`），你可以直接将整个文件夹部署到：
- **Cloudflare Pages**（免费、不休眠、且自动启用 `functions/api/fetch-paper.js` 实现服务端 arXiv 抓取）
- **GitHub Pages / Vercel / Netlify**（免费托管，自动使用 Semantic Scholar / OpenAlex / Crossref 抓取元数据）

## 开启 Google Drive 免费云同步（15GB）

点击网站左下角「**连接 Google Drive 同步**」，按内置的 3 分钟向导在 Google Cloud Console 创建一个免费的 OAuth Web Client ID 并填入即可。所有论文数据、笔记、荧光笔高亮、粘贴的截图和 PDF 都会安全同步到你 Google Drive 的专属 `PaperAtlas/` 文件夹中。
