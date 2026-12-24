// 3.2 & 3.3 Structured Markdown + LaTeX + ==Highlighter== + Clipboard Image Paste Notes Editor
import { store } from '../store.js';
import { saveImageBlob } from '../db.js';
import { renderMarkdown, ACADEMIC_NOTE_TEMPLATE, escapeHtml, uid } from '../utils.js';

export function mountNotesEditor(container, paper, { onNotesChange } = {}) {
  let mode = 'preview'; // edit | preview | split
  if (!paper.notes || !paper.notes.trim()) mode = 'split';

  const render = () => {
    const curPaper = store.getPaper(paper.id) || paper;
    container.innerHTML = `
      <div class="notes-toolbar">
        <div class="row wrap" style="gap:4px">
          <button class="btn btn-sm btn-ghost" id="btn-insert-tpl" title="插入结构化学术笔记模板">
            <i data-lucide="layout-template" style="width:13px;height:13px"></i>学术模板
          </button>
          <button class="btn btn-sm btn-ghost" id="btn-insert-hl" title="插入荧光笔高亮语法">
            <i data-lucide="highlighter" style="width:13px;height:13px"></i>荧光标记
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
        </div>

        <div class="segmented">
          <button class="${mode === 'edit' ? 'active' : ''}" data-note-mode="edit">编辑</button>
          <button class="${mode === 'split' ? 'active' : ''}" data-note-mode="split">双栏</button>
          <button class="${mode === 'preview' ? 'active' : ''}" data-note-mode="preview">预览</button>
        </div>
      </div>

      <div style="flex:1;min-height:0;display:grid;grid-template-columns:${mode === 'split' ? '1fr 1fr' : '1fr'};overflow:hidden">
        ${mode !== 'preview' ? `
          <textarea class="notes-textarea" id="notes-editor-ta" style="${mode === 'split' ? 'border-right:1px solid var(--border)' : ''}"
            placeholder="支持 Markdown、LaTeX 公式 ($...$ / $$...$$)、==荧光高亮==，直接 Cmd+V 粘贴论文截图...">${escapeHtml(curPaper.notes || '')}</textarea>
        ` : ''}
        ${mode !== 'edit' ? `
          <div class="md-preview" id="notes-preview-pane">${renderMarkdown(curPaper.notes || '', store.imageUrlMap)}</div>
        ` : ''}
      </div>
    `;

    window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

    const ta = container.querySelector('#notes-editor-ta');
    const preview = container.querySelector('#notes-preview-pane');

    const updateNotesVal = (val) => {
      store.updatePaper(paper.id, { notes: val }, true);
      if (preview) preview.innerHTML = renderMarkdown(val, store.imageUrlMap);
      if (onNotesChange) onNotesChange(val);
    };

    const insertAtCursor = (snippet) => {
      if (!ta) {
        const next = (store.getPaper(paper.id)?.notes || '') + '\n' + snippet;
        updateNotesVal(next);
        render();
        return;
      }
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      const next = ta.value.slice(0, start) + snippet + ta.value.slice(end);
      ta.value = next;
      ta.focus();
      ta.setSelectionRange(start + snippet.length, start + snippet.length);
      updateNotesVal(next);
    };

    ta?.addEventListener('input', (e) => updateNotesVal(e.target.value));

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
      if (mode === 'preview') { mode = 'split'; render(); }
      const cur = store.getPaper(paper.id)?.notes || '';
      const next = cur.trim() ? `${cur}\n\n${ACADEMIC_NOTE_TEMPLATE}` : ACADEMIC_NOTE_TEMPLATE;
      updateNotesVal(next);
      render();
    });

    container.querySelector('#btn-insert-hl')?.addEventListener('click', () => {
      if (ta && ta.selectionStart !== ta.selectionEnd) {
        const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        insertAtCursor(`==${sel}==`);
      } else {
        insertAtCursor('==核心重点内容==');
      }
    });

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
