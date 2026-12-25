// PaperAtlas Main Entry: App Shell, Topbar with Focus Timer/Pomodoro (3.1), Router, Cmd+K Shortcut, Toasts
import { store } from './store.js';
import { renderSidebar } from './views/sidebar.js';
import { renderLibrary } from './views/library.js';
import { renderWorkspace, cleanupWorkspace, refreshWorkspaceAfterSync } from './views/workspace.js';
import { renderDashboard } from './views/dashboard.js';
import { renderGraph, cleanupGraph } from './views/graph.js';
import { renderAiChat } from './views/ai-chat.js';
import { renderModal } from './views/modals.js';
import { escapeHtml } from './utils.js';

const appRoot = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');

let lastRoute = null;
let lastWorkspaceKey = null;

function formatTimerClock(t) {
  const secs = t.mode === 'pomodoro'
    ? Math.max(0, t.targetSeconds - t.elapsedSeconds)
    : t.elapsedSeconds;
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function renderToasts() {
  toastRoot.innerHTML = store.toasts.map(t => `
    <div class="toast ${t.type}">
      <span>${t.type === 'success' ? '✅' : t.type === 'error' ? '⚠️' : '💡'}</span>
      <span>${escapeHtml(t.message)}</span>
    </div>
  `).join('');
}

function renderTopbarTimer(slot) {
  if (!slot) return;
  const t = store.timer;
  slot.innerHTML = `
    <div class="timer-pill ${t.running ? 'running' : ''}" title="专注阅读计时器（完成后自动记录到热力图）">
      <i data-lucide="timer" style="width:14px;height:14px"></i>
      <span class="mono">${formatTimerClock(t)}</span>
      <button class="btn btn-icon btn-ghost" id="timer-toggle-btn" style="width:22px;height:22px;padding:0" title="${t.running ? '暂停' : '开始 25 分钟番茄钟'}">
        <i data-lucide="${t.running ? 'pause' : 'play'}" style="width:13px;height:13px"></i>
      </button>
      ${t.elapsedSeconds > 0 ? `
        <button class="btn btn-icon btn-ghost" id="timer-done-btn" style="width:22px;height:22px;padding:0" title="结束并记入今日阅读时长">
          <i data-lucide="check" style="width:13px;height:13px;color:var(--success)"></i>
        </button>
      ` : ''}
    </div>
  `;
  window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });

  slot.querySelector('#timer-toggle-btn')?.addEventListener('click', () => {
    if (t.running) store.pauseTimer();
    else store.startTimer(store.ui.activePaperId);
  });
  slot.querySelector('#timer-done-btn')?.addEventListener('click', () => store.finishTimer(false));
}

function renderApp(scope = 'all') {
  if (!store.state) return;

  if (scope === 'toast') {
    renderToasts();
    return;
  }

  if (scope === 'timer') {
    renderTopbarTimer(document.getElementById('topbar-timer-slot'));
    return;
  }

  if (scope === 'sync') {
    const sb = document.getElementById('sidebar-el');
    if (sb) {
      renderSidebar(sb);
      window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
    }
    return;
  }

  const { ui } = store;

  // Keep shell mounted once so workspace PDF viewer doesn't needlessly reload on minor updates
  if (!document.getElementById('main-page-host')) {
    appRoot.innerHTML = `
      <div class="app-shell">
        <aside class="sidebar" id="sidebar-el"></aside>
        <div class="main-area">
          <header class="topbar">
            <div class="topbar-left">
              <button class="btn btn-icon btn-ghost" id="toggle-sidebar-btn" title="隐藏 / 显示侧边栏 (⌘\\)">
                <i data-lucide="panel-left" style="width:17px;height:17px"></i>
              </button>
              <span class="topbar-title" id="topbar-title">全部论文</span>
            </div>
            <div class="topbar-right">
              <div id="topbar-timer-slot"></div>
              <button class="btn btn-primary btn-sm" id="topbar-add-btn">
                <i data-lucide="plus" style="width:15px;height:15px"></i>添加论文
              </button>
            </div>
          </header>
          <main id="main-page-host" class="page-scroll"></main>
        </div>
      </div>
    `;
    document.getElementById('topbar-add-btn')?.addEventListener('click', () => store.openModal('addPaper'));
    document.getElementById('toggle-sidebar-btn')?.addEventListener('click', () => {
      if (window.innerWidth <= 768) {
        store.ui.mobileSidebarOpen = !store.ui.mobileSidebarOpen;
      } else {
        store.ui.sidebarCollapsed = !store.ui.sidebarCollapsed;
        localStorage.setItem('pa_sidebar_collapsed', store.ui.sidebarCollapsed ? '1' : '0');
      }
      store.notify();
    });
  }

  const sidebarEl = document.getElementById('sidebar-el');
  sidebarEl.classList.toggle('open', Boolean(ui.mobileSidebarOpen));
  sidebarEl.classList.toggle('collapsed', Boolean(ui.sidebarCollapsed));
  renderSidebar(sidebarEl);
  renderTopbarTimer(document.getElementById('topbar-timer-slot'));

  const titleMap = {
    library: '论文库',
    workspace: '精读工作台',
    dashboard: '数据统计与热力图',
    graph: '论文知识图谱',
    ai: 'AI 论文库问答',
  };
  document.getElementById('topbar-title').textContent = titleMap[ui.route] || 'PaperAtlas';

  const host = document.getElementById('main-page-host');
  const isFullPane = ui.route === 'workspace' || ui.route === 'graph' || ui.route === 'ai';
  host.className = isFullPane ? 'page-scroll no-pad' : 'page-scroll';

  // Cleanup leaving views
  if (lastRoute === 'workspace' && ui.route !== 'workspace') {
    cleanupWorkspace();
    lastWorkspaceKey = null;
  }
  if (lastRoute === 'graph' && ui.route !== 'graph') {
    cleanupGraph();
  }

  if (ui.route === 'library') {
    renderLibrary(host);
  } else if (ui.route === 'workspace') {
    const wsKey = `${ui.activePaperId}:${ui.workspaceTab}`;
    // Only fully remount workspace (and PDF.js canvas) when active paper or layout mode changes
    if (lastRoute !== 'workspace' || lastWorkspaceKey !== wsKey) {
      renderWorkspace(host);
      lastWorkspaceKey = wsKey;
    } else if (scope === 'afterSync') {
      // Refresh synced notes, highlights & metadata without reloading the PDF canvas!
      refreshWorkspaceAfterSync();
    }
  } else if (ui.route === 'dashboard') {
    renderDashboard(host);
  } else if (ui.route === 'graph') {
    renderGraph(host);
  } else if (ui.route === 'ai') {
    renderAiChat(host);
  }

  lastRoute = ui.route;
  renderModal(modalRoot);
  renderToasts();
  window.lucide?.createIcons({ attrs: { 'stroke-width': 1.8 } });
}

// Global keyboard shortcuts: Cmd/Ctrl+K Command Palette, Cmd/Ctrl+\ Toggle Sidebar, ESC closes modal
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (store.ui.activeModal === 'cmdk') store.closeModal();
    else store.openModal('cmdk');
  } else if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
    e.preventDefault();
    store.ui.sidebarCollapsed = !store.ui.sidebarCollapsed;
    localStorage.setItem('pa_sidebar_collapsed', store.ui.sidebarCollapsed ? '1' : '0');
    store.notify();
  } else if (e.key === 'Escape' && store.ui.activeModal) {
    store.closeModal();
  }
});

store.subscribe(renderApp);
store.init();
