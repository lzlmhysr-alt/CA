// 3.2 & 3.3 Structured Markdown + LaTeX + ==Highlighter== + Typography (Font/Size/Bold/Italic) + Image Paste Notes Editor
import { store } from '../store.js';
import { saveImageBlob } from '../db.js';
import { renderMarkdown, ACADEMIC_NOTE_TEMPLATE, escapeHtml, uid } from '../utils.js';

const NOTE_FONTS = {
  sans:  { label: '无衬线', css: '-apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif' },
  serif: { label: '学术宋体', css: 'Georgia, "Songti SC", "Noto Serif SC", "STSong", "SimSun", serif' },
  kaiti: { label: '优雅楷体', css: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", serif' },
  mono:  { label: '等宽字体', css: '"SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace' },
};

const NOTE_SIZES = [12, 13, 14, 15, 16, 18, 20, 22];

export function mountNotesEditor(container, paper, { onNotesChange } = {}) {
  let mode = 'preview'; // edit | preview | split
  if (!paper.notes || !paper.notes.trim()) mode = 'split';

  let fontKey = localStorage.getItem('pa_note_font') || 'sans';
  if (!NOTE_FONTS[fontKey]) fontKey = 'sans';
  let fontSize = Number(localStorage.getItem('pa_note_size')) || 14;
  if (!NOTE_SIZES.includes(fontSize)) fontSize = 14;

  const render = () => {
    const curPaper = store.getPaper(paper.id) || paper;
    const activeFontCss = NOTE_FONTS[fontKey].css;
    const typographyStyle = `font-family:${activeFontCss};font-size:${fontSize}px;`;

    container.innerHTML = `
      <div class="notes-toolbar">
        <div class="row wrap" style="gap:4px">
          <select class="select" id="note-font-select" title="切换笔记字体" style="width:auto;padding:3px 7px;font-size:12px;height:26px">
            ${Object.entries(NOTE_FONTS).map(([k, v]) => `<option value="${k}" ${fontKey === k ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>

          <select class="select mono" id="note-size-select" title="调整笔记字号" style="width:auto;padding:3px 6px;font-size:12px;height:26px">
            ${NOTE_SIZES.map(sz => `<option value="${sz}" ${fontSize === sz ? 'selected' : ''}>${sz}px</option>`).join('')}
          </select>

          <span style="width:1px;height:16px;background:var(--border);margin:0 2px"></span>

          <button class="btn btn-sm btn-ghost" id="btn-fmt-bold" title="加粗 (⌘B)" style="font-weight:800;min-width:26px;padding:3px 6px">B</button>
          <button class="btn btn-sm btn-ghost" id="btn-fmt-italic" title="斜体 (⌘I)" style="font-style:italic;font-family:Georgia,serif;min-width:26px;padding:3px 6px">I</button>
          <button class="btn btn-sm btn-ghost" id="btn-fmt-strike" title="删除线" style="text-decoration:line-through;min-width:26px;padding:3px 6px">S</button>
          <button class="btn btn-sm btn-ghost" id="btn-fmt-heading" title="插入二级标题" style="font-weight:700;padding:3px 6px">H2</button>

          <span style="width:1px;height:16px;background:var(--border);margin:0 2px"></span>

          <button class="btn btn-sm btn-ghost" id="btn-insert-hl" title="插入荧光笔高亮语法">
            <i data-lucide="highlighter" style="width:13px;height:13px"></i>荧光
          </button>
          <button class="btn btn-sm btn-ghost" id="btn-insert-math" title="插入 LaTeX 公式块">
            <i data-lucide="sigma" style="width:13px;height:13px"></i>LaTeX
          </button>
          <button class="btn btn-sm btn-ghost" id="btn-insert-code" title="插入代码片段">
            <i data-lucide="code-2" style="width:13px;height:13px"></i>代码
          </button>
          <label class="btn btn-sm btn-ghost" style="cursor:pointer" title="上传/粘贴论文架构图截图">
            <i data-lucide="image-plus" style="width:13px;height:13px"></i>截图
            <input type="file" accept="image/*" id="note-img-input" style="display:none" />
          </label>
          <button class="btn btn-sm btn-ghost" id="btn-insert-tpl" title="插入结构化学术笔记模板">
            <i data-lucide="layout-template" style="width:13px;height:13px"></i>模板
          </button>
        </div>

        <div class="segmented">
          <button class="${mode === 'edit' ? 'active' : ''}" data-note-mode="edit">编辑</button>
          <button class="${mode === 'split' ? 'active' : ''}" data-note-mode="split">双栏</button>
          <button class="${mode === 'preview' ? 'active' : ''}" data-note-mode="preview">预览</button>
        </div>
      </div>

      <div style="flex:1;min-height:0;display:grid;grid-template-columns:${mode === 'split' ? '1fr 1fr' : '1fr'};overflow:hidden">
        ${mode !== 'preview' ? `
          <textarea class="notes-textarea" id="notes-editor-ta" style="${typographyStyle}${mode === 'split' ? 'border-right:1px solid var(--border);' : ''}"
            placeholder="支持 Markdown、LaTeX 公式 ($...$ / $$...$$)、==荧光高亮==，⌘B 加粗 / ⌘I 斜体，直接 Cmd+V 粘贴论文截图...">${escapeHtml(curPaper.notes || '')}</textarea>
        ` : ''}
        ${mode !== 'edit' ? `
          <div class="md-preview" id="notes-preview-pane" style="${typographyStyle}">${renderMarkdown(curPaper.notes || '', store.imageUrlMap)}</div>
        ` : ''}
      </div>
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

    const ta = container.querySelector('#notes-editor-ta');
    const preview = container.querySelector('#notes-preview-pane');

    const updateNotesVal = (val) => {
      store.updatePaper(paper.id, { notes: val }, true);
      const livePreview = container.querySelector('#notes-preview-pane');
      if (livePreview) livePreview.innerHTML = renderMarkdown(val, store.imageUrlMap);
      if (onNotesChange) onNotesChange(val);
    };

    const ensureEditable = () => {
      if (mode === 'preview') {
        mode = 'split';
        render();
        return container.querySelector('#notes-editor-ta');
      }
      return ta;
    };

    const insertAtCursor = (snippet) => {
      const targetTa = ensureEditable();
      if (!targetTa) {
        const next = (store.getPaper(paper.id)?.notes || '') + '\n' + snippet;
        updateNotesVal(next);
        render();
        return;
      }
      const start = targetTa.selectionStart ?? targetTa.value.length;
      const end = targetTa.selectionEnd ?? targetTa.value.length;
      const next = targetTa.value.slice(0, start) + snippet + targetTa.value.slice(end);
      targetTa.value = next;
      targetTa.focus();
      targetTa.setSelectionRange(start + snippet.length, start + snippet.length);
      updateNotesVal(next);
    };

    // Smart inline wrapper (toggles **bold**, *italic*, ~~strike~~, ==highlight==)
    const wrapSelection = (marker, placeholder) => {
      const targetTa = ensureEditable();
      if (!targetTa) return;
      const start = targetTa.selectionStart ?? targetTa.value.length;
      const end = targetTa.selectionEnd ?? targetTa.value.length;
      const val = targetTa.value;
      const selected = val.slice(start, end);
      const mLen = marker.length;

      // Toggle off if already wrapped by the exact marker (avoid mistaking **bold** for *italic*)
      const alreadyWrapped = selected.length > 0 &&
        val.slice(Math.max(0, start - mLen), start) === marker &&
        val.slice(end, end + mLen) === marker &&
        !(marker === '*' && val.slice(Math.max(0, start - 2), start) === '**' && val.slice(end, end + 2) === '**');

      if (alreadyWrapped) {
        const next = val.slice(0, start - mLen) + selected + val.slice(end + mLen);
        targetTa.value = next;
        targetTa.focus();
        targetTa.setSelectionRange(start - mLen, end - mLen);
        updateNotesVal(next);
        return;
      }

      const inner = selected || placeholder;
      const next = val.slice(0, start) + marker + inner + marker + val.slice(end);
      targetTa.value = next;
      targetTa.focus();
      targetTa.setSelectionRange(start + mLen, start + mLen + inner.length);
      updateNotesVal(next);
    };

    ta?.addEventListener('input', (e) => updateNotesVal(e.target.value));

    // Keyboard shortcuts inside editor: Cmd/Ctrl + B (Bold), Cmd/Ctrl + I (Italic)
    ta?.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'b') {
          e.preventDefault();
          wrapSelection('**', '加粗文字');
        } else if (k === 'i') {
          e.preventDefault();
          wrapSelection('*', '斜体文字');
        }
      }
    });

    // Font family & font size controls
    container.querySelector('#note-font-select')?.addEventListener('change', (e) => {
      fontKey = e.target.value;
      localStorage.setItem('pa_note_font', fontKey);
      const css = NOTE_FONTS[fontKey].css;
      if (ta) ta.style.fontFamily = css;
      if (preview) preview.style.fontFamily = css;
    });

    container.querySelector('#note-size-select')?.addEventListener('change', (e) => {
      fontSize = Number(e.target.value) || 14;
      localStorage.setItem('pa_note_size', String(fontSize));
      if (ta) ta.style.fontSize = `${fontSize}px`;
      if (preview) preview.style.fontSize = `${fontSize}px`;
    });

    // Inline formatting buttons
    container.querySelector('#btn-fmt-bold')?.addEventListener('click', () => wrapSelection('**', '加粗文字'));
    container.querySelector('#btn-fmt-italic')?.addEventListener('click', () => wrapSelection('*', '斜体文字'));
    container.querySelector('#btn-fmt-strike')?.addEventListener('click', () => wrapSelection('~~', '删除线文字'));
    container.querySelector('#btn-fmt-heading')?.addEventListener('click', () => {
      const targetTa = ensureEditable();
      if (!targetTa) return;
      const start = targetTa.selectionStart ?? targetTa.value.length;
      const lineStart = targetTa.value.lastIndexOf('\n', start - 1) + 1;
      const prefix = targetTa.value.slice(lineStart, lineStart + 4);
      let next, delta;
      if (prefix.startsWith('## ')) {
        next = targetTa.value.slice(0, lineStart) + '### ' + targetTa.value.slice(lineStart + 3);
        delta = 1;
      } else if (prefix.startsWith('### ')) {
        next = targetTa.value.slice(0, lineStart) + targetTa.value.slice(lineStart + 4);
        delta = -4;
      } else {
        next = targetTa.value.slice(0, lineStart) + '## ' + targetTa.value.slice(lineStart);
        delta = 3;
      }
      targetTa.value = next;
      targetTa.focus();
      targetTa.setSelectionRange(Math.max(0, start + delta), Math.max(0, start + delta));
      updateNotesVal(next);
    });

    // 3.3 Clipboard image paste directly into notes!
    const handleImageFile = async (file) => {
      if (!file || !file.type.startsWith('image/')) return;
      const imgId = uid('img');
      await saveImageBlob(imgId, file);
      store.imageUrlMap[imgId] = URL.createObjectURL(file);
      insertAtCursor(`\n![论文截图](paper-img://${imgId})\n`);
      store.toast('截图已保存并插入笔记（支持同步到 Google Drive）', 'success');
    };

    ta?.addEventListener('paste', (e) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find(i => i.type.startsWith('image/'));
      if (imgItem) {
        e.preventDefault();
        handleImageFile(imgItem.getAsFile());
      }
    });

    container.querySelector('#note-img-input')?.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleImageFile(e.target.files[0]);
    });

    container.querySelector('#btn-insert-tpl')?.addEventListener('click', () => {
      if (mode === 'preview') mode = 'split';
      const cur = store.getPaper(paper.id)?.notes || '';
      const next = cur.trim() ? `${cur}\n\n${ACADEMIC_NOTE_TEMPLATE}` : ACADEMIC_NOTE_TEMPLATE;
      updateNotesVal(next);
      render();
    });

    container.querySelector('#btn-insert-hl')?.addEventListener('click', () => wrapSelection('==', '核心重点内容'));

    container.querySelector('#btn-insert-math')?.addEventListener('click', () => {
      insertAtCursor('\n$$\n\\mathcal{L}(\\theta) = -\\sum_{i} y_i \\log \\hat{y}_i\n$$\n');
    });

    container.querySelector('#btn-insert-code')?.addEventListener('click', () => {
      insertAtCursor('\n```python\n# 核心伪代码 / 复现片段\ndef forward(x):\n    return x\n```\n');
    });

    container.querySelectorAll('[data-note-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.noteMode;
        render();
      });
    });
  };

  render();

  return {
    appendMarkdown(snippet) {
      const cur = store.getPaper(paper.id)?.notes || '';
      const next = cur.trim() ? `${cur}\n\n${snippet}` : snippet;
      store.updatePaper(paper.id, { notes: next }, true);
      render();
    },
    refresh: render,
  };
}
