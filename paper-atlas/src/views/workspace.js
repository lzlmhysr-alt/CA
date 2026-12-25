// Paper Workspace View: Split PDF + Highlighter + Notes + Metadata + Focus Timer (3.1) + Relations (3.5) + AI (6.1/6.2)
import { store } from '../store.js';
import { PdfReaderController } from './pdf-reader.js';
import { mountNotesEditor } from './notes-editor.js';
import { generatePaperSummary, suggestTagsAndMeta } from '../ai.js';
import {
  STATUS_META, STATUS_ORDER, DIFFICULTY_META, HIGHLIGHT_COLORS, RELATION_TYPES,
  escapeHtml, hashColor, formatVenueYear,
} from '../utils.js';

let activePdfCtrl = null;
let activeNotesApi = null;
let activeSplitCleanup = null;
let activeRightRefresh = null;
let rightSubTab = 'notes'; // notes | highlights | info | relations
let hlFilterColor = 'all';

export function refreshWorkspaceAfterSync() {
  if (activeRightRefresh) activeRightRefresh();
  if (activePdfCtrl) activePdfCtrl.refreshAllHighlights();
}

export function cleanupWorkspace() {
  if (activePdfCtrl) {
    activePdfCtrl.destroy();
    activePdfCtrl = null;
  }
  if (activeSplitCleanup) {
    activeSplitCleanup();
    activeSplitCleanup = null;
  }
  activeNotesApi = null;
  activeRightRefresh = null;
}

export function renderWorkspace(container) {
  cleanupWorkspace();
  const paper = store.getPaper(store.ui.activePaperId);
  if (!paper) {
    container.innerHTML = `<div class="page-scroll"><div class="panel-card">未找到该论文，请返回论文库。</div></div>`;
    return;
  }

  const layout = store.ui.workspaceTab || 'split'; // split | pdf | notes
  const hlCount = (store.state.highlights || []).filter(h => h.paperId === paper.id).length;
  const relCount = (store.state.relations || []).filter(r => r.fromId === paper.id || r.toId === paper.id).length;

  container.innerHTML = `
    <div class="workspace-shell">
      <div class="workspace-header">
        <div class="row" style="min-width:240px;flex:1;gap:10px">
          <button class="btn btn-sm btn-ghost" id="ws-back-btn">
            <i data-lucide="arrow-left" style="width:15px;height:15px"></i>返回
          </button>
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(paper.title)}">
              ${escapeHtml(paper.title)}
            </div>
            <div class="small muted row wrap" style="gap:8px">
              <span>${escapeHtml(formatVenueYear(paper.venue, paper.year) || '未标注出处')}</span>
              ${paper.arxivId ? `<a href="https://arxiv.org/abs/${escapeHtml(paper.arxivId)}" target="_blank" rel="noopener">arXiv:${escapeHtml(paper.arxivId)} ↗</a>` : ''}
              ${paper.codeUrl ? `<a href="${escapeHtml(paper.codeUrl)}" target="_blank" rel="noopener">GitHub 代码 ↗</a>` : ''}
            </div>
          </div>
        </div>

        <div class="row wrap" style="gap:8px">
          <select class="select" id="ws-status-select" style="width:auto;padding:4px 8px;font-size:12.5px">
            ${STATUS_ORDER.map(s => `<option value="${s}" ${paper.status === s ? 'selected' : ''}>${STATUS_META[s].label}</option>`).join('')}
          </select>

          <button class="btn btn-sm" id="ws-ai-summary-btn" title="6.1 AI 生成结构化中文精读总结与摘要翻译">
            <i data-lucide="sparkles" style="width:13px;height:13px;color:var(--accent)"></i>AI 总结
          </button>
          <button class="btn btn-sm" id="ws-ai-tag-btn" title="6.2 AI 自动推荐标签、难度与 TL;DR">
            <i data-lucide="tags" style="width:13px;height:13px"></i>AI 打标
          </button>

          <div class="segmented">
            <button class="${layout === 'split' ? 'active' : ''}" data-ws-layout="split" title="左 PDF 右笔记分屏">分屏</button>
            <button class="${layout === 'pdf' ? 'active' : ''}" data-ws-layout="pdf" title="全屏 PDF 阅读">仅 PDF</button>
            <button class="${layout === 'notes' ? 'active' : ''}" data-ws-layout="notes" title="全屏笔记与信息">仅笔记</button>
          </div>
        </div>
      </div>

      <div class="workspace-body ${layout !== 'split' ? 'single-pane' : ''}" id="ws-split-container">
        ${layout !== 'notes' ? `<div class="pane pane-left" id="ws-pdf-pane" style="${layout === 'split' ? `flex-basis:${store.ui.splitRatio}%` : ''}"></div>` : ''}
        ${layout === 'split' ? `<div class="split-resizer" id="ws-split-resizer" title="左右拖拽调整 PDF 与笔记宽度比例（双击恢复 50:50）"></div>` : ''}
        ${layout !== 'pdf' ? `
          <div class="pane pane-right" id="ws-right-pane">
            <div class="subtab-bar">
              <button class="subtab-btn ${rightSubTab === 'notes' ? 'active' : ''}" data-subtab="notes">
                <i data-lucide="file-pen-line" style="width:14px;height:14px"></i>精读笔记
              </button>
              <button class="subtab-btn ${rightSubTab === 'highlights' ? 'active' : ''}" data-subtab="highlights">
                <i data-lucide="highlighter" style="width:14px;height:14px"></i>荧光笔高亮 <span class="mono small" id="ws-hl-count">(${hlCount})</span>
              </button>
              <button class="subtab-btn ${rightSubTab === 'info' ? 'active' : ''}" data-subtab="info">
                <i data-lucide="sliders-horizontal" style="width:14px;height:14px"></i>元信息与刷数
              </button>
              <button class="subtab-btn ${rightSubTab === 'relations' ? 'active' : ''}" data-subtab="relations">
                <i data-lucide="git-branch" style="width:14px;height:14px"></i>论文脉络 (${relCount})
              </button>
            </div>
            <div id="ws-right-content" style="flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden"></div>
          </div>
        ` : ''}
      </div>
    </div>
  `;

  window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

  // Bind header controls
  container.querySelector('#ws-back-btn')?.addEventListener('click', () => store.navigate('library'));
  container.querySelector('#ws-status-select')?.addEventListener('change', (e) => {
    store.updatePaper(paper.id, { status: e.target.value });
    store.toast(`阅读状态已更新为「${STATUS_META[e.target.value].label}」`, 'success');
  });

  container.querySelectorAll('[data-ws-layout]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.ui.workspaceTab = btn.dataset.wsLayout;
      store.notify();
    });
  });

  // Draggable Split-Pane Resizer (25% - 75%, double-click resets to 50%)
  const resizer = container.querySelector('#ws-split-resizer');
  const splitBox = container.querySelector('#ws-split-container');
  const leftPane = container.querySelector('#ws-pdf-pane');
  if (resizer && splitBox && leftPane) {
    let dragging = false;
    const applyRatio = (pct) => {
      const clamped = Math.min(75, Math.max(25, Math.round(pct * 10) / 10));
      store.ui.splitRatio = clamped;
      leftPane.style.flexBasis = `${clamped}%`;
    };
    resizer.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });
    const onMove = (e) => {
      if (!dragging) return;
      const rect = splitBox.getBoundingClientRect();
      if (!rect.width) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      applyRatio(pct);
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      localStorage.setItem('pa_split_ratio', String(store.ui.splitRatio));
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    activeSplitCleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    resizer.addEventListener('dblclick', () => {
      applyRatio(50);
      localStorage.setItem('pa_split_ratio', '50');
      store.toast('已恢复 PDF 与笔记 50:50 比例', 'info');
    });
  }

  // 6.1 AI Auto-summary & translation
  container.querySelector('#ws-ai-summary-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = '生成中...';
    try {
      const pdfText = activePdfCtrl?.extractedText || '';
      const md = await generatePaperSummary(store.state.settings, store.getPaper(paper.id), pdfText);
      const block = `## ✨ AI 精读总结与摘要翻译\n\n${md}`;
      if (activeNotesApi && rightSubTab === 'notes') {
        activeNotesApi.appendMarkdown(block);
      } else {
        const cur = store.getPaper(paper.id)?.notes || '';
        store.updatePaper(paper.id, { notes: cur.trim() ? `${cur}\n\n${block}` : block });
        rightSubTab = 'notes';
        renderRightTab();
      }
      store.toast('AI 总结已写入精读笔记！', 'success');
    } catch (err) {
      store.toast(err.message, 'error');
      if (err.message.includes('API Key')) store.openModal('settings', { tab: 'ai' });
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i data-lucide="sparkles" style="width:13px;height:13px;color:var(--accent)"></i>AI 总结`;
      window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    }
  });

  // 6.2 AI Smart Tagging & Classification
  container.querySelector('#ws-ai-tag-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = '分析中...';
    try {
      const p = store.getPaper(paper.id);
      const suggestion = await suggestTagsAndMeta(
        store.state.settings,
        p,
        store.state.collections,
        store.getAllTags()
      );
      const mergedTags = Array.from(new Set([...(p.tags || []), ...(suggestion.tags || [])]));
      store.updatePaper(paper.id, {
        tags: mergedTags,
        tldr: p.tldr || suggestion.tldr || '',
        difficulty: suggestion.difficulty || p.difficulty,
        collectionId: p.collectionId || suggestion.collectionId || '',
      });
      store.toast(`AI 已智能补充 ${suggestion.tags?.length || 0} 个标签与 TL;DR！`, 'success');
    } catch (err) {
      store.toast(err.message, 'error');
      if (err.message.includes('API Key')) store.openModal('settings', { tab: 'ai' });
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i data-lucide="tags" style="width:13px;height:13px"></i>AI 打标`;
      window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    }
  });

  // Render Right Subtab content
  const renderRightTab = () => {
    const rightContent = container.querySelector('#ws-right-content');
    if (!rightContent) return;
    const p = store.getPaper(paper.id);
    if (!p) return;

    container.querySelectorAll('[data-subtab]').forEach(b => {
      b.classList.toggle('active', b.dataset.subtab === rightSubTab);
    });
    const cntEl = container.querySelector('#ws-hl-count');
    if (cntEl) cntEl.textContent = `(${(store.state.highlights || []).filter(h => h.paperId === p.id).length})`;

    if (rightSubTab === 'notes') {
      activeNotesApi = mountNotesEditor(rightContent, p);
    } else if (rightSubTab === 'highlights') {
      activeNotesApi = null;
      renderHighlightsSubtab(rightContent, p);
    } else if (rightSubTab === 'info') {
      activeNotesApi = null;
      renderInfoSubtab(rightContent, p);
    } else if (rightSubTab === 'relations') {
      activeNotesApi = null;
      renderRelationsSubtab(rightContent, p);
    }
    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
  };
  activeRightRefresh = renderRightTab;

  container.querySelectorAll('[data-subtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      rightSubTab = btn.dataset.subtab;
      renderRightTab();
    });
  });

  // Mount Left PDF Reader
  const pdfPane = container.querySelector('#ws-pdf-pane');
  if (pdfPane) {
    activePdfCtrl = new PdfReaderController(pdfPane, paper, {
      onInsertQuote: (hl) => {
        const cLabel = HIGHLIGHT_COLORS[hl.color]?.label || '摘录';
        const snippet = `> **[P.${hl.pageNumber} · ${cLabel}]** ${hl.text}${hl.note ? `\n> \n> 💬 *批注*：${hl.note}` : ''}`;
        if (activeNotesApi && rightSubTab === 'notes') {
          activeNotesApi.appendMarkdown(snippet);
        } else {
          const cur = store.getPaper(paper.id)?.notes || '';
          store.updatePaper(paper.id, { notes: cur.trim() ? `${cur}\n\n${snippet}` : snippet }, true);
          rightSubTab = 'notes';
          renderRightTab();
        }
        store.toast('已将荧光笔摘录插入到笔记！', 'success');
      },
      onHighlightsChanged: () => {
        const cntEl = container.querySelector('#ws-hl-count');
        if (cntEl) cntEl.textContent = `(${(store.state.highlights || []).filter(h => h.paperId === paper.id).length})`;
        if (rightSubTab === 'highlights') renderRightTab();
      },
    });
    activePdfCtrl.mount();
  }

  renderRightTab();
}

function renderHighlightsSubtab(el, paper) {
  const all = (store.state.highlights || [])
    .filter(h => h.paperId === paper.id)
    .sort((a, b) => a.pageNumber - b.pageNumber);
  const filtered = hlFilterColor === 'all' ? all : all.filter(h => h.color === hlFilterColor);

  el.innerHTML = `
    <div style="padding:12px 16px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div class="row wrap" style="gap:5px">
        <button class="btn btn-sm ${hlFilterColor === 'all' ? 'btn-primary' : ''}" data-hl-f="all">全部 (${all.length})</button>
        ${Object.entries(HIGHLIGHT_COLORS).map(([k, c]) => {
          const n = all.filter(h => h.color === k).length;
          return `
            <button class="btn btn-sm ${hlFilterColor === k ? 'btn-primary' : ''}" data-hl-f="${k}" style="gap:5px">
              <span style="width:10px;height:10px;border-radius:50%;background:${c.hex};border:1px solid ${c.border}"></span>
              ${c.label} (${n})
            </button>
          `;
        }).join('')}
      </div>
      ${all.length ? `<button class="btn btn-sm" id="export-all-hl-to-notes">全部汇总进笔记</button>` : ''}
    </div>

    <div style="flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px">
      ${filtered.length === 0 ? `
        <div style="text-align:center;padding:42px 16px" class="muted">
          <div style="font-size:28px;margin-bottom:8px">🖍️</div>
          <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px">还没有荧光笔高亮</div>
          <div class="small">在左侧 PDF 中直接用鼠标划选任意文字，就会弹出 5 色荧光笔与批注栏！</div>
        </div>
      ` : filtered.map(h => {
        const c = HIGHLIGHT_COLORS[h.color] || HIGHLIGHT_COLORS.yellow;
        return `
          <div class="hl-item" style="border-left-color:${c.border}">
            <div class="row-between small muted">
              <span class="row" style="gap:6px">
                <span style="width:10px;height:10px;border-radius:50%;background:${c.hex};border:1px solid ${c.border}"></span>
                <b>${c.label}</b> · 第 ${h.pageNumber} 页
              </span>
              <div class="row" style="gap:4px">
                <button class="btn btn-sm btn-ghost" data-hl-jump="${h.id}" title="跳回 PDF 原文位置">定位</button>
                <button class="btn btn-sm btn-ghost" data-hl-quote="${h.id}" title="插入到 Markdown 笔记">入笔记</button>
                <button class="btn btn-sm btn-ghost btn-danger" data-hl-del="${h.id}" title="删除">删</button>
              </div>
            </div>
            <div class="hl-quote" data-hl-jump="${h.id}">“${escapeHtml(h.text)}”</div>
            ${h.note ? `<div class="hl-note-box">💬 ${escapeHtml(h.note)}</div>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;

  el.querySelectorAll('[data-hl-f]').forEach(btn => {
    btn.addEventListener('click', () => {
      hlFilterColor = btn.dataset.hlF;
      renderHighlightsSubtab(el, paper);
    });
  });

  el.querySelectorAll('[data-hl-jump]').forEach(btn => {
    btn.addEventListener('click', () => {
      const hl = all.find(x => x.id === btn.dataset.hlJump);
      if (!hl) return;
      if (store.ui.workspaceTab === 'notes') {
        store.ui.workspaceTab = 'split';
        store.notify();
        setTimeout(() => activePdfCtrl?.scrollToHighlight(hl.id), 350);
      } else {
        activePdfCtrl?.scrollToHighlight(hl.id);
      }
    });
  });

  el.querySelectorAll('[data-hl-quote]').forEach(btn => {
    btn.addEventListener('click', () => {
      const hl = all.find(x => x.id === btn.dataset.hlQuote);
      if (!hl) return;
      const cLabel = HIGHLIGHT_COLORS[hl.color]?.label || '高亮';
      const snippet = `> **[P.${hl.pageNumber} · ${cLabel}]** ${hl.text}${hl.note ? `\n> \n> 💬 *批注*：${hl.note}` : ''}`;
      const cur = store.getPaper(paper.id)?.notes || '';
      store.updatePaper(paper.id, { notes: cur.trim() ? `${cur}\n\n${snippet}` : snippet }, true);
      store.toast('已插入到精读笔记', 'success');
    });
  });

  el.querySelectorAll('[data-hl-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.deleteHighlight(btn.dataset.hlDel);
      activePdfCtrl?.refreshAllHighlights();
      renderHighlightsSubtab(el, paper);
    });
  });

  el.querySelector('#export-all-hl-to-notes')?.addEventListener('click', () => {
    const md = `## 🖍️ 荧光笔高亮汇总\n\n` + all.map(h => {
      const cLabel = HIGHLIGHT_COLORS[h.color]?.label || '高亮';
      return `- **[P.${h.pageNumber} · ${cLabel}]** ==${h.text}==${h.note ? `\n  - 💬 批注：${h.note}` : ''}`;
    }).join('\n');
    const cur = store.getPaper(paper.id)?.notes || '';
    store.updatePaper(paper.id, { notes: cur.trim() ? `${cur}\n\n${md}` : md }, true);
    store.toast(`已将全部 ${all.length} 条高亮汇总写入笔记！`, 'success');
  });
}

function renderInfoSubtab(el, paper) {
  el.innerHTML = `
    <div style="flex:1;overflow-y:auto;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
      <div class="form-grid">
        <div class="form-field full">
          <label class="form-label">一句话核心总结 (TL;DR)</label>
          <input class="input" id="info-tldr" value="${escapeHtml(paper.tldr || '')}" placeholder="用一句话概括这篇论文的贡献..." />
        </div>
        <div class="form-field full">
          <label class="form-label">论文标题</label>
          <input class="input" id="info-title" value="${escapeHtml(paper.title || '')}" />
        </div>
        <div class="form-field full">
          <label class="form-label">作者（逗号分隔）</label>
          <input class="input" id="info-authors" value="${escapeHtml((paper.authors || []).join(', '))}" />
        </div>
        <div class="form-field">
          <label class="form-label">会议 / 期刊 (Venue)</label>
          <input class="input" id="info-venue" value="${escapeHtml(paper.venue || '')}" placeholder="如 NeurIPS 2024" />
        </div>
        <div class="form-field">
          <label class="form-label">发表年份</label>
          <input class="input" type="number" id="info-year" value="${paper.year || ''}" />
        </div>
        <div class="form-field">
          <label class="form-label">研究合集</label>
          <select class="select" id="info-col">
            <option value="">无合集</option>
            ${store.state.collections.map(c => `<option value="${c.id}" ${paper.collectionId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label class="form-label">阅读难度</label>
          <select class="select" id="info-diff">
            ${Object.entries(DIFFICULTY_META).map(([k, v]) => `<option value="${k}" ${paper.difficulty === k ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label class="form-label">当前页码 / 总页数</label>
          <div class="row">
            <input class="input" type="number" id="info-curpage" value="${paper.currentPage || 0}" min="0" />
            <span>/</span>
            <input class="input" type="number" id="info-totpage" value="${paper.totalPages || 0}" min="0" />
          </div>
        </div>
        <div class="form-field">
          <label class="form-label">评分 (1-5 星)</label>
          <select class="select" id="info-rating">
            <option value="0" ${!paper.rating ? 'selected' : ''}>未评分</option>
            ${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${paper.rating === n ? 'selected' : ''}>${'★'.repeat(n)} (${n} 星)</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label class="form-label">论文链接 (arXiv / DOI URL)</label>
          <input class="input" id="info-url" value="${escapeHtml(paper.url || '')}" />
        </div>
        <div class="form-field">
          <label class="form-label">官方代码仓库 (GitHub)</label>
          <input class="input" id="info-code" value="${escapeHtml(paper.codeUrl || '')}" />
        </div>
        <div class="form-field full">
          <label class="form-label">标签（逗号分隔）</label>
          <input class="input" id="info-tags" value="${escapeHtml((paper.tags || []).join(', '))}" placeholder="如 LLM, SOTA, 长上下文" />
        </div>
        <div class="form-field full">
          <label class="form-label">摘要 (Abstract)</label>
          <textarea class="textarea" id="info-abstract" rows="3">${escapeHtml(paper.abstract || '')}</textarea>
        </div>
      </div>

      <div class="row-between">
        <button class="btn btn-danger btn-sm" id="ws-delete-paper">删除此论文</button>
        <button class="btn btn-primary" id="info-save-btn">保存修改</button>
      </div>

      <!-- 3.1 Reread History -->
      <div style="border-top:1px solid var(--border);padding-top:14px">
        <div class="row-between" style="margin-bottom:10px">
          <span style="font-weight:650">🔁 多刷记录（累计 ${paper.readCount || 0} 刷）</span>
        </div>
        <div class="row" style="gap:8px;margin-bottom:10px">
          <input class="input" id="rr-note" placeholder="记录本次重读收获（如：二刷推完公式推导）" style="flex:1" />
          <input class="input" id="rr-mins" type="number" value="30" style="width:76px" title="本次耗时（分钟）" />
          <button class="btn btn-sm btn-primary" id="rr-add-btn">+ 记一刷</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px">
          ${(paper.rereadLogs || []).length === 0 ? `<div class="small muted">暂无多刷记录，读完二刷/三刷时可在这里留痕。</div>` :
            paper.rereadLogs.map((r, i) => `
              <div style="padding:8px 11px;border:1px solid var(--border);border-radius:8px;background:var(--bg-sidebar);font-size:12.5px">
                <div class="row-between muted small">
                  <span><b>第 ${paper.rereadLogs.length - i} 刷</b> · ${r.date}</span>
                  <span class="mono">${r.minutes} 分钟</span>
                </div>
                ${r.note ? `<div style="margin-top:3px">${escapeHtml(r.note)}</div>` : ''}
              </div>
            `).join('')}
        </div>
      </div>
    </div>
  `;

  el.querySelector('#info-save-btn')?.addEventListener('click', () => {
    store.updatePaper(paper.id, {
      tldr: el.querySelector('#info-tldr').value.trim(),
      title: el.querySelector('#info-title').value.trim() || paper.title,
      authors: el.querySelector('#info-authors').value.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
      venue: el.querySelector('#info-venue').value.trim(),
      year: Number(el.querySelector('#info-year').value) || paper.year,
      collectionId: el.querySelector('#info-col').value,
      difficulty: el.querySelector('#info-diff').value,
      currentPage: Number(el.querySelector('#info-curpage').value) || 0,
      totalPages: Number(el.querySelector('#info-totpage').value) || 0,
      rating: Number(el.querySelector('#info-rating').value) || 0,
      url: el.querySelector('#info-url').value.trim(),
      codeUrl: el.querySelector('#info-code').value.trim(),
      tags: el.querySelector('#info-tags').value.split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
      abstract: el.querySelector('#info-abstract').value.trim(),
    });
    store.toast('论文元信息已保存', 'success');
  });

  el.querySelector('#rr-add-btn')?.addEventListener('click', () => {
    const note = el.querySelector('#rr-note').value;
    const mins = Number(el.querySelector('#rr-mins').value) || 20;
    store.addRereadLog(paper.id, { mode: 'reread', minutes: mins, note });
  });

  el.querySelector('#ws-delete-paper')?.addEventListener('click', () => {
    if (confirm(`确定彻底删除论文《${paper.title}》及其笔记和高亮吗？`)) {
      store.deletePaper(paper.id);
    }
  });
}

function renderRelationsSubtab(el, paper) {
  const others = store.state.papers.filter(p => p.id !== paper.id);
  const outgoing = store.state.relations.filter(r => r.fromId === paper.id);
  const incoming = store.state.relations.filter(r => r.toId === paper.id);

  el.innerHTML = `
    <div style="flex:1;overflow-y:auto;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
      <div style="padding:13px;border:1px solid var(--border);border-radius:10px;background:var(--bg-sidebar)">
        <div style="font-weight:650;font-size:13px;margin-bottom:9px">添加论文演进 / 引用关联（自动同步到知识图谱）</div>
        <div class="row wrap" style="gap:8px;margin-bottom:8px">
          <span class="small muted">本文</span>
          <select class="select" id="rel-type" style="width:auto">
            ${Object.entries(RELATION_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}
          </select>
          <select class="select" id="rel-target" style="flex:1;min-width:180px">
            <option value="">选择目标论文...</option>
            ${others.map(o => `<option value="${o.id}">${escapeHtml(o.title)} (${o.year || ''})</option>`).join('')}
          </select>
        </div>
        <div class="row" style="gap:8px">
          <input class="input" id="rel-note" placeholder="简要说明联系（例如：用分块计算解决了它的 O(N²) 显存瓶颈）" />
          <button class="btn btn-primary btn-sm" id="rel-add-btn">添加关联</button>
        </div>
      </div>

      <div>
        <div class="small muted" style="font-weight:650;margin-bottom:8px">本文指向的论文（${outgoing.length}）</div>
        ${outgoing.length === 0 ? `<div class="small muted">暂无记录</div>` : outgoing.map(r => {
          const target = store.getPaper(r.toId);
          const rm = RELATION_TYPES[r.type] || RELATION_TYPES.related;
          if (!target) return '';
          return `
            <div class="hl-item" style="border-left-color:${rm.color};margin-bottom:8px">
              <div class="row-between">
                <span class="status-badge" style="color:${rm.color};background:${rm.color}18">${rm.label}</span>
                <button class="btn btn-sm btn-ghost btn-danger" data-del-rel="${r.id}">移除</button>
              </div>
              <div style="font-weight:600;cursor:pointer;color:var(--accent-text)" data-jump-paper="${target.id}">
                ${escapeHtml(target.title)} (${target.year || ''}) →
              </div>
              ${r.note ? `<div class="small muted">${escapeHtml(r.note)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>

      <div>
        <div class="small muted" style="font-weight:650;margin-bottom:8px">指向本文的后续工作（${incoming.length}）</div>
        ${incoming.length === 0 ? `<div class="small muted">暂无后续论文指向本文</div>` : incoming.map(r => {
          const src = store.getPaper(r.fromId);
          const rm = RELATION_TYPES[r.type] || RELATION_TYPES.related;
          if (!src) return '';
          return `
            <div class="hl-item" style="border-left-color:${rm.color};margin-bottom:8px">
              <div style="font-weight:600;cursor:pointer;color:var(--accent-text)" data-jump-paper="${src.id}">
                ← ${escapeHtml(src.title)} (${src.year || ''})
              </div>
              <div class="small muted"><b style="color:${rm.color}">${rm.label}</b> 本文 ${r.note ? `· ${escapeHtml(r.note)}` : ''}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  el.querySelector('#rel-add-btn')?.addEventListener('click', () => {
    const toId = el.querySelector('#rel-target').value;
    const type = el.querySelector('#rel-type').value;
    const note = el.querySelector('#rel-note').value;
    if (!toId) { store.toast('请先选择目标论文', 'info'); return; }
    store.addRelation(paper.id, toId, type, note);
    renderRelationsSubtab(el, paper);
  });

  el.querySelectorAll('[data-del-rel]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.deleteRelation(btn.dataset.delRel);
      renderRelationsSubtab(el, paper);
    });
  });

  el.querySelectorAll('[data-jump-paper]').forEach(btn => {
    btn.addEventListener('click', () => store.openPaper(btn.dataset.jumpPaper));
  });
}
