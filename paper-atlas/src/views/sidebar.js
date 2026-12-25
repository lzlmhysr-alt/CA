// Left Sidebar: Navigation, Collections, Mini Annual Goal, Google Drive Sync Pill, Theme Switcher
import { store } from '../store.js';
import { gdrive } from '../gdrive.js';
import { computeAnalytics, escapeHtml, formatRelativeTime } from '../utils.js';

export function renderSidebar(container) {
  const { state, ui } = store;
  const stats = computeAnalytics(state);
  const yearGoal = state.goals?.yearly || 36;
  const yearPct = Math.min(100, Math.round((stats.yearCount / Math.max(1, yearGoal)) * 100));
  const theme = state.settings?.theme || 'light';

  const syncDotClass = gdrive.syncStatus === 'syncing'
    ? 'syncing'
    : gdrive.syncStatus === 'synced' || gdrive.isSignedIn()
      ? 'synced'
      : gdrive.syncStatus === 'error'
        ? 'error'
        : '';

  const syncLabel = ui.syncMessage
    ? ui.syncMessage
    : gdrive.isSignedIn()
      ? `Drive 已连接 · ${formatRelativeTime(state.settings?.gdriveLastSyncAt)}`
      : state.settings?.gdriveClientId
        ? '一键同步 Google Drive'
        : '连接 Google Drive 同步';

  container.innerHTML = `
    <div class="brand-row">
      <div class="brand-logo" data-nav="library">
        <div class="brand-icon"><i data-lucide="book-marked" style="width:16px;height:16px"></i></div>
        <span>PaperAtlas</span>
      </div>
      <button class="btn btn-icon btn-ghost mobile-only" id="close-sidebar-btn" title="关闭侧边栏">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>
    </div>

    <button class="cmdk-trigger" id="open-cmdk-btn">
      <span class="row" style="gap:6px">
        <i data-lucide="search" style="width:14px;height:14px"></i>
        <span>全局搜索 / 指令...</span>
      </span>
      <span class="kbd">⌘K</span>
    </button>

    <div class="nav-section">
      <button class="nav-item ${ui.route === 'library' && ui.filters.collectionId === 'all' ? 'active' : ''}" data-nav="library" data-reset-col="1">
        <i data-lucide="library" style="width:16px;height:16px"></i>
        <span>全部论文</span>
        <span class="nav-count">${state.papers.length}</span>
      </button>
      <button class="nav-item ${ui.route === 'dashboard' ? 'active' : ''}" data-nav="dashboard">
        <i data-lucide="bar-chart-3" style="width:16px;height:16px"></i>
        <span>数据统计与热力图</span>
        <span class="nav-count">${stats.readCount}篇</span>
      </button>
      <button class="nav-item ${ui.route === 'graph' ? 'active' : ''}" data-nav="graph">
        <i data-lucide="git-fork" style="width:16px;height:16px"></i>
        <span>论文知识图谱</span>
        <span class="nav-count">${state.relations.length}</span>
      </button>
      <button class="nav-item ${ui.route === 'ai' ? 'active' : ''}" data-nav="ai">
        <i data-lucide="sparkles" style="width:16px;height:16px"></i>
        <span>AI 论文库问答</span>
      </button>
    </div>

    <div class="nav-section" style="margin-top:10px">
      <div class="nav-section-title">
        <span>研究合集</span>
        <button class="btn btn-icon btn-ghost" id="add-col-btn" title="新建合集" style="width:22px;height:22px;padding:0">
          <i data-lucide="plus" style="width:14px;height:14px"></i>
        </button>
      </div>
      ${state.collections.map(c => {
        const count = state.papers.filter(p => p.collectionId === c.id).length;
        const active = ui.route === 'library' && ui.filters.collectionId === c.id;
        return `
          <button class="nav-item ${active ? 'active' : ''}" data-col-id="${c.id}">
            <span class="col-dot" style="background:${escapeHtml(c.color)}"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name)}</span>
            <span class="nav-count">${count}</span>
          </button>
        `;
      }).join('')}
    </div>

    <div class="sidebar-footer">
      <div class="mini-goal-card" data-nav="dashboard" title="点击查看详细统计与目标">
        <div class="row-between" style="margin-bottom:6px">
          <span class="small" style="font-weight:600">🎯 年度阅读目标</span>
          <span class="small mono" style="color:var(--accent-text);font-weight:650">${stats.yearCount}/${yearGoal}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${yearPct}%"></div>
        </div>
        <div class="row-between" style="margin-top:5px;font-size:11px;color:var(--text-muted)">
          <span>🔥 连续打卡 ${stats.currentStreak} 天</span>
          <span>${yearPct}%</span>
        </div>
      </div>

      <button class="sync-pill" id="sidebar-sync-btn" title="管理 Google Drive 同步">
        <span class="sync-dot ${syncDotClass}"></span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;text-align:left">${escapeHtml(syncLabel)}</span>
        <i data-lucide="cloud" style="width:14px;height:14px;flex-shrink:0"></i>
      </button>

      <div class="row-between" style="gap:6px">
        <div class="theme-switcher" style="flex:1">
          <button class="theme-btn ${theme === 'light' ? 'active' : ''}" data-theme-set="light" title="极简浅色">
            <i data-lucide="sun" style="width:12px;height:12px"></i>浅色
          </button>
          <button class="theme-btn ${theme === 'dark' ? 'active' : ''}" data-theme-set="dark" title="静谧暗黑">
            <i data-lucide="moon" style="width:12px;height:12px"></i>暗黑
          </button>
          <button class="theme-btn ${theme === 'paper' ? 'active' : ''}" data-theme-set="paper" title="护眼纸张">
            <i data-lucide="book-open" style="width:12px;height:12px"></i>纸张
          </button>
        </div>
        <button class="btn btn-icon" id="open-settings-btn" title="设置、AI 与数据备份">
          <i data-lucide="settings" style="width:15px;height:15px"></i>
        </button>
      </div>
    </div>
  `;

  // Event bindings
  container.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => {
      if (el.dataset.resetCol) store.ui.filters.collectionId = 'all';
      store.navigate(el.dataset.nav);
    });
  });

  container.querySelectorAll('[data-col-id]').forEach(el => {
    el.addEventListener('click', () => {
      store.ui.filters.collectionId = el.dataset.colId;
      store.navigate('library');
    });
  });

  container.querySelector('#open-cmdk-btn')?.addEventListener('click', () => store.openModal('cmdk'));
  container.querySelector('#add-col-btn')?.addEventListener('click', () => store.openModal('collection'));
  container.querySelector('#open-settings-btn')?.addEventListener('click', () => store.openModal('settings', { tab: 'gdrive' }));
  container.querySelector('#sidebar-sync-btn')?.addEventListener('click', () => {
    if (gdrive.isSignedIn()) {
      store.syncGoogleDrive(false);
    } else if (store.state.settings?.gdriveClientId) {
      // One-click direct OAuth + sync right from sidebar (synchronous user gesture for Safari/mobile!)
      store.connectAndSyncDrive().catch(() => {
        store.openModal('settings', { tab: 'gdrive' });
      });
    } else {
      store.openModal('settings', { tab: 'gdrive' });
    }
  });
  container.querySelector('#close-sidebar-btn')?.addEventListener('click', () => {
    store.ui.mobileSidebarOpen = false;
    store.notify();
  });
  container.querySelectorAll('[data-theme-set]').forEach(btn => {
    btn.addEventListener('click', () => store.setTheme(btn.dataset.themeSet));
  });
}
