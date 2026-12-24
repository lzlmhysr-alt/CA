// Library View: 1.1-1.5 (List / Card / Drag-and-Drop Kanban) + 5.1 Multi-filter search + 2.3 PDF dropzone
import { store } from '../store.js';
import { savePdfBlob } from '../db.js';
import {
  STATUS_META, STATUS_ORDER, DIFFICULTY_META, escapeHtml, hashColor, uid, formatVenueYear,
} from '../utils.js';

async function handlePdfFilesDrop(files) {
  const pdfFiles = Array.from(files || []).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
  if (!pdfFiles.length) {
    store.toast('请拖入 .pdf 格式的论文文件', 'info');
    return;
  }
  for (const file of pdfFiles) {
    let title = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
    let authors = [];
    let totalPages = 0;
    try {
      const pdfjs = await import('../../vendor/pdfjs/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.mjs';
      const buf = await file.arrayBuffer();
      const doc = await pdfjs.getDocument({ data: buf }).promise;
      totalPages = doc.numPages;
      const meta = await doc.getMetadata().catch(() => null);
      if (meta?.info?.Title && meta.info.Title.trim().length > 3) title = meta.info.Title.trim();
      if (meta?.info?.Author) {
        authors = meta.info.Author.split(/[,;]/).map(s => s.trim()).filter(Boolean);
      }
    } catch (e) {
      console.warn('PDF metadata auto-extract skipped:', e);
    }

    const paperId = uid('paper');
    await savePdfBlob(paperId, file, file.name);
    const created = store.addPaper({
      id: paperId,
      title,
      authors,
      totalPages,
      status: 'reading',
      hasPdf: true,
    });
    if (pdfFiles.length === 1) {
      store.openPaper(created.id, 'split');
    }
  }
}

function renderStarsHtml(rating = 0, paperId) {
  return `<span class="stars" data-stop="1">${[1, 2, 3, 4, 5].map(n =>
    `<button class="star-btn ${n <= rating ? 'filled' : ''}" data-rate-paper="${paperId}" data-rate-val="${n}" title="评 ${n} 星">★</button>`
  ).join('')}</span>`;
}

function renderStatusPill(status) {
  const m = STATUS_META[status] || STATUS_META.to_read;
  return `<span class="status-badge" style="color:${m.color};background:${m.bg}">${m.label}</span>`;
}

export function renderLibrary(container) {
  const { state, ui } = store;
  const papers = store.getFilteredPapers();
  const f = ui.filters;
  const allTags = store.getAllTags();
  const allVenues = store.getAllVenues();
  const colMap = Object.fromEntries(state.collections.map(c => [c.id, c]));
  const hlCounts = {};
  for (const h of state.highlights) hlCounts[h.paperId] = (hlCounts[h.paperId] || 0) + 1;

  const activeCol = f.collectionId !== 'all' ? colMap[f.collectionId] : null;
  const hasActiveFilters = ui.searchQuery || f.status !== 'all' || f.tag !== 'all' || f.venue !== 'all' || f.minRating > 0 || f.yearFrom || f.yearTo || f.hasPdfOnly;

  container.innerHTML = `
    ${state.isSeeded ? `
      <div class="seed-banner">
        <div class="row" style="gap:10px">
          <span>👋</span>
          <span>当前展示的是 <b>7 篇示例经典论文</b>（点开第一篇 <b>Attention Is All You Need</b> 可直接体验内置 PDF 荧光笔高亮 &amp; LaTeX 笔记！）。</span>
        </div>
        <button class="btn btn-sm" id="clear-seed-btn">清空示例，开始记录我的论文</button>
      </div>
    ` : ''}

    <div class="pdf-drop-banner" id="global-pdf-dropzone">
      <div class="row" style="gap:9px">
        <i data-lucide="file-up" style="width:16px;height:16px;color:var(--accent)"></i>
        <span><b>拖拽本地 PDF 到此处</b>，自动识别页数与元数据并开启荧光笔精读；或点击右上角「添加论文」粘贴 arXiv / DOI 一键抓取。</span>
      </div>
      <label class="btn btn-sm" style="cursor:pointer">
        <i data-lucide="upload" style="width:13px;height:13px"></i>
        <span>选择 PDF</span>
        <input type="file" accept="application/pdf" multiple id="quick-pdf-input" style="display:none" />
      </label>
    </div>

    <div class="filter-bar">
      <div class="search-box">
        <i data-lucide="search" style="width:15px;height:15px"></i>
        <input class="input" id="lib-search-input" placeholder="全文搜索标题、作者、笔记、荧光笔高亮..." value="${escapeHtml(ui.searchQuery)}" />
      </div>

      <select class="select" id="filter-status" style="width:auto;min-width:110px">
        <option value="all" ${f.status === 'all' ? 'selected' : ''}>全部状态</option>
        ${STATUS_ORDER.map(s => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${STATUS_META[s].label}</option>`).join('')}
      </select>

      <select class="select" id="filter-tag" style="width:auto;min-width:110px">
        <option value="all" ${f.tag === 'all' ? 'selected' : ''}>全部标签</option>
        ${allTags.map(t => `<option value="${escapeHtml(t)}" ${f.tag === t ? 'selected' : ''}>#${escapeHtml(t)}</option>`).join('')}
      </select>

      <select class="select" id="filter-venue" style="width:auto;min-width:115px">
        <option value="all" ${f.venue === 'all' ? 'selected' : ''}>全部会议/期刊</option>
        ${allVenues.map(v => `<option value="${escapeHtml(v)}" ${f.venue === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}
      </select>

      <select class="select" id="filter-rating" style="width:auto;min-width:96px">
        <option value="0" ${f.minRating === 0 ? 'selected' : ''}>任意评分</option>
        <option value="5" ${f.minRating === 5 ? 'selected' : ''}>仅 5 星</option>
        <option value="4" ${f.minRating === 4 ? 'selected' : ''}>4 星及以上</option>
        <option value="3" ${f.minRating === 3 ? 'selected' : ''}>3 星及以上</option>
      </select>

      <select class="select" id="filter-sort" style="width:auto;min-width:118px">
        <option value="updatedAt" ${f.sortBy === 'updatedAt' ? 'selected' : ''}>最近更新</option>
        <option value="completedAt" ${f.sortBy === 'completedAt' ? 'selected' : ''}>完成日期</option>
        <option value="rating" ${f.sortBy === 'rating' ? 'selected' : ''}>评分从高到低</option>
        <option value="year" ${f.sortBy === 'year' ? 'selected' : ''}>发表年份</option>
        <option value="title" ${f.sortBy === 'title' ? 'selected' : ''}>标题 A-Z</option>
      </select>

      ${hasActiveFilters ? `<button class="btn btn-sm btn-ghost" id="reset-filters-btn">重置筛选</button>` : ''}

      <div class="segmented" style="margin-left:auto">
        <button class="${ui.viewMode === 'list' ? 'active' : ''}" data-view="list" title="列表视图">
          <i data-lucide="list" style="width:14px;height:14px"></i>列表
        </button>
        <button class="${ui.viewMode === 'card' ? 'active' : ''}" data-view="card" title="卡片视图">
          <i data-lucide="layout-grid" style="width:14px;height:14px"></i>卡片
        </button>
        <button class="${ui.viewMode === 'kanban' ? 'active' : ''}" data-view="kanban" title="看板视图（支持拖拽流转状态）">
          <i data-lucide="columns-3" style="width:14px;height:14px"></i>看板
        </button>
      </div>
    </div>

    ${activeCol ? `
      <div class="row-between" style="margin-bottom:12px">
        <div class="row">
          <span class="col-dot" style="background:${escapeHtml(activeCol.color)};width:10px;height:10px"></span>
          <span style="font-weight:650">合集：${escapeHtml(activeCol.name)}</span>
          <span class="muted small">(${papers.length} 篇)</span>
        </div>
        <button class="btn btn-sm btn-ghost btn-danger" id="del-active-col-btn">删除此合集</button>
      </div>
    ` : ''}

    <div id="library-content">
      ${papers.length === 0 ? `
        <div class="panel-card" style="text-align:center;padding:48px 20px">
          <div style="font-size:34px;margin-bottom:8px">📚</div>
          <div style="font-weight:650;font-size:15px;margin-bottom:6px">没有找到符合条件的论文</div>
          <div class="muted small" style="margin-bottom:16px">点击「添加论文」粘贴 arXiv/DOI 链接自动抓取，或者直接拖入本地 PDF 文件。</div>
          <button class="btn btn-primary" id="empty-add-btn"><i data-lucide="plus" style="width:15px;height:15px"></i>添加第一篇论文</button>
        </div>
      ` : ui.viewMode === 'list' ? renderListView(papers, colMap, hlCounts)
        : ui.viewMode === 'card' ? renderCardView(papers, colMap, hlCounts)
        : renderKanbanView(papers, colMap, hlCounts)}
    </div>
  `;

  // Bind filter & dropzone events
  const dz = container.querySelector('#global-pdf-dropzone');
  dz?.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
  dz?.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
  dz?.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag-over');
    handlePdfFilesDrop(e.dataTransfer.files);
  });
  container.querySelector('#quick-pdf-input')?.addEventListener('change', (e) => handlePdfFilesDrop(e.target.files));

  container.querySelector('#clear-seed-btn')?.addEventListener('click', () => {
    if (confirm('确定清空所有示例论文、笔记和示例打卡记录吗？')) store.clearSampleData();
  });
  container.querySelector('#empty-add-btn')?.addEventListener('click', () => store.openModal('addPaper'));
  container.querySelector('#del-active-col-btn')?.addEventListener('click', () => {
    if (confirm(`删除合集「${activeCol.name}」？（合集内的论文不会被删除）`)) store.deleteCollection(activeCol.id);
  });

  const searchInput = container.querySelector('#lib-search-input');
  searchInput?.addEventListener('input', (e) => {
    store.ui.searchQuery = e.target.value;
    const pos = e.target.selectionStart;
    store.notify();
    const next = document.getElementById('lib-search-input');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  });

  const bindSelect = (id, key, parse = v => v) => {
    container.querySelector(id)?.addEventListener('change', (e) => {
      store.ui.filters[key] = parse(e.target.value);
      store.notify();
    });
  };
  bindSelect('#filter-status', 'status');
  bindSelect('#filter-tag', 'tag');
  bindSelect('#filter-venue', 'venue');
  bindSelect('#filter-rating', 'minRating', Number);
  bindSelect('#filter-sort', 'sortBy');

  container.querySelector('#reset-filters-btn')?.addEventListener('click', () => {
    store.ui.searchQuery = '';
    store.ui.filters = { ...store.ui.filters, status: 'all', tag: 'all', venue: 'all', minRating: 0, yearFrom: '', yearTo: '', hasPdfOnly: false };
    store.notify();
  });

  container.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.ui.viewMode = btn.dataset.view;
      store.notify();
    });
  });

  // Click paper row/card to open workspace
  container.querySelectorAll('[data-open-paper]').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-stop]')) return;
      store.openPaper(el.dataset.openPaper);
    });
  });

  // Inline star ratings
  container.querySelectorAll('[data-rate-paper]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pid = btn.dataset.ratePaper;
      const val = Number(btn.dataset.rateVal);
      const cur = store.getPaper(pid)?.rating || 0;
      store.updatePaper(pid, { rating: cur === val ? 0 : val });
    });
  });

  // Inline tag click filter
  container.querySelectorAll('[data-tag-click]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      store.ui.filters.tag = el.dataset.tagClick;
      store.notify();
    });
  });

  // Kanban drag-and-drop
  if (ui.viewMode === 'kanban') {
    let draggedId = null;
    container.querySelectorAll('.kanban-card').forEach(card => {
      card.addEventListener('dragstart', (e) => {
        draggedId = card.dataset.openPaper;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', draggedId);
      });
    });
    container.querySelectorAll('.kanban-col').forEach(col => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drag-over'); });
      col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const pid = e.dataTransfer.getData('text/plain') || draggedId;
        const nextStatus = col.dataset.kanbanStatus;
        if (pid && nextStatus) {
          store.updatePaper(pid, { status: nextStatus });
          store.toast(`已移动到「${STATUS_META[nextStatus].label}」`, 'success');
        }
      });
    });
  }
}

function renderListView(papers, colMap, hlCounts) {
  return `
    <div style="overflow-x:auto">
    <table class="paper-table">
      <thead>
        <tr>
          <th style="width:44%">论文标题与核心总结 (TL;DR)</th>
          <th>状态</th>
          <th>会议 / 年份</th>
          <th>评分与进度</th>
          <th>标签</th>
        </tr>
      </thead>
      <tbody>
        ${papers.map(p => {
          const pct = p.totalPages > 0 ? Math.min(100, Math.round((p.currentPage / p.totalPages) * 100)) : (['completed', 'reread'].includes(p.status) ? 100 : 0);
          const col = colMap[p.collectionId];
          const diff = DIFFICULTY_META[p.difficulty];
          const hlN = hlCounts[p.id] || 0;
          return `
            <tr data-open-paper="${p.id}">
              <td>
                <div class="paper-title-cell">
                  ${p.hasPdf ? `<span title="已附带 PDF，点击进入荧光笔精读" style="color:var(--accent);display:inline-flex"><i data-lucide="file-text" style="width:14px;height:14px"></i></span>` : ''}
                  <span>${escapeHtml(p.title)}</span>
                </div>
                ${p.tldr ? `<div class="paper-tldr-cell">${escapeHtml(p.tldr)}</div>` : ''}
                <div class="paper-authors-cell row wrap" style="gap:8px">
                  <span>${escapeHtml((p.authors || []).slice(0, 3).join(', '))}${(p.authors || []).length > 3 ? ' et al.' : ''}</span>
                  ${col ? `<span class="row" style="gap:4px"><span class="col-dot" style="background:${col.color}"></span>${escapeHtml(col.name)}</span>` : ''}
                  ${hlN > 0 ? `<span style="color:var(--warning)">🖍️ ${hlN} 条高亮</span>` : ''}
                  ${p.readCount > 1 ? `<span>🔁 ${p.readCount} 刷</span>` : ''}
                </div>
              </td>
              <td>
                ${renderStatusPill(p.status)}
                ${diff ? `<div class="small" style="margin-top:5px;color:${diff.color}">难度：${diff.label}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:500">${escapeHtml(p.venue || '—')}</div>
                <div class="muted small mono">${p.year || ''}</div>
              </td>
              <td style="min-width:130px">
                <div>${renderStarsHtml(p.rating, p.id)}</div>
                <div class="row" style="margin-top:6px;gap:6px">
                  <div class="progress-track" style="max-width:74px"><div class="progress-fill" style="width:${pct}%"></div></div>
                  <span class="small muted mono">${p.totalPages ? `${p.currentPage}/${p.totalPages}p` : `${pct}%`}</span>
                </div>
              </td>
              <td>
                <div class="row wrap" style="gap:4px">
                  ${(p.tags || []).slice(0, 4).map(t => `
                    <span class="tag-pill clickable" data-stop="1" data-tag-click="${escapeHtml(t)}">
                      <span class="col-dot" style="background:${hashColor(t)};width:6px;height:6px"></span>${escapeHtml(t)}
                    </span>
                  `).join('')}
                </div>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
    </div>
  `;
}

function renderCardView(papers, colMap, hlCounts) {
  return `
    <div class="paper-grid">
      ${papers.map(p => {
        const col = colMap[p.collectionId];
        const hlN = hlCounts[p.id] || 0;
        const pct = p.totalPages > 0 ? Math.min(100, Math.round((p.currentPage / p.totalPages) * 100)) : 0;
        return `
          <div class="paper-card" data-open-paper="${p.id}">
            <div class="row-between">
              ${renderStatusPill(p.status)}
              <div class="row" style="gap:6px">
                ${p.hasPdf ? `<span class="tag-pill" style="color:var(--accent-text);border-color:var(--accent)">PDF</span>` : ''}
                <span class="small muted mono">${escapeHtml(formatVenueYear(p.venue, p.year))}</span>
              </div>
            </div>
            <div style="font-weight:650;font-size:14.5px;line-height:1.4">${escapeHtml(p.title)}</div>
            ${p.tldr ? `<div class="paper-tldr-cell" style="-webkit-line-clamp:3">${escapeHtml(p.tldr)}</div>` : `<div class="muted small">暂无 TL;DR 总结</div>`}
            <div class="row wrap" style="gap:4px">
              ${(p.tags || []).slice(0, 4).map(t => `
                <span class="tag-pill clickable" data-stop="1" data-tag-click="${escapeHtml(t)}">
                  <span class="col-dot" style="background:${hashColor(t)};width:6px;height:6px"></span>${escapeHtml(t)}
                </span>
              `).join('')}
            </div>
            <div class="row-between" style="margin-top:auto;padding-top:8px;border-top:1px solid var(--border)">
              ${renderStarsHtml(p.rating, p.id)}
              <div class="row small muted" style="gap:8px">
                ${hlN > 0 ? `<span>🖍️ ${hlN}</span>` : ''}
                ${p.totalPages ? `<span class="mono">${p.currentPage}/${p.totalPages}p (${pct}%)</span>` : ''}
                ${col ? `<span class="col-dot" style="background:${col.color}" title="${escapeHtml(col.name)}"></span>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderKanbanView(papers, colMap, hlCounts) {
  return `
    <div class="kanban-board">
      ${STATUS_ORDER.map(status => {
        const meta = STATUS_META[status];
        const colPapers = papers.filter(p => p.status === status);
        return `
          <div class="kanban-col" data-kanban-status="${status}">
            <div class="kanban-col-header">
              <span class="status-badge" style="color:${meta.color};background:${meta.bg}">${meta.label}</span>
              <span class="small muted mono">${colPapers.length}</span>
            </div>
            ${colPapers.map(p => `
              <div class="kanban-card" draggable="true" data-open-paper="${p.id}">
                <div style="font-weight:600;font-size:13px;line-height:1.35">${escapeHtml(p.title)}</div>
                ${p.tldr ? `<div class="small muted" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escapeHtml(p.tldr)}</div>` : ''}
                <div class="row-between small muted" style="margin-top:4px">
                  <span class="mono">${escapeHtml(formatVenueYear(p.venue, p.year))}</span>
                  <span>${p.rating ? '★'.repeat(p.rating) : ''}</span>
                </div>
                ${hlCounts[p.id] ? `<div class="small" style="color:var(--warning)">🖍️ ${hlCounts[p.id]} 条高亮</div>` : ''}
              </div>
            `).join('')}
          </div>
        `;
      }).join('')}
    </div>
  `;
}
