// 2.3 Built-in PDF Viewer + Fluorescent Multi-Color Highlighter & Annotations
import { store } from '../store.js';
import { getPdfRecord, savePdfBlob } from '../db.js';
import { HIGHLIGHT_COLORS, escapeHtml } from '../utils.js';

let pdfjsLib = null;
async function getPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import('../../vendor/pdfjs/pdf.min.mjs');
  pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.mjs';
  return pdfjsLib;
}

/**
 * Merge fragmented/overlapping TextLayer selection rects into clean, non-overlapping per-line
 * fluorescent marker bands (eliminates double-underlines and dark stacked alpha stripes).
 */
function mergeHighlightRects(rects = []) {
  const valid = rects.filter(r => r && r.w > 0.15 && r.h > 0.15 && r.h < 25);
  if (valid.length <= 1) return valid;

  // Drop giant wrapper/container boxes that span multiple lines
  const heights = valid.map(r => r.h).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 1.5;
  const filtered = valid.filter(r => r.h <= medH * 2.1);
  const pool = filtered.length ? filtered : valid;

  // Sort by vertical center then horizontal start
  const sorted = [...pool].sort((a, b) => {
    const cyA = a.y + a.h / 2;
    const cyB = b.y + b.h / 2;
    if (Math.abs(cyA - cyB) > medH * 0.5) return cyA - cyB;
    return a.x - b.x;
  });

  // Group into visual lines
  const lines = [];
  for (const r of sorted) {
    const cy = r.y + r.h / 2;
    let targetLine = null;
    for (const line of lines) {
      if (Math.abs(cy - line.cy) <= Math.max(0.45, medH * 0.55)) {
        targetLine = line;
        break;
      }
    }
    if (!targetLine) {
      lines.push({ cy, rects: [r] });
    } else {
      targetLine.rects.push(r);
      targetLine.cy = targetLine.rects.reduce((s, item) => s + item.y + item.h / 2, 0) / targetLine.rects.length;
    }
  }

  // Merge each line into a single clean horizontal band (splitting only if there's a huge column gap > 6%)
  const merged = [];
  for (const line of lines) {
    const row = line.rects.sort((a, b) => a.x - b.x);
    const ys = row.map(r => r.y).sort((a, b) => a - b);
    const hs = row.map(r => r.h).sort((a, b) => a - b);
    const lineY = ys[Math.floor(ys.length / 2)];
    const lineH = Math.min(medH * 1.25, hs[Math.floor(hs.length / 2)]);

    let cur = { x: row[0].x, right: row[0].x + row[0].w };
    for (let i = 1; i < row.length; i++) {
      const r = row[i];
      if (r.x <= cur.right + 5.5) {
        cur.right = Math.max(cur.right, r.x + r.w);
      } else {
        merged.push({
          x: +cur.x.toFixed(3),
          y: +lineY.toFixed(3),
          w: +(cur.right - cur.x).toFixed(3),
          h: +lineH.toFixed(3),
        });
        cur = { x: r.x, right: r.x + r.w };
      }
    }
    merged.push({
      x: +cur.x.toFixed(3),
      y: +lineY.toFixed(3),
      w: +(cur.right - cur.x).toFixed(3),
      h: +lineH.toFixed(3),
    });
  }

  // Prevent adjacent lines from vertically overlapping (keep a crisp hairline gap)
  merged.sort((a, b) => a.y - b.y || a.x - b.x);
  const gap = 0.14;
  for (let i = 0; i < merged.length - 1; i++) {
    const a = merged[i];
    const b = merged[i + 1];
    // Only trim if horizontally overlapping (same column)
    const horizOverlap = a.x < b.x + b.w && b.x < a.x + a.w;
    if (horizOverlap && a.y + a.h > b.y - gap) {
      const mid = (a.y + a.h + b.y) / 2;
      const newAH = Math.max(0.6, mid - gap / 2 - a.y);
      const newBY = mid + gap / 2;
      const newBH = Math.max(0.6, b.y + b.h - newBY);
      a.h = +newAH.toFixed(3);
      b.y = +newBY.toFixed(3);
      b.h = +newBH.toFixed(3);
    }
  }

  return merged;
}

export class PdfReaderController {
  constructor(mountEl, paper, { onInsertQuote, onHighlightsChanged } = {}) {
    this.mountEl = mountEl;
    this.paper = paper;
    this.onInsertQuote = onInsertQuote || (() => {});
    this.onHighlightsChanged = onHighlightsChanged || (() => {});
    this.scale = 1.15;
    this.pdfDoc = null;
    this.numPages = 0;
    this.currentPage = Math.max(1, paper.currentPage || 1);
    this.activeColor = 'yellow';
    this.floatingEl = null;
    this.destroyed = false;
    this.extractedText = '';
    this._onDocClick = this._handleOutsideClick.bind(this);
    document.addEventListener('mousedown', this._onDocClick);
  }

  destroy() {
    this.destroyed = true;
    this.clearFloating();
    document.removeEventListener('mousedown', this._onDocClick);
    if (this.pdfDoc) {
      try { this.pdfDoc.destroy(); } catch {}
    }
  }

  clearFloating() {
    if (this.floatingEl) {
      this.floatingEl.remove();
      this.floatingEl = null;
    }
  }

  _handleOutsideClick(e) {
    if (this.floatingEl && !this.floatingEl.contains(e.target)) {
      this.clearFloating();
    }
  }

  async mount() {
    this.renderShell();
    await this.loadPdfIfAvailable();
  }

  renderShell() {
    const colorBtns = Object.entries(HIGHLIGHT_COLORS).map(([key, c]) => `
      <button class="hl-swatch" data-pick-hl="${key}" title="默认荧光笔：${c.label}"
        style="background:${c.hex};width:18px;height:18px;border-color:${this.activeColor === key ? 'var(--text-primary)' : 'transparent'}"></button>
    `).join('');

    this.mountEl.innerHTML = `
      <div class="pdf-toolbar">
        <div class="row" style="gap:6px">
          <button class="btn btn-sm btn-icon" id="pdf-prev-btn" title="上一页">
            <i data-lucide="chevron-left" style="width:14px;height:14px"></i>
          </button>
          <span class="small mono" id="pdf-page-indicator">${this.currentPage} / ${this.paper.totalPages || '—'}</span>
          <button class="btn btn-sm btn-icon" id="pdf-next-btn" title="下一页">
            <i data-lucide="chevron-right" style="width:14px;height:14px"></i>
          </button>
          <span style="width:1px;height:16px;background:var(--border);margin:0 2px"></span>
          <button class="btn btn-sm btn-icon" id="pdf-zoom-out" title="缩小">
            <i data-lucide="zoom-out" style="width:14px;height:14px"></i>
          </button>
          <span class="small mono" id="pdf-zoom-label">${Math.round(this.scale * 100)}%</span>
          <button class="btn btn-sm btn-icon" id="pdf-zoom-in" title="放大">
            <i data-lucide="zoom-in" style="width:14px;height:14px"></i>
          </button>
          <button class="btn btn-sm" id="pdf-fit-width" title="自动缩放 PDF 贴合当前分屏宽度" style="padding:3px 7px">适宽</button>
        </div>

        <div class="row" style="gap:7px">
          <span class="small muted" title="在 PDF 上划选文字即可弹出荧光笔工具栏">🖍️</span>
          <div class="row" style="gap:4px">${colorBtns}</div>
          <label class="btn btn-sm" style="cursor:pointer" title="上传或替换本地 PDF">
            <i data-lucide="upload" style="width:13px;height:13px"></i>
            <span>${this.paper.hasPdf ? '替换 PDF' : '上传 PDF'}</span>
            <input type="file" accept="application/pdf" id="ws-pdf-upload" style="display:none" />
          </label>
        </div>
      </div>
      <div class="pdf-viewport" id="pdf-viewport"></div>
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

    this.mountEl.querySelector('#pdf-zoom-in')?.addEventListener('click', () => {
      this.scale = Math.min(2.4, +(this.scale + 0.15).toFixed(2));
      this.renderAllPages();
    });
    this.mountEl.querySelector('#pdf-zoom-out')?.addEventListener('click', () => {
      this.scale = Math.max(0.6, +(this.scale - 0.15).toFixed(2));
      this.renderAllPages();
    });
    this.mountEl.querySelector('#pdf-fit-width')?.addEventListener('click', async () => {
      if (!this.pdfDoc) return;
      const vpEl = this.mountEl.querySelector('#pdf-viewport');
      if (!vpEl) return;
      const page1 = await this.pdfDoc.getPage(1);
      const baseVp = page1.getViewport({ scale: 1 });
      const targetScale = (vpEl.clientWidth - 36) / baseVp.width;
      this.scale = Math.min(2.4, Math.max(0.5, +targetScale.toFixed(2)));
      this.renderAllPages();
    });
    this.mountEl.querySelector('#pdf-prev-btn')?.addEventListener('click', () => this.scrollToPage(Math.max(1, this.currentPage - 1)));
    this.mountEl.querySelector('#pdf-next-btn')?.addEventListener('click', () => this.scrollToPage(Math.min(this.numPages || 1, this.currentPage + 1)));

    this.mountEl.querySelectorAll('[data-pick-hl]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeColor = btn.dataset.pickHl;
        this.mountEl.querySelectorAll('[data-pick-hl]').forEach(b => {
          b.style.borderColor = b.dataset.pickHl === this.activeColor ? 'var(--text-primary)' : 'transparent';
        });
        store.toast(`已切换荧光笔：${HIGHLIGHT_COLORS[this.activeColor].label}`, 'info');
      });
    });

    this.mountEl.querySelector('#ws-pdf-upload')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      await this.attachPdfFile(file);
    });
  }

  async attachPdfFile(file) {
    await savePdfBlob(this.paper.id, file, file.name);
    store.updatePaper(this.paper.id, { hasPdf: true, isSamplePdf: false }, true);
    this.paper = store.getPaper(this.paper.id);
    store.toast(`已加载 PDF：${file.name}`, 'success');
    await this.loadPdfIfAvailable();
  }

  async loadPdfIfAvailable() {
    const viewport = this.mountEl.querySelector('#pdf-viewport');
    if (!viewport) return;

    let arrayBuffer = null;
    const rec = await getPdfRecord(this.paper.id);
    if (rec?.blob) {
      arrayBuffer = await rec.blob.arrayBuffer();
    } else if (this.paper.isSamplePdf) {
      try {
        const res = await fetch('./sample-paper.pdf');
        if (res.ok) arrayBuffer = await res.arrayBuffer();
      } catch (e) {
        console.warn('Sample PDF load failed:', e);
      }
    }

    if (!arrayBuffer) {
      viewport.innerHTML = `
        <div class="panel-card" style="max-width:440px;text-align:center;margin-top:48px;padding:34px 26px" id="pdf-empty-drop">
          <div style="font-size:38px;margin-bottom:10px">📄</div>
          <div style="font-weight:650;font-size:15px;margin-bottom:6px">尚未绑定本地 PDF 文件</div>
          <div class="muted small" style="margin-bottom:18px;line-height:1.6">
            拖入论文 PDF 到这里，即可直接在浏览器内阅读、使用 <b>5 色荧光笔划词高亮 + 批注</b>，并自动同步到你的 Google Drive。
          </div>
          <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">
            <label class="btn btn-primary" style="cursor:pointer">
              <i data-lucide="file-up" style="width:15px;height:15px"></i>
              <span>上传本地 PDF</span>
              <input type="file" accept="application/pdf" id="empty-pdf-upload" style="display:none" />
            </label>
            ${this.paper.url ? `<a class="btn" href="${escapeHtml(this.paper.url)}" target="_blank" rel="noopener">前往原网页下载 ↗</a>` : ''}
          </div>
        </div>
      `;
      window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
      viewport.querySelector('#empty-pdf-upload')?.addEventListener('change', (e) => {
        if (e.target.files?.[0]) this.attachPdfFile(e.target.files[0]);
      });
      const dz = viewport.querySelector('#pdf-empty-drop');
      dz?.addEventListener('dragover', (e) => { e.preventDefault(); dz.style.borderColor = 'var(--accent)'; });
      dz?.addEventListener('dragleave', () => { dz.style.borderColor = ''; });
      dz?.addEventListener('drop', (e) => {
        e.preventDefault();
        dz.style.borderColor = '';
        const f = e.dataTransfer.files?.[0];
        if (f) this.attachPdfFile(f);
      });
      return;
    }

    viewport.innerHTML = `<div class="muted" style="margin-top:48px">正在渲染 PDF 与文字选中层...</div>`;
    try {
      const pdfjs = await getPdfJs();
      if (this.pdfDoc) { try { this.pdfDoc.destroy(); } catch {} }
      this.pdfDoc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
      if (this.destroyed) return;
      this.numPages = this.pdfDoc.numPages;

      if (!this.paper.totalPages || this.paper.totalPages !== this.numPages) {
        store.updatePaper(this.paper.id, { totalPages: this.numPages }, true, { skipBumpUpdatedAt: true });
      }
      await this.renderAllPages();
    } catch (err) {
      viewport.innerHTML = `<div class="panel-card" style="margin-top:36px;color:var(--danger)">PDF 解析失败：${escapeHtml(err.message)}</div>`;
    }
  }

  async renderAllPages() {
    const viewportEl = this.mountEl.querySelector('#pdf-viewport');
    if (!viewportEl || !this.pdfDoc) return;

    const zoomLbl = this.mountEl.querySelector('#pdf-zoom-label');
    if (zoomLbl) zoomLbl.textContent = `${Math.round(this.scale * 100)}%`;
    const ind = this.mountEl.querySelector('#pdf-page-indicator');
    if (ind) ind.textContent = `${this.currentPage} / ${this.numPages}`;

    viewportEl.innerHTML = '';
    const pdfjs = await getPdfJs();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const allTextChunks = [];

    for (let pageNum = 1; pageNum <= this.numPages; pageNum++) {
      if (this.destroyed) return;
      const page = await this.pdfDoc.getPage(pageNum);
      const vp = page.getViewport({ scale: this.scale });

      const wrap = document.createElement('div');
      wrap.className = 'pdf-page-wrap';
      wrap.dataset.page = String(pageNum);
      wrap.style.width = `${vp.width}px`;
      wrap.style.height = `${vp.height}px`;
      wrap.style.setProperty('--scale-factor', String(this.scale));

      // 1. Canvas layer
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      wrap.appendChild(canvas);

      // 2. Highlight overlay layer
      const hlLayer = document.createElement('div');
      hlLayer.className = 'pdf-hl-layer';
      hlLayer.dataset.hlPage = String(pageNum);
      wrap.appendChild(hlLayer);

      // 3. Selectable Text layer
      const textLayerDiv = document.createElement('div');
      textLayerDiv.className = 'textLayer';
      textLayerDiv.style.width = `${vp.width}px`;
      textLayerDiv.style.height = `${vp.height}px`;
      wrap.appendChild(textLayerDiv);

      // Page number badge
      const badge = document.createElement('div');
      badge.style.cssText = 'position:absolute;bottom:6px;right:10px;font-size:11px;color:#64748b;pointer-events:none;z-index:4;font-family:monospace';
      badge.textContent = `P.${pageNum}`;
      wrap.appendChild(badge);

      viewportEl.appendChild(wrap);

      // Render canvas
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      // Render text layer
      const textContent = await page.getTextContent();
      allTextChunks.push(textContent.items.map(it => it.str).join(' '));
      if (pdfjs.TextLayer) {
        const tl = new pdfjs.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport: vp,
        });
        await tl.render();
      }

      // Mouseup inside page -> detect text selection for Fluorescent Highlighter!
      wrap.addEventListener('mouseup', (e) => {
        setTimeout(() => this.handleTextSelection(wrap, pageNum, e), 15);
      });

      // Click inside page (when not selecting text) -> hit-test highlight rects cleanly even through TextLayer!
      wrap.addEventListener('click', (e) => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
        const hit = this.hitTestHighlight(wrap, pageNum, e.clientX, e.clientY);
        if (hit) {
          e.stopPropagation();
          this.openHighlightPopover(hit, e.clientX, e.clientY);
        }
      });

      // Pointer cursor feedback when hovering over an existing highlight
      wrap.addEventListener('mousemove', (e) => {
        if (e.buttons !== 0) return;
        const hit = this.hitTestHighlight(wrap, pageNum, e.clientX, e.clientY);
        textLayerDiv.style.cursor = hit ? 'pointer' : '';
      });

      this.renderPageHighlights(pageNum);
    }

    this.extractedText = allTextChunks.join('\n\n');

    // Track current visible page on scroll
    viewportEl.onscroll = () => {
      const wraps = viewportEl.querySelectorAll('.pdf-page-wrap');
      const vTop = viewportEl.getBoundingClientRect().top + 80;
      for (const w of wraps) {
        const r = w.getBoundingClientRect();
        if (r.top <= vTop && r.bottom >= vTop) {
          const p = Number(w.dataset.page);
          if (p !== this.currentPage) {
            this.currentPage = p;
            const indEl = this.mountEl.querySelector('#pdf-page-indicator');
            if (indEl) indEl.textContent = `${p} / ${this.numPages}`;
            store.updatePaper(this.paper.id, { currentPage: p }, true, { skipBumpUpdatedAt: true });
          }
          break;
        }
      }
    };
  }

  renderPageHighlights(pageNum) {
    const hlLayer = this.mountEl.querySelector(`.pdf-hl-layer[data-hl-page="${pageNum}"]`);
    if (!hlLayer) return;
    hlLayer.innerHTML = '';

    const list = (store.state.highlights || []).filter(h => h.paperId === this.paper.id && h.pageNumber === pageNum);
    for (const hl of list) {
      const c = HIGHLIGHT_COLORS[hl.color] || HIGHLIGHT_COLORS.yellow;
      const cleanRects = mergeHighlightRects(hl.rects || []);
      for (const rect of cleanRects) {
        const div = document.createElement('div');
        div.className = 'pdf-hl-rect';
        div.dataset.hlId = hl.id;
        div.title = hl.note ? `批注：${hl.note}` : `点击编辑或批注（${c.label}）`;
        div.style.left = `${rect.x}%`;
        div.style.top = `${rect.y}%`;
        div.style.width = `${rect.w}%`;
        div.style.height = `${rect.h}%`;
        div.style.background = c.rgba;
        div.style.borderRadius = '3px';
        div.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openHighlightPopover(hl, e.clientX, e.clientY);
        });
        hlLayer.appendChild(div);
      }
    }
  }

  hitTestHighlight(pageWrap, pageNum, clientX, clientY) {
    const rect = pageWrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const px = ((clientX - rect.left) / rect.width) * 100;
    const py = ((clientY - rect.top) / rect.height) * 100;
    const list = (store.state.highlights || []).filter(h => h.paperId === this.paper.id && h.pageNumber === pageNum);
    for (let i = list.length - 1; i >= 0; i--) {
      const hl = list[i];
      for (const r of (hl.rects || [])) {
        if (px >= r.x - 0.5 && px <= r.x + r.w + 0.5 && py >= r.y - 0.5 && py <= r.y + r.h + 0.5) {
          return hl;
        }
      }
    }
    return null;
  }

  refreshAllHighlights() {
    for (let p = 1; p <= this.numPages; p++) this.renderPageHighlights(p);
  }

  handleTextSelection(pageWrap, pageNum) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2) return;

    const range = sel.getRangeAt(0);
    if (!pageWrap.contains(range.commonAncestorContainer)) return;

    const pageRect = pageWrap.getBoundingClientRect();
    const rawRects = Array.from(range.getClientRects()).filter(r => r.width > 2 && r.height > 2);
    if (!rawRects.length) return;

    // Convert to zoom-invariant percentage coordinates & merge into clean per-line bands
    const rawNorm = rawRects.map(r => ({
      x: +(((r.left - pageRect.left) / pageRect.width) * 100).toFixed(3),
      y: +(((r.top - pageRect.top) / pageRect.height) * 100).toFixed(3),
      w: +((r.width / pageRect.width) * 100).toFixed(3),
      h: +((r.height / pageRect.height) * 100).toFixed(3),
    }));
    const normRects = mergeHighlightRects(rawNorm);

    // Anchor floating bar above selection
    const first = rawRects[0];
    this.showCreationToolbar({
      pageNumber: pageNum,
      text,
      rects: normRects,
      anchorX: Math.min(window.innerWidth - 280, Math.max(12, first.left)),
      anchorY: Math.max(12, first.top - 48),
    });
  }

  showCreationToolbar({ pageNumber, text, rects, anchorX, anchorY }) {
    this.clearFloating();
    const bar = document.createElement('div');
    bar.className = 'hl-floating-bar';
    bar.style.left = `${anchorX}px`;
    bar.style.top = `${anchorY}px`;

    bar.innerHTML = `
      <span class="small muted" style="font-weight:600;padding:0 3px">荧光笔</span>
      ${Object.entries(HIGHLIGHT_COLORS).map(([k, c]) => `
        <button class="hl-swatch" data-create-color="${k}" title="${c.label}" style="background:${c.hex}"></button>
      `).join('')}
      <span style="width:1px;height:18px;background:var(--border);margin:0 2px"></span>
      <button class="btn btn-sm btn-ghost" id="hl-create-with-note" title="高亮并添加批注">
        <i data-lucide="message-square-plus" style="width:14px;height:14px"></i>批注
      </button>
    `;

    document.body.appendChild(bar);
    this.floatingEl = bar;
    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

    const commitHighlight = (color, openNoteAfter = false) => {
      const created = store.addHighlight({
        paperId: this.paper.id,
        pageNumber,
        color,
        text,
        note: '',
        rects,
      });
      window.getSelection()?.removeAllRanges();
      this.clearFloating();
      this.renderPageHighlights(pageNumber);
      this.onHighlightsChanged();
      if (openNoteAfter) {
        this.openHighlightPopover(created, anchorX, anchorY + 46);
      } else {
        store.toast(`已用「${HIGHLIGHT_COLORS[color].label}」荧光笔标记`, 'success');
      }
    };

    bar.querySelectorAll('[data-create-color]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeColor = btn.dataset.createColor;
        commitHighlight(btn.dataset.createColor, false);
      });
    });

    bar.querySelector('#hl-create-with-note')?.addEventListener('click', (e) => {
      e.stopPropagation();
      commitHighlight(this.activeColor, true);
    });
  }

  openHighlightPopover(hl, clientX, clientY) {
    this.clearFloating();
    const pop = document.createElement('div');
    pop.className = 'hl-floating-bar';
    pop.style.flexDirection = 'column';
    pop.style.alignItems = 'stretch';
    pop.style.width = '300px';
    pop.style.padding = '11px 12px';
    pop.style.gap = '8px';
    pop.style.left = `${Math.min(window.innerWidth - 320, Math.max(12, clientX - 40))}px`;
    pop.style.top = `${Math.min(window.innerHeight - 230, Math.max(12, clientY + 10))}px`;

    pop.innerHTML = `
      <div class="row-between">
        <div class="row" style="gap:5px">
          ${Object.entries(HIGHLIGHT_COLORS).map(([k, c]) => `
            <button class="hl-swatch" data-recolor="${k}" title="${c.label}"
              style="background:${c.hex};width:20px;height:20px;border-color:${hl.color === k ? 'var(--text-primary)' : 'transparent'}"></button>
          `).join('')}
        </div>
        <button class="btn btn-sm btn-ghost btn-danger" id="hl-pop-del" title="删除此高亮">
          <i data-lucide="trash-2" style="width:13px;height:13px"></i>
        </button>
      </div>
      <div class="small muted" style="max-height:54px;overflow:hidden;border-left:3px solid ${(HIGHLIGHT_COLORS[hl.color] || HIGHLIGHT_COLORS.yellow).border};padding-left:7px">
        “${escapeHtml(hl.text.slice(0, 140))}${hl.text.length > 140 ? '...' : ''}”
      </div>
      <textarea class="textarea" id="hl-pop-note" rows="2" style="min-height:58px;font-size:12.5px" placeholder="写下你的批注或思考...">${escapeHtml(hl.note || '')}</textarea>
      <div class="row-between">
        <button class="btn btn-sm" id="hl-pop-insert">
          <i data-lucide="corner-down-right" style="width:13px;height:13px"></i>插入笔记
        </button>
        <button class="btn btn-sm btn-primary" id="hl-pop-save">保存批注</button>
      </div>
    `;

    document.body.appendChild(pop);
    this.floatingEl = pop;
    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    pop.querySelector('#hl-pop-note')?.focus();

    pop.querySelectorAll('[data-recolor]').forEach(btn => {
      btn.addEventListener('click', () => {
        hl.color = btn.dataset.recolor;
        store.updateHighlight(hl.id, { color: hl.color });
        this.renderPageHighlights(hl.pageNumber);
        this.onHighlightsChanged();
        this.openHighlightPopover(hl, clientX, clientY);
      });
    });

    pop.querySelector('#hl-pop-save')?.addEventListener('click', () => {
      const note = pop.querySelector('#hl-pop-note').value.trim();
      store.updateHighlight(hl.id, { note });
      this.renderPageHighlights(hl.pageNumber);
      this.onHighlightsChanged();
      this.clearFloating();
      store.toast('批注已保存', 'success');
    });

    pop.querySelector('#hl-pop-insert')?.addEventListener('click', () => {
      const note = pop.querySelector('#hl-pop-note').value.trim();
      if (note !== hl.note) store.updateHighlight(hl.id, { note });
      this.onInsertQuote({ ...hl, note });
      this.clearFloating();
    });

    pop.querySelector('#hl-pop-del')?.addEventListener('click', () => {
      store.deleteHighlight(hl.id);
      this.renderPageHighlights(hl.pageNumber);
      this.onHighlightsChanged();
      this.clearFloating();
      store.toast('已删除高亮', 'info');
    });
  }

  scrollToPage(pageNum) {
    const el = this.mountEl.querySelector(`.pdf-page-wrap[data-page="${pageNum}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  scrollToHighlight(hlId) {
    const rect = this.mountEl.querySelector(`.pdf-hl-rect[data-hl-id="${hlId}"]`);
    if (rect) {
      rect.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rect.classList.remove('flash');
      void rect.offsetWidth;
      rect.classList.add('flash');
    }
  }
}
