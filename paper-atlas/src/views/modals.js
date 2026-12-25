// All Modals: Add/Fetch Paper (2.1), Command Palette Cmd+K (5.1/7.1),
// Settings (AI 6.x + Google Drive 7.4-C + Backup/Export 7.2), Share Poster Card (4.5), New Collection (1.4)
import { store } from '../store.js';
import { fetchPaperMetadata } from '../fetchers.js';
import { gdrive } from '../gdrive.js';
import { exportJSONBackup, importJSONBackup, exportCSV, exportBibTeX, exportMarkdownZip, savePdfBlob } from '../db.js';
import {
  STATUS_META, STATUS_ORDER, DIFFICULTY_META, TAG_PALETTE,
  computeAnalytics, escapeHtml, formatMinutes, uid,
} from '../utils.js';

export function renderModal(root) {
  const name = store.ui.activeModal;
  if (!name) {
    root.innerHTML = '';
    return;
  }

  if (name === 'addPaper') renderAddPaperModal(root);
  else if (name === 'cmdk') renderCmdKModal(root);
  else if (name === 'settings') renderSettingsModal(root, store.ui.modalPayload?.tab || 'gdrive');
  else if (name === 'shareCard') renderShareCardModal(root);
  else if (name === 'collection') renderCollectionModal(root);

  window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

  // Backdrop click closes modal
  root.querySelector('.modal-backdrop')?.addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('modal-backdrop')) store.closeModal();
  });
}

// ==================== 2.1 ADD / AUTO-FETCH PAPER MODAL ====================
function renderAddPaperModal(root) {
  let attachedPdfFile = null;

  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box wide">
        <div class="modal-header">
          <div class="row" style="font-weight:700;font-size:15px">
            <i data-lucide="plus-circle" style="width:17px;height:17px;color:var(--accent)"></i>
            <span>添加新论文（支持 arXiv / DOI 一键抓取）</span>
          </div>
          <button class="btn btn-icon btn-ghost" id="m-close"><i data-lucide="x" style="width:16px;height:16px"></i></button>
        </div>
        <div class="modal-body">
          <div style="padding:12px 14px;border-radius:10px;background:var(--bg-sidebar);border:1px solid var(--border)">
            <label class="form-label" style="display:block;margin-bottom:6px">⚡ 粘贴 arXiv 链接/ID、DOI、Semantic Scholar 链接或论文标题</label>
            <div class="row" style="gap:8px">
              <input class="input" id="fetch-id-input" placeholder="例如：2303.08774 或 https://arxiv.org/abs/1706.03762 或 10.1145/..." />
              <button class="btn btn-primary" id="fetch-go-btn">一键抓取</button>
            </div>
            <div class="small muted" id="fetch-status-msg" style="margin-top:6px">自动填充标题、作者、年份、会议出处与摘要</div>
          </div>

          <div class="form-grid">
            <div class="form-field full">
              <label class="form-label">论文标题 *</label>
              <input class="input" id="add-title" placeholder="输入论文标题" />
            </div>
            <div class="form-field full">
              <label class="form-label">作者（逗号分隔）</label>
              <input class="input" id="add-authors" placeholder="Ashish Vaswani, Noam Shazeer, ..." />
            </div>
            <div class="form-field">
              <label class="form-label">会议 / 期刊 (Venue)</label>
              <input class="input" id="add-venue" placeholder="NeurIPS 2024 / ICLR / arXiv" />
            </div>
            <div class="form-field">
              <label class="form-label">发表年份</label>
              <input class="input" type="number" id="add-year" value="${new Date().getFullYear()}" />
            </div>
            <div class="form-field">
              <label class="form-label">阅读状态</label>
              <select class="select" id="add-status">
                ${STATUS_ORDER.map(s => `<option value="${s}">${STATUS_META[s].label}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">所属合集</label>
              <select class="select" id="add-col">
                <option value="">不归入合集</option>
                ${store.state.collections.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">arXiv ID / DOI</label>
              <input class="input" id="add-arxiv" placeholder="如 2401.12345" />
            </div>
            <div class="form-field">
              <label class="form-label">难度 / 评分</label>
              <div class="row">
                <select class="select" id="add-diff">
                  ${Object.entries(DIFFICULTY_META).map(([k, v]) => `<option value="${k}" ${k === 'medium' ? 'selected' : ''}>${v.label}</option>`).join('')}
                </select>
                <select class="select" id="add-rating">
                  <option value="0">暂不评分</option>
                  ${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-field">
              <label class="form-label">论文原链接</label>
              <input class="input" id="add-url" placeholder="https://arxiv.org/abs/..." />
            </div>
            <div class="form-field">
              <label class="form-label">GitHub 代码链接</label>
              <input class="input" id="add-code" placeholder="https://github.com/..." />
            </div>
            <div class="form-field full">
              <label class="form-label">一句话核心总结 (TL;DR)</label>
              <input class="input" id="add-tldr" placeholder="读完或速览后的一句话要点..." />
            </div>
            <div class="form-field full">
              <label class="form-label">标签（逗号分隔）</label>
              <input class="input" id="add-tags" placeholder="如 LLM, Agent, SOTA, 经典必读" />
            </div>
            <div class="form-field full">
              <label class="form-label">摘要 (Abstract)</label>
              <textarea class="textarea" id="add-abstract" rows="2"></textarea>
            </div>
            <div class="form-field full">
              <label class="form-label">绑定本地 PDF（可选，存入本地并可同步至 Google Drive）</label>
              <input class="input" type="file" accept="application/pdf" id="add-pdf-file" />
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" id="m-cancel">取消</button>
          <button class="btn btn-primary" id="add-submit-btn">添加到论文库</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#m-close')?.addEventListener('click', () => store.closeModal());
  root.querySelector('#m-cancel')?.addEventListener('click', () => store.closeModal());
  root.querySelector('#add-pdf-file')?.addEventListener('change', (e) => {
    attachedPdfFile = e.target.files?.[0] || null;
  });

  const doFetch = async () => {
    const raw = root.querySelector('#fetch-id-input').value.trim();
    const msgEl = root.querySelector('#fetch-status-msg');
    const btn = root.querySelector('#fetch-go-btn');
    if (!raw) return;
    btn.disabled = true;
    btn.textContent = '抓取中...';
    msgEl.textContent = '正在从学术数据源解析元数据...';
    try {
      const meta = await fetchPaperMetadata(raw);
      root.querySelector('#add-title').value = meta.title || '';
      root.querySelector('#add-authors').value = (meta.authors || []).join(', ');
      root.querySelector('#add-venue').value = meta.venue || '';
      if (meta.year) root.querySelector('#add-year').value = meta.year;
      root.querySelector('#add-arxiv').value = meta.arxivId || meta.doi || '';
      root.querySelector('#add-url').value = meta.url || '';
      root.querySelector('#add-abstract').value = meta.abstract || '';
      msgEl.innerHTML = `<span style="color:var(--success)">✅ 抓取成功！请核对信息后点击「添加到论文库」。</span>`;
    } catch (err) {
      msgEl.innerHTML = `<span style="color:var(--danger)">❌ ${escapeHtml(err.message)}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = '一键抓取';
    }
  };

  root.querySelector('#fetch-go-btn')?.addEventListener('click', doFetch);
  root.querySelector('#fetch-id-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); doFetch(); }
  });

  root.querySelector('#add-submit-btn')?.addEventListener('click', async () => {
    const title = root.querySelector('#add-title').value.trim();
    if (!title) { store.toast('请填写论文标题', 'error'); return; }
    const paperId = uid('paper');
    let hasPdf = false;
    if (attachedPdfFile) {
      await savePdfBlob(paperId, attachedPdfFile, attachedPdfFile.name);
      hasPdf = true;
    }
    const idVal = root.querySelector('#add-arxiv').value.trim();
    const isDoi = idVal.startsWith('10.');
    const created = store.addPaper({
      id: paperId,
      title,
      authors: root.querySelector('#add-authors').value,
      venue: root.querySelector('#add-venue').value,
      year: root.querySelector('#add-year').value,
      status: root.querySelector('#add-status').value,
      collectionId: root.querySelector('#add-col').value,
      arxivId: isDoi ? '' : idVal,
      doi: isDoi ? idVal : '',
      difficulty: root.querySelector('#add-diff').value,
      rating: root.querySelector('#add-rating').value,
      url: root.querySelector('#add-url').value,
      codeUrl: root.querySelector('#add-code').value,
      tldr: root.querySelector('#add-tldr').value,
      tags: root.querySelector('#add-tags').value.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
      abstract: root.querySelector('#add-abstract').value,
      hasPdf,
    });
    store.closeModal();
    if (hasPdf) store.openPaper(created.id, 'split');
  });
}

// ==================== 5.1 / 7.1 COMMAND PALETTE (Cmd+K) ====================
function renderCmdKModal(root) {
  root.innerHTML = `
    <div class="modal-backdrop" style="align-items:flex-start;padding-top:11vh">
      <div class="modal-box" style="max-width:560px">
        <div style="padding:12px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px">
          <i data-lucide="search" style="width:17px;height:17px;color:var(--accent)"></i>
          <input class="input" id="cmdk-input" style="border:none;box-shadow:none;padding:4px 0" placeholder="搜索论文、荧光笔高亮、或输入指令（如：暗黑、图谱、导出）..." autofocus />
          <span class="kbd small muted">ESC</span>
        </div>
        <div id="cmdk-results" style="max-height:380px;overflow-y:auto;padding:8px"></div>
      </div>
    </div>
  `;

  const input = root.querySelector('#cmdk-input');
  const resultsEl = root.querySelector('#cmdk-results');

  const actions = [
    { label: '➕ 添加新论文（arXiv / DOI 抓取）', run: () => store.openModal('addPaper') },
    { label: '📊 打开数据统计与热力图', run: () => { store.closeModal(); store.navigate('dashboard'); } },
    { label: '🕸️ 打开论文知识图谱', run: () => { store.closeModal(); store.navigate('graph'); } },
    { label: '✨ 打开 AI 个人论文库问答', run: () => { store.closeModal(); store.navigate('ai'); } },
    { label: '☁️ 配置 / 同步 Google Drive', run: () => store.openModal('settings', { tab: 'gdrive' }) },
    { label: '🖼️ 生成年度/月度阅读总结分享卡', run: () => store.openModal('shareCard') },
    { label: '☀️ 切换为极简浅色主题', run: () => { store.setTheme('light'); store.closeModal(); } },
    { label: '🌙 切换为静谧暗黑主题', run: () => { store.setTheme('dark'); store.closeModal(); } },
    { label: '📜 切换为护眼纸张主题', run: () => { store.setTheme('paper'); store.closeModal(); } },
  ];

  const renderList = (q = '') => {
    const kw = q.trim().toLowerCase();
    const matchedPapers = store.state.papers.filter(p =>
      !kw || [p.title, p.tldr, p.venue, (p.tags || []).join(' '), p.notes].join(' ').toLowerCase().includes(kw)
    ).slice(0, 6);

    const matchedHls = kw
      ? store.state.highlights.filter(h => `${h.text} ${h.note}`.toLowerCase().includes(kw)).slice(0, 4)
      : [];

    const matchedActions = actions.filter(a => !kw || a.label.toLowerCase().includes(kw));

    resultsEl.innerHTML = `
      ${matchedPapers.length ? `<div class="nav-section-title">论文</div>` + matchedPapers.map(p => `
        <button class="nav-item" data-cmd-paper="${p.id}">
          <i data-lucide="file-text" style="width:15px;height:15px;color:var(--accent)"></i>
          <div style="min-width:0;flex:1">
            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.title)}</div>
            <div class="small muted">${escapeHtml(p.venue || '')} ${p.year || ''} · ${STATUS_META[p.status]?.label || ''}</div>
          </div>
        </button>
      `).join('') : ''}

      ${matchedHls.length ? `<div class="nav-section-title">荧光笔高亮匹配</div>` + matchedHls.map(h => `
        <button class="nav-item" data-cmd-paper="${h.paperId}">
          <span>🖍️</span>
          <div style="min-width:0;flex:1">
            <div class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">“${escapeHtml(h.text)}”</div>
            <div class="small muted">P.${h.pageNumber} ${h.note ? `· ${escapeHtml(h.note)}` : ''}</div>
          </div>
        </button>
      `).join('') : ''}

      ${matchedActions.length ? `<div class="nav-section-title">快捷指令</div>` + matchedActions.map((a, idx) => `
        <button class="nav-item" data-cmd-act="${idx}"><span>${a.label}</span></button>
      `).join('') : ''}
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

    resultsEl.querySelectorAll('[data-cmd-paper]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.closeModal();
        store.openPaper(btn.dataset.cmdPaper);
      });
    });
    resultsEl.querySelectorAll('[data-cmd-act]').forEach(btn => {
      btn.addEventListener('click', () => matchedActions[Number(btn.dataset.cmdAct)].run());
    });
  };

  renderList('');
  setTimeout(() => input?.focus(), 20);
  input?.addEventListener('input', (e) => renderList(e.target.value));
}

// ==================== SETTINGS MODAL (7.4-C GOOGLE DRIVE + 6.x AI + 7.2 BACKUP) ====================
function renderSettingsModal(root, initialTab = 'gdrive') {
  let tab = initialTab;
  const originUrl = window.location.origin;

  const paint = () => {
    const s = store.state.settings || {};
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box wide">
          <div class="modal-header">
            <div class="row" style="font-weight:700;font-size:15px">
              <i data-lucide="settings" style="width:17px;height:17px;color:var(--accent)"></i>
              <span>设置中心：Google Drive 云同步 · AI 助手 · 数据导出备份</span>
            </div>
            <button class="btn btn-icon btn-ghost" id="m-close"><i data-lucide="x" style="width:16px;height:16px"></i></button>
          </div>

          <div class="subtab-bar" style="padding:8px 20px">
            <button class="subtab-btn ${tab === 'gdrive' ? 'active' : ''}" data-stab="gdrive">☁️ Google Drive 同步</button>
            <button class="subtab-btn ${tab === 'ai' ? 'active' : ''}" data-stab="ai">✨ AI 助手配置</button>
            <button class="subtab-btn ${tab === 'backup' ? 'active' : ''}" data-stab="backup">📦 数据导出与备份</button>
          </div>

          <div class="modal-body">
            ${tab === 'gdrive' ? `
              <div style="padding:13px 15px;border-radius:10px;background:var(--accent-soft);border:1px solid rgba(37,99,235,0.22);font-size:13px">
                <b>完全 0 元免费 · 15GB 个人云盘同步</b><br/>
                PaperAtlas 仅申请最安全的 <code>drive.file</code> 权限，只会在你的 Google Drive 中创建并读写专属的 <b>PaperAtlas/</b> 文件夹（包含 <code>library.json</code>、<code>pdfs/</code> 和 <code>images/</code>），绝不会读取你的任何其他文件。
              </div>

              <div class="form-field">
                <label class="form-label">Google OAuth 2.0 Client ID</label>
                <input class="input mono" id="cfg-gd-cid" value="${escapeHtml(s.gdriveClientId || '')}" placeholder="例如：1234567890-xxxx.apps.googleusercontent.com" />
              </div>

              <label class="row small" style="cursor:pointer">
                <input type="checkbox" id="cfg-gd-auto" ${s.gdriveAutoSync ? 'checked' : ''} />
                <span>每次修改笔记/高亮后自动在后台同步到 Google Drive</span>
              </label>

              <div class="row wrap" style="gap:8px">
                <button class="btn btn-primary" id="gd-connect-btn">
                  <i data-lucide="cloud" style="width:15px;height:15px"></i>
                  <span>${gdrive.isSignedIn() ? '立即双向同步' : '授权登录 Google Drive 并同步'}</span>
                </button>
                ${gdrive.isSignedIn() ? `<button class="btn btn-danger" id="gd-disconnect-btn">断开连接</button>` : ''}
                ${s.gdriveLastSyncAt ? `<span class="small muted">上次同步：${s.gdriveLastSyncAt.replace('T', ' ').slice(0, 19)}</span>` : ''}
              </div>
              <div id="gd-live-status" class="small" style="min-height:18px;color:${gdrive.lastError ? 'var(--danger)' : 'var(--text-muted)'}">
                ${gdrive.lastError ? `⚠️ 上次错误：${escapeHtml(gdrive.lastError)}` : ''}
              </div>

              <details style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg-sidebar)" ${!s.gdriveClientId ? 'open' : ''}>
                <summary style="font-weight:650;cursor:pointer;font-size:13px">📖 3 分钟免费获取你的专属 Google OAuth Client ID（无需绑卡）</summary>
                <ol class="small" style="margin:10px 0 4px;padding-left:18px;line-height:1.8;color:var(--text-secondary)">
                  <li>打开 <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">Google Cloud Console ↗</a>，新建一个免费项目（如 <code>PaperAtlas</code>）。</li>
                  <li>左侧菜单进入 <b>APIs &amp; Services → Library</b>，搜索 <b>Google Drive API</b> 并点击 <b>Enable（启用）</b>。</li>
                  <li>进入 <b>OAuth consent screen（或 Google Auth Platform）</b> → 选择 <b>External（外部）</b> → 填应用名 <code>PaperAtlas</code>，在 <b>Test users</b> 中添加你自己的 Gmail 邮箱。</li>
                  <li>进入 <b>Credentials → Create Credentials → OAuth client ID</b>，类型选 <b>Web application</b>。</li>
                  <li>在 <b>Authorized JavaScript origins（已获授权的 JavaScript 来源）</b> 中添加当前网址：
                    <code style="background:var(--bg-surface);padding:2px 6px;border-radius:4px;border:1px solid var(--border)">${escapeHtml(originUrl)}</code>
                    <button class="btn btn-sm" id="copy-origin-btn" style="margin-left:6px;padding:1px 7px">复制</button>
                  </li>
                  <li>复制生成的 <b>Client ID</b> 粘贴到上方输入框，点击「授权登录 Google Drive 并同步」即可永久免费使用！</li>
                </ol>
              </details>
            ` : tab === 'ai' ? `
              <div class="form-grid">
                <div class="form-field">
                  <label class="form-label">模型服务商</label>
                  <select class="select" id="cfg-ai-provider">
                    <option value="gemini" ${s.aiProvider !== 'openai' ? 'selected' : ''}>Google Gemini API（推荐，有免费额度）</option>
                    <option value="openai" ${s.aiProvider === 'openai' ? 'selected' : ''}>OpenAI 兼容接口（DeepSeek / Kimi / OpenAI / Ollama）</option>
                  </select>
                </div>
                <div class="form-field">
                  <label class="form-label">模型名称 (Model)</label>
                  <input class="input mono" id="cfg-ai-model" value="${escapeHtml(s.aiModel || 'gemini-4-hydrogen')}" placeholder="gemini-4-neon / gemini-4-hydrogen / deepseek-chat" />
                </div>
                <div class="form-field full" id="gemini-presets-row" style="display:${s.aiProvider !== 'openai' ? 'flex' : 'none'}">
                  <label class="form-label">Gemini 4 快捷选择</label>
                  <div class="row wrap" style="gap:6px">
                    <button type="button" class="btn btn-sm" data-preset-model="gemini-4-neon">⚡ gemini-4-neon（旗舰推理·付费API）</button>
                    <button type="button" class="btn btn-sm" data-preset-model="gemini-4-hydrogen">🆓 gemini-4-hydrogen（极速1M·支持免费额度）</button>
                    <button type="button" class="btn btn-sm" data-preset-model="gemini-4-carbon">💎 gemini-4-carbon（前沿模型·付费API）</button>
                  </div>
                </div>
                <div class="form-field full">
                  <label class="form-label">API Key（仅存在本机浏览器 IndexedDB，同步云盘时会自动脱敏不上传）</label>
                  <input class="input mono" type="password" id="cfg-ai-key" value="${escapeHtml(s.aiApiKey || '')}" placeholder="粘贴你的 API Key" />
                </div>
                <div class="form-field full" id="openai-url-row" style="display:${s.aiProvider === 'openai' ? 'flex' : 'none'}">
                  <label class="form-label">Base URL（OpenAI 兼容端点）</label>
                  <input class="input mono" id="cfg-ai-url" value="${escapeHtml(s.aiBaseUrl || 'https://api.openai.com/v1')}" placeholder="如 https://api.deepseek.com/v1" />
                </div>
              </div>
              <div class="small muted">
                💡 提示：Gemini API Key 可在 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio ↗</a> 免费申请。配置后即可解锁 <b>6.1 一键中文总结与翻译</b>、<b>6.2 智能打标</b> 与 <b>6.3 个人论文库问答</b>。
              </div>
            ` : `
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="panel-card" style="margin:0;padding:14px">
                  <div style="font-weight:650;margin-bottom:4px">📦 完整 JSON 备份</div>
                  <div class="small muted" style="margin-bottom:10px">包含全部论文、笔记、荧光笔高亮、脉络关联、打卡记录及粘贴的截图。</div>
                  <div class="row" style="gap:6px">
                    <button class="btn btn-sm btn-primary" id="exp-json">导出 JSON</button>
                    <label class="btn btn-sm" style="cursor:pointer">
                      导入恢复
                      <input type="file" accept=".json" id="imp-json" style="display:none" />
                    </label>
                  </div>
                </div>
                <div class="panel-card" style="margin:0;padding:14px">
                  <div style="font-weight:650;margin-bottom:4px">📝 Markdown 笔记压缩包</div>
                  <div class="small muted" style="margin-bottom:10px">将每篇论文导出为带 YAML Frontmatter 和高亮摘录的 .md 文件，兼容 Obsidian。</div>
                  <button class="btn btn-sm" id="exp-md-zip">导出 .zip 笔记包</button>
                </div>
                <div class="panel-card" style="margin:0;padding:14px">
                  <div style="font-weight:650;margin-bottom:4px">📊 CSV 表格</div>
                  <div class="small muted" style="margin-bottom:10px">UTF-8 BOM 格式，可直接用 Excel / Numbers / Notion 导入。</div>
                  <button class="btn btn-sm" id="exp-csv">导出 CSV</button>
                </div>
                <div class="panel-card" style="margin:0;padding:14px">
                  <div style="font-weight:650;margin-bottom:4px">📑 BibTeX 引用库</div>
                  <div class="small muted" style="margin-bottom:10px">一键生成 .bib 文件，写 LaTeX 论文直接引用。</div>
                  <button class="btn btn-sm" id="exp-bib">导出 .bib</button>
                </div>
              </div>
            `}
          </div>

          <div class="modal-footer">
            <button class="btn" id="m-cancel">关闭</button>
            ${tab !== 'backup' ? `<button class="btn btn-primary" id="cfg-save-btn">保存设置</button>` : ''}
          </div>
        </div>
      </div>
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    root.querySelector('#m-close')?.addEventListener('click', () => store.closeModal());
    root.querySelector('#m-cancel')?.addEventListener('click', () => store.closeModal());
    root.querySelectorAll('[data-stab]').forEach(b => {
      b.addEventListener('click', () => { tab = b.dataset.stab; paint(); });
    });

    if (tab === 'gdrive') {
      root.querySelector('#copy-origin-btn')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(originUrl);
        store.toast(`已复制来源地址：${originUrl}`, 'success');
      });
      root.querySelector('#cfg-save-btn')?.addEventListener('click', () => {
        store.updateSettings({
          gdriveClientId: root.querySelector('#cfg-gd-cid').value.trim(),
          gdriveAutoSync: root.querySelector('#cfg-gd-auto').checked,
        });
        store.toast('Google Drive 配置已保存', 'success');
      });
      root.querySelector('#gd-connect-btn')?.addEventListener('click', () => {
        const cid = root.querySelector('#cfg-gd-cid').value.trim();
        const autoSync = root.querySelector('#cfg-gd-auto').checked;
        // Mutate settings silently BEFORE OAuth so we DO NOT destroy modal DOM or break Safari/mobile click gesture!
        store.state.settings.gdriveClientId = cid;
        store.state.settings.gdriveAutoSync = autoSync;
        const btn = root.querySelector('#gd-connect-btn');
        const statusEl = root.querySelector('#gd-live-status');
        if (btn) btn.disabled = true;
        if (statusEl) {
          statusEl.style.color = 'var(--accent-text)';
          statusEl.textContent = gdrive.isSignedIn() ? '正在双向同步中，请稍候...' : '正在打开 Google 授权窗口...';
        }
        const task = gdrive.isSignedIn() ? store.syncGoogleDrive(false) : store.connectAndSyncDrive();
        task.then(() => {
          store.persist(false);
          paint();
        }).catch((err) => {
          if (btn) btn.disabled = false;
          if (statusEl) {
            statusEl.style.color = 'var(--danger)';
            statusEl.textContent = `❌ 同步失败：${err.message}`;
          }
          store.toast(err.message, 'error');
        });
      });
      root.querySelector('#gd-disconnect-btn')?.addEventListener('click', () => {
        gdrive.disconnect();
        store.toast('已断开 Google Drive 连接', 'info');
        paint();
      });
    } else if (tab === 'ai') {
      const provSel = root.querySelector('#cfg-ai-provider');
      provSel?.addEventListener('change', (e) => {
        const isOpenai = e.target.value === 'openai';
        root.querySelector('#openai-url-row').style.display = isOpenai ? 'flex' : 'none';
        const gRow = root.querySelector('#gemini-presets-row');
        if (gRow) gRow.style.display = isOpenai ? 'none' : 'flex';
        const mInp = root.querySelector('#cfg-ai-model');
        if (isOpenai && mInp.value.startsWith('gemini')) mInp.value = 'deepseek-chat';
        if (!isOpenai && !mInp.value.startsWith('gemini')) mInp.value = 'gemini-4-hydrogen';
      });
      root.querySelectorAll('[data-preset-model]').forEach(btn => {
        btn.addEventListener('click', () => {
          const mInp = root.querySelector('#cfg-ai-model');
          if (mInp) mInp.value = btn.dataset.presetModel;
        });
      });
      root.querySelector('#cfg-save-btn')?.addEventListener('click', () => {
        store.updateSettings({
          aiProvider: provSel.value,
          aiModel: root.querySelector('#cfg-ai-model').value.trim(),
          aiApiKey: root.querySelector('#cfg-ai-key').value.trim(),
          aiBaseUrl: root.querySelector('#cfg-ai-url').value.trim(),
        });
        store.toast('AI 助手配置已保存！', 'success');
        store.closeModal();
      });
    } else if (tab === 'backup') {
      root.querySelector('#exp-json')?.addEventListener('click', () => exportJSONBackup(store.state));
      root.querySelector('#imp-json')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          const lib = await importJSONBackup(f);
          store.replaceLibrary(lib);
          store.closeModal();
        } catch (err) {
          store.toast(err.message, 'error');
        }
      });
      root.querySelector('#exp-md-zip')?.addEventListener('click', () => exportMarkdownZip(store.state).catch(e => store.toast(e.message, 'error')));
      root.querySelector('#exp-csv')?.addEventListener('click', () => exportCSV(store.state));
      root.querySelector('#exp-bib')?.addEventListener('click', () => exportBibTeX(store.state.papers));
    }
  };

  paint();
}

// ==================== 4.5 SHAREABLE SUMMARY CARD MODAL ====================
function renderShareCardModal(root) {
  let period = 'year'; // year | month | all
  let posterStyle = 'light'; // light | dark | academic

  const paint = () => {
    const stats = computeAnalytics(store.state);
    const now = new Date();
    const label = period === 'year'
      ? `${now.getFullYear()} 年度论文阅读报告`
      : period === 'month'
        ? `${now.getFullYear()} 年 ${now.getMonth() + 1} 月阅读月报`
        : `PaperAtlas 个人学术里程碑`;

    const countVal = period === 'year' ? stats.yearCount : period === 'month' ? stats.monthCount : stats.readCount;
    const favPaper = [...store.state.papers].sort((a, b) => (b.rating || 0) - (a.rating || 0))[0];

    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <div style="font-weight:700;font-size:15px">🖼️ 生成年度 / 月度阅读总结分享卡</div>
            <button class="btn btn-icon btn-ghost" id="m-close"><i data-lucide="x" style="width:16px;height:16px"></i></button>
          </div>
          <div class="modal-body">
            <div class="row-between wrap">
              <div class="segmented">
                <button class="${period === 'year' ? 'active' : ''}" data-sp="year">年度报告</button>
                <button class="${period === 'month' ? 'active' : ''}" data-sp="month">本月报告</button>
                <button class="${period === 'all' ? 'active' : ''}" data-sp="all">累计总览</button>
              </div>
              <div class="segmented">
                <button class="${posterStyle === 'light' ? 'active' : ''}" data-st="light">极简白</button>
                <button class="${posterStyle === 'dark' ? 'active' : ''}" data-st="dark">暗黑夜空</button>
                <button class="${posterStyle === 'academic' ? 'active' : ''}" data-st="academic">深海蓝金</button>
              </div>
            </div>

            <div class="share-poster ${posterStyle === 'dark' ? 'poster-dark' : posterStyle === 'academic' ? 'poster-academic' : ''}" id="share-poster-node">
              <div class="row-between" style="margin-bottom:18px">
                <div>
                  <div style="font-size:12px;opacity:0.7;letter-spacing:0.06em;text-transform:uppercase;font-weight:600">PAPERATLAS · READING SUMMARY</div>
                  <div style="font-size:21px;font-weight:800;margin-top:2px;letter-spacing:-0.02em">${label}</div>
                </div>
                <div style="font-size:26px">🎓</div>
              </div>

              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:18px">
                <div style="padding:12px;border-radius:10px;background:rgba(127,127,127,0.12)">
                  <div style="font-size:11.5px;opacity:0.75">已读论文</div>
                  <div class="mono" style="font-size:26px;font-weight:800">${countVal}<span style="font-size:13px;font-weight:500"> 篇</span></div>
                </div>
                <div style="padding:12px;border-radius:10px;background:rgba(127,127,127,0.12)">
                  <div style="font-size:11.5px;opacity:0.75">专注时长</div>
                  <div style="font-size:21px;font-weight:800;margin-top:3px">${formatMinutes(stats.totalMinutes)}</div>
                </div>
                <div style="padding:12px;border-radius:10px;background:rgba(127,127,127,0.12)">
                  <div style="font-size:11.5px;opacity:0.75">最长连击</div>
                  <div class="mono" style="font-size:26px;font-weight:800">${stats.longestStreak}<span style="font-size:13px;font-weight:500"> 天</span></div>
                </div>
              </div>

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;font-size:12.5px">
                <div>
                  <div style="opacity:0.7;margin-bottom:5px;font-weight:600">最常阅读顶会 / 期刊</div>
                  <div>${stats.topVenues.slice(0, 3).map(v => `${escapeHtml(v.name)} (${v.count})`).join(' · ') || '—'}</div>
                </div>
                <div>
                  <div style="opacity:0.7;margin-bottom:5px;font-weight:600">核心研究关键词</div>
                  <div>${stats.topTags.slice(0, 4).map(t => `#${escapeHtml(t.name)}`).join(' ') || '—'}</div>
                </div>
              </div>

              ${favPaper ? `
                <div style="padding:11px 13px;border-radius:10px;background:rgba(127,127,127,0.12);margin-bottom:14px">
                  <div style="font-size:11px;opacity:0.75;margin-bottom:2px">⭐ 最推荐高分论文</div>
                  <div style="font-weight:700;font-size:13.5px">${escapeHtml(favPaper.title)}</div>
                  ${favPaper.tldr ? `<div style="font-size:12px;opacity:0.85;margin-top:2px">${escapeHtml(favPaper.tldr)}</div>` : ''}
                </div>
              ` : ''}

              <div class="row-between" style="font-size:11.5px;opacity:0.75;padding-top:10px;border-top:1px solid rgba(127,127,127,0.22)">
                <span>🖍️ ${stats.highlightCount} 条荧光笔高亮 · 🏆 已解锁 ${stats.unlockedBadges}/${stats.badges.length} 枚徽章</span>
                <span class="mono">${now.toISOString().slice(0, 10)}</span>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" id="m-cancel">关闭</button>
            <button class="btn btn-primary" id="dl-poster-btn">
              <i data-lucide="download" style="width:14px;height:14px"></i>下载高清 PNG 图片
            </button>
          </div>
        </div>
      </div>
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    root.querySelector('#m-close')?.addEventListener('click', () => store.closeModal());
    root.querySelector('#m-cancel')?.addEventListener('click', () => store.closeModal());
    root.querySelectorAll('[data-sp]').forEach(b => b.addEventListener('click', () => { period = b.dataset.sp; paint(); }));
    root.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { posterStyle = b.dataset.st; paint(); }));

    root.querySelector('#dl-poster-btn')?.addEventListener('click', async () => {
      const node = root.querySelector('#share-poster-node');
      if (!node || !window.htmlToImage) {
        store.toast('图片导出库未就绪', 'error');
        return;
      }
      try {
        const dataUrl = await window.htmlToImage.toPng(node, { pixelRatio: 2.5 });
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `paperatlas-summary-${period}-${new Date().toISOString().slice(0, 10)}.png`;
        a.click();
        store.toast('高清总结分享卡已保存！', 'success');
      } catch (err) {
        store.toast('导出图片失败：' + err.message, 'error');
      }
    });
  };
  paint();
}

// ==================== 1.4 NEW COLLECTION MODAL ====================
function renderCollectionModal(root) {
  let pickedColor = TAG_PALETTE[0];
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box" style="max-width:420px">
        <div class="modal-header">
          <div style="font-weight:700">新建研究合集 / 文件夹</div>
          <button class="btn btn-icon btn-ghost" id="m-close"><i data-lucide="x" style="width:16px;height:16px"></i></button>
        </div>
        <div class="modal-body">
          <div class="form-field">
            <label class="form-label">合集名称</label>
            <input class="input" id="col-name-inp" placeholder="如：毕业论文 Related Work、多模态大模型" autofocus />
          </div>
          <div class="form-field">
            <label class="form-label">标识颜色</label>
            <div class="row wrap" style="gap:8px">
              ${TAG_PALETTE.map((c, i) => `
                <button class="hl-swatch" data-col-c="${c}" style="background:${c};border-color:${i === 0 ? 'var(--text-primary)' : 'transparent'}"></button>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" id="m-cancel">取消</button>
          <button class="btn btn-primary" id="col-create-btn">创建合集</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#m-close')?.addEventListener('click', () => store.closeModal());
  root.querySelector('#m-cancel')?.addEventListener('click', () => store.closeModal());
  root.querySelectorAll('[data-col-c]').forEach(btn => {
    btn.addEventListener('click', () => {
      pickedColor = btn.dataset.colC;
      root.querySelectorAll('[data-col-c]').forEach(b => {
        b.style.borderColor = b.dataset.colC === pickedColor ? 'var(--text-primary)' : 'transparent';
      });
    });
  });
  root.querySelector('#col-create-btn')?.addEventListener('click', () => {
    const name = root.querySelector('#col-name-inp').value.trim();
    if (!name) { store.toast('请输入合集名称', 'info'); return; }
    store.addCollection(name, pickedColor);
    store.closeModal();
  });
}
