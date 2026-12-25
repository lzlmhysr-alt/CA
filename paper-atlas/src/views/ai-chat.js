// 6.3 AI Personal Paper Library Q&A View (Grounded in notes, highlights, abstracts + clickable citations)
import { store } from '../store.js';
import { askLibraryAI } from '../ai.js';
import { renderMarkdown, escapeHtml } from '../utils.js';

const STARTER_PROMPTS = [
  '帮我总结我读过的论文之间有哪些技术演进脉络？',
  '我之前读过哪些优化 Transformer 显存或推理效率的论文？各自思路是什么？',
  '结合我写过的笔记和荧光笔高亮，帮我起草一段 Related Work 综述大纲。',
  '我库里哪些论文难度偏硬核？建议我接下来先重读或精读哪一篇？',
];

function formatAiAnswerWithCitations(md) {
  let html = renderMarkdown(md, store.imageUrlMap);
  // Turn [[paper_id|Paper Title]] into clickable citation chips
  html = html.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (_, pid, title) => {
    return `<span class="ai-citation-chip" data-cite-paper="${escapeHtml(pid.trim())}">📄 ${escapeHtml(title.trim())}</span>`;
  });
  return html;
}

export function renderAiChat(container) {
  const { state, ui } = store;
  const hasKey = Boolean((state.settings?.aiApiKey || '').trim());
  const providerLabel = state.settings?.aiProvider === 'openai'
    ? `OpenAI 兼容 (${state.settings?.aiModel || 'gpt-4o-mini'})`
    : `Google Gemini (${state.settings?.aiModel || 'gemini-4-hydrogen'})`;

  container.innerHTML = `
    <div class="ai-shell">
      <div class="row-between" style="margin-bottom:12px">
        <div>
          <h2 style="margin:0;font-size:18px;display:flex;align-items:center;gap:8px">
            <i data-lucide="sparkles" style="width:18px;height:18px;color:var(--accent)"></i>
            <span>AI 个人论文库问答</span>
          </h2>
          <div class="small muted">基于你库中全部 <b>${state.papers.length} 篇论文</b>、精读笔记与荧光笔高亮进行检索与综合回答</div>
        </div>
        <div class="row" style="gap:8px">
          <button class="btn btn-sm" id="ai-open-cfg-btn">
            <i data-lucide="key-round" style="width:13px;height:13px"></i>${hasKey ? providerLabel : '配置 API Key'}
          </button>
          ${ui.aiChatMessages.length ? `<button class="btn btn-sm btn-ghost" id="ai-clear-chat">清空对话</button>` : ''}
        </div>
      </div>

      ${!hasKey ? `
        <div class="seed-banner" style="margin-bottom:14px">
          <span>🔑 尚未配置大模型 API Key。推荐使用免费的 <b>Google Gemini API</b>，或 DeepSeek / OpenAI 兼容接口（Key 仅保存在你的浏览器本地）。</span>
          <button class="btn btn-sm btn-primary" id="ai-banner-cfg">立即配置</button>
        </div>
      ` : ''}

      <div class="ai-messages" id="ai-msg-list">
        ${ui.aiChatMessages.length === 0 ? `
          <div style="margin:auto 0;text-align:center;padding:28px 10px">
            <div style="font-size:36px;margin-bottom:10px">🧠</div>
            <div style="font-weight:650;font-size:15.5px;margin-bottom:6px">向你的私人学术记忆库提问</div>
            <div class="muted small" style="margin-bottom:18px">回答中引用的论文会生成可点击卡片，直接跳转回你的精读笔记与 PDF 高亮。</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:9px;text-align:left">
              ${STARTER_PROMPTS.map(q => `
                <button class="paper-card" data-starter-q="${escapeHtml(q)}" style="padding:11px 13px;font-size:12.5px;color:var(--text-secondary)">
                  “${escapeHtml(q)}”
                </button>
              `).join('')}
            </div>
          </div>
        ` : ui.aiChatMessages.map(m => `
          <div class="ai-msg ${m.role}">
            ${m.role === 'user' ? escapeHtml(m.content) : `
              <div class="md-preview" style="padding:0">${formatAiAnswerWithCitations(m.content)}</div>
            `}
          </div>
        `).join('')}
      </div>

      <div class="row" style="gap:8px;padding-top:10px;border-top:1px solid var(--border)">
        <input class="input" id="ai-chat-input" placeholder="问点什么，例如：对比我读过的 FlashAttention 和 Mamba..." />
        <button class="btn btn-primary" id="ai-send-btn">
          <i data-lucide="send" style="width:14px;height:14px"></i>发送
        </button>
      </div>
    </div>
  `;

  const msgList = container.querySelector('#ai-msg-list');
  if (msgList) msgList.scrollTop = msgList.scrollHeight;

  const sendQuestion = async (text) => {
    const q = (text || '').trim();
    if (!q) return;
    store.ui.aiChatMessages.push({ role: 'user', content: q });
    store.ui.aiChatMessages.push({ role: 'assistant', content: '🔍 正在检索你的论文库、笔记与荧光笔高亮并思考回答...' });
    store.notify();

    try {
      const history = store.ui.aiChatMessages.slice(0, -2);
      const { answer } = await askLibraryAI(store.state.settings, store.state, q, history);
      store.ui.aiChatMessages[store.ui.aiChatMessages.length - 1] = { role: 'assistant', content: answer };
    } catch (err) {
      store.ui.aiChatMessages[store.ui.aiChatMessages.length - 1] = {
        role: 'assistant',
        content: `⚠️ 调用失败：${err.message}`,
      };
    }
    store.notify();
  };

  container.querySelector('#ai-send-btn')?.addEventListener('click', () => {
    const inp = container.querySelector('#ai-chat-input');
    sendQuestion(inp.value);
  });
  container.querySelector('#ai-chat-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendQuestion(e.target.value);
    }
  });

  container.querySelectorAll('[data-starter-q]').forEach(btn => {
    btn.addEventListener('click', () => sendQuestion(btn.dataset.starterQ));
  });
  container.querySelectorAll('[data-cite-paper]').forEach(chip => {
    chip.addEventListener('click', () => store.openPaper(chip.dataset.citePaper));
  });
  container.querySelector('#ai-open-cfg-btn')?.addEventListener('click', () => store.openModal('settings', { tab: 'ai' }));
  container.querySelector('#ai-banner-cfg')?.addEventListener('click', () => store.openModal('settings', { tab: 'ai' }));
  container.querySelector('#ai-clear-chat')?.addEventListener('click', () => {
    store.ui.aiChatMessages = [];
    store.notify();
  });
}
