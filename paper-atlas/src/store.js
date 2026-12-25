// Central reactive state store for PaperAtlas
import { loadLibraryState, saveLibraryState, deletePdfBlob, getAllImageObjectUrls } from './db.js';
import { createSeedState } from './seed.js';
import { gdrive } from './gdrive.js';
import { uid, todayStr } from './utils.js';

const DEFAULT_GDRIVE_CLIENT_ID = '831489633008-8laivj28hlcp4119g2erk1vscsm9mfn0.apps.googleusercontent.com';

class Store {
  constructor() {
    this.state = null;
    this.listeners = new Set();
    this.imageUrlMap = {};

    // Ephemeral UI state
    this.ui = {
      route: 'library',        // library | workspace | dashboard | graph | ai
      activePaperId: null,
      viewMode: 'list',        // list | card | kanban
      workspaceTab: 'split',   // split | pdf | notes | overview
      searchQuery: '',
      filters: {
        status: 'all',
        collectionId: 'all',
        tag: 'all',
        venue: 'all',
        minRating: 0,
        yearFrom: '',
        yearTo: '',
        hasPdfOnly: false,
        sortBy: 'updatedAt',   // updatedAt | completedAt | rating | year | title
      },
      selectedDate: null,      // clicked heatmap day filter
      sidebarCollapsed: localStorage.getItem('pa_sidebar_collapsed') === '1',
      splitRatio: Math.min(75, Math.max(25, Number(localStorage.getItem('pa_split_ratio')) || 52)),
      mobileSidebarOpen: false,
      activeModal: null,       // null | 'addPaper' | 'settings' | 'cmdk' | 'shareCard' | 'collection'
      modalPayload: null,
      aiChatMessages: [],
      syncMessage: '',
    };

    // Focus Timer / Pomodoro state (3.1)
    this.timer = {
      running: false,
      mode: 'pomodoro',        // pomodoro | stopwatch
      targetSeconds: 25 * 60,
      elapsedSeconds: 0,
      paperId: null,
      intervalId: null,
    };

    this.saveDebounce = null;
    this.syncDebounce = null;
    this.toasts = [];
  }

  async init() {
    let saved = await loadLibraryState();
    if (!saved || !Array.isArray(saved.papers)) {
      saved = createSeedState();
      await saveLibraryState(saved);
    }
    if (!saved.settings) saved.settings = {};
    if (!saved.settings.gdriveClientId) saved.settings.gdriveClientId = DEFAULT_GDRIVE_CLIENT_ID;
    if (!saved.deletedIds) saved.deletedIds = {};
    this.state = saved;
    this.imageUrlMap = await getAllImageObjectUrls();
    this.applyTheme(this.state.settings?.theme || 'light');
    this.notify();
    if (gdrive.isSignedIn() && this.state.settings?.gdriveAutoSync) {
      this.syncGoogleDrive(true).catch(() => {});
    }
    window.addEventListener('beforeunload', () => {
      if (this.state) saveLibraryState(this.state).catch(() => {});
    });
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(scope = 'all') {
    for (const fn of this.listeners) fn(scope);
  }

  persist(triggerCloud = true) {
    this.state.updatedAt = new Date().toISOString();
    clearTimeout(this.saveDebounce);
    this.saveDebounce = setTimeout(() => {
      saveLibraryState(this.state).catch(console.error);
    }, 180);

    if (triggerCloud && this.state.settings?.gdriveAutoSync && gdrive.isSignedIn()) {
      clearTimeout(this.syncDebounce);
      this.syncDebounce = setTimeout(() => {
        this.syncGoogleDrive(true);
      }, 2500);
    }
    this.notify();
  }

  toast(message, type = 'info') {
    const id = uid('t');
    this.toasts.push({ id, message, type });
    this.notify('toast');
    setTimeout(() => {
      this.toasts = this.toasts.filter(t => t.id !== id);
      this.notify('toast');
    }, 3400);
  }

  applyTheme(theme) {
    const valid = ['light', 'dark', 'paper'].includes(theme) ? theme : 'light';
    document.documentElement.setAttribute('data-theme', valid);
    if (this.state?.settings) {
      this.state.settings.theme = valid;
    }
  }

  setTheme(theme) {
    this.applyTheme(theme);
    this.persist(false);
  }

  // Navigation
  navigate(route, paperId = null) {
    this.ui.route = route;
    if (paperId !== null) this.ui.activePaperId = paperId;
    this.ui.mobileSidebarOpen = false;
    this.notify();
  }

  openPaper(paperId, tab = null) {
    this.ui.activePaperId = paperId;
    this.ui.route = 'workspace';
    if (tab) this.ui.workspaceTab = tab;
    this.ui.mobileSidebarOpen = false;
    this.notify();
  }

  openModal(name, payload = null) {
    this.ui.activeModal = name;
    this.ui.modalPayload = payload;
    this.notify();
  }

  closeModal() {
    this.ui.activeModal = null;
    this.ui.modalPayload = null;
    this.notify();
  }

  // Papers CRUD
  getPaper(id) {
    return (this.state?.papers || []).find(p => p.id === id);
  }

  addPaper(data) {
    const now = new Date().toISOString();
    const status = data.status || 'to_read';
    const isFinished = ['completed', 'skimmed', 'reread'].includes(status);
    const paper = {
      id: data.id || uid('paper'),
      title: (data.title || '未命名论文').trim(),
      authors: Array.isArray(data.authors)
        ? data.authors
        : String(data.authors || '').split(/[,;，；]/).map(s => s.trim()).filter(Boolean),
      year: data.year ? Number(data.year) : new Date().getFullYear(),
      venue: (data.venue || '').trim(),
      arxivId: (data.arxivId || '').trim(),
      doi: (data.doi || '').trim(),
      url: (data.url || '').trim(),
      codeUrl: (data.codeUrl || '').trim(),
      status,
      rating: Number(data.rating || 0),
      difficulty: data.difficulty || 'medium',
      collectionId: data.collectionId || '',
      tags: Array.isArray(data.tags) ? data.tags : [],
      tldr: (data.tldr || '').trim(),
      abstract: (data.abstract || '').trim(),
      totalPages: Number(data.totalPages || 0),
      currentPage: Number(data.currentPage || 0),
      hasPdf: Boolean(data.hasPdf),
      readCount: isFinished ? 1 : 0,
      addedAt: todayStr(),
      startedAt: status === 'reading' || isFinished ? todayStr() : '',
      completedAt: isFinished ? todayStr() : '',
      updatedAt: now,
      rereadLogs: [],
      notes: data.notes || '',
    };
    this.state.isSeeded = false;
    this.state.papers.unshift(paper);
    if (isFinished) {
      this.logReadingActivity(paper.id, 20, paper.totalPages || 0, `完成阅读：${paper.title}`);
    }
    this.persist();
    this.toast(`已添加论文《${paper.title.slice(0, 28)}》`, 'success');
    return paper;
  }

  updatePaper(id, patch, silent = false, opts = {}) {
    const p = this.getPaper(id);
    if (!p) return null;
    const prevStatus = p.status;
    const now = new Date().toISOString();
    const extra = {};
    if (!opts.skipBumpUpdatedAt) extra.updatedAt = now;
    if (patch.notes !== undefined && patch.notes !== p.notes) {
      extra.notesUpdatedAt = now;
    }
    Object.assign(p, patch, extra);

    if (patch.status && patch.status !== prevStatus) {
      if (patch.status === 'reading' && !p.startedAt) p.startedAt = todayStr();
      if (['completed', 'skimmed'].includes(patch.status)) {
        if (!p.completedAt) p.completedAt = todayStr();
        if (p.readCount === 0) p.readCount = 1;
        if (patch.status === 'completed' && p.totalPages > 0) p.currentPage = p.totalPages;
        this.logReadingActivity(p.id, 15, 0, `状态更新为「${patch.status === 'completed' ? '已精读' : '已泛读'}」`);
      }
    }
    this.state.isSeeded = false;
    this.persist();
    if (!silent) this.notify();
    return p;
  }

  _markDeleted(id) {
    if (!this.state.deletedIds) this.state.deletedIds = {};
    this.state.deletedIds[id] = new Date().toISOString();
  }

  async deletePaper(id) {
    const p = this.getPaper(id);
    this._markDeleted(id);
    this.state.highlights.filter(h => h.paperId === id).forEach(h => this._markDeleted(h.id));
    this.state.relations.filter(r => r.fromId === id || r.toId === id).forEach(r => this._markDeleted(r.id));
    this.state.papers = this.state.papers.filter(x => x.id !== id);
    this.state.highlights = this.state.highlights.filter(h => h.paperId !== id);
    this.state.relations = this.state.relations.filter(r => r.fromId !== id && r.toId !== id);
    await deletePdfBlob(id).catch(() => {});
    if (this.ui.activePaperId === id) {
      this.ui.activePaperId = null;
      this.ui.route = 'library';
    }
    this.persist();
    if (p) this.toast(`已删除《${p.title.slice(0, 24)}》`, 'info');
  }

  // Reread log (3.1)
  addRereadLog(paperId, { mode = 'reread', minutes = 30, note = '' }) {
    const p = this.getPaper(paperId);
    if (!p) return;
    if (!Array.isArray(p.rereadLogs)) p.rereadLogs = [];
    const entry = { id: uid('rr'), date: todayStr(), mode, minutes: Number(minutes) || 0, note: note.trim() };
    p.rereadLogs.unshift(entry);
    p.readCount = (p.readCount || 0) + 1;
    p.updatedAt = new Date().toISOString();
    this.logReadingActivity(paperId, Number(minutes) || 15, 0, note || `第 ${p.readCount} 刷记录`);
    this.persist();
    this.toast(`已记录第 ${p.readCount} 刷阅读`, 'success');
  }

  // Daily reading logs (feeds Heatmap + Streaks + Dashboard)
  logReadingActivity(paperId, minutes = 0, pages = 0, note = '') {
    const entry = {
      id: uid('log'),
      date: todayStr(),
      paperId,
      minutes: Math.max(0, Math.round(minutes)),
      pages: Math.max(0, Math.round(pages)),
      note,
      createdAt: new Date().toISOString(),
    };
    this.state.readingLogs.unshift(entry);
    this.persist();
  }

  // Highlights CRUD (PDF Highlighter)
  addHighlight(hl) {
    const record = {
      id: uid('hl'),
      paperId: hl.paperId,
      pageNumber: hl.pageNumber,
      color: hl.color || 'yellow',
      text: hl.text || '',
      note: hl.note || '',
      rects: hl.rects || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.state.highlights.push(record);
    this.persist();
    return record;
  }

  updateHighlight(id, patch) {
    const h = this.state.highlights.find(x => x.id === id);
    if (!h) return;
    Object.assign(h, patch, { updatedAt: new Date().toISOString() });
    this.persist();
  }

  deleteHighlight(id) {
    this._markDeleted(id);
    this.state.highlights = this.state.highlights.filter(x => x.id !== id);
    this.persist();
  }

  // Relations CRUD (3.5)
  addRelation(fromId, toId, type = 'related', note = '') {
    if (!fromId || !toId || fromId === toId) return;
    const exists = this.state.relations.find(r => r.fromId === fromId && r.toId === toId && r.type === type);
    if (exists) {
      this.toast('该论文关联已存在', 'info');
      return;
    }
    this.state.relations.push({
      id: uid('rel'),
      fromId,
      toId,
      type,
      note: note.trim(),
      createdAt: new Date().toISOString(),
    });
    this.persist();
    this.toast('已建立论文脉络关联', 'success');
  }

  deleteRelation(id) {
    this._markDeleted(id);
    this.state.relations = this.state.relations.filter(r => r.id !== id);
    this.persist();
  }

  // Collections CRUD (1.4)
  addCollection(name, color = '#2563eb') {
    const col = { id: uid('col'), name: name.trim(), color, icon: 'folder', updatedAt: new Date().toISOString() };
    this.state.collections.push(col);
    this.persist();
    this.toast(`已创建合集「${col.name}」`, 'success');
    return col;
  }

  deleteCollection(id) {
    this._markDeleted(id);
    this.state.collections = this.state.collections.filter(c => c.id !== id);
    for (const p of this.state.papers) {
      if (p.collectionId === id) p.collectionId = '';
    }
    if (this.ui.filters.collectionId === id) this.ui.filters.collectionId = 'all';
    this.persist();
  }

  // Goals & Settings
  updateGoals(goals) {
    this.state.goals = { ...this.state.goals, ...goals };
    this.persist();
    this.toast('阅读目标已更新', 'success');
  }

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    if (patch.theme) this.applyTheme(patch.theme);
    this.persist(false);
  }

  clearSampleData() {
    this.state.papers.forEach(p => this._markDeleted(p.id));
    this.state.highlights.forEach(h => this._markDeleted(h.id));
    this.state.relations.forEach(r => this._markDeleted(r.id));
    this.state.readingLogs.forEach(l => this._markDeleted(l.id));
    this.state.papers = [];
    this.state.highlights = [];
    this.state.relations = [];
    this.state.readingLogs = [];
    this.state.isSeeded = false;
    this.ui.activePaperId = null;
    this.ui.route = 'library';
    this.persist();
    this.toast('示例数据已清空，现在可以开始记录你的专属论文库了！', 'success');
  }

  replaceLibrary(newLib) {
    const currentSettings = this.state.settings;
    this.state = {
      ...newLib,
      settings: { ...newLib.settings, ...currentSettings },
    };
    this.persist(false);
    this.toast('备份数据已成功恢复', 'success');
  }

  // Focus Timer / Pomodoro (3.1)
  startTimer(paperId = null, mode = null, targetMins = null) {
    if (paperId) this.timer.paperId = paperId;
    if (mode) this.timer.mode = mode;
    if (targetMins) this.timer.targetSeconds = targetMins * 60;
    if (this.timer.running) return;
    this.timer.running = true;
    this.timer.intervalId = setInterval(() => {
      this.timer.elapsedSeconds += 1;
      if (this.timer.mode === 'pomodoro' && this.timer.elapsedSeconds >= this.timer.targetSeconds) {
        this.finishTimer(true);
        return;
      }
      this.notify('timer');
    }, 1000);
    this.notify('timer');
  }

  pauseTimer() {
    if (this.timer.intervalId) clearInterval(this.timer.intervalId);
    this.timer.intervalId = null;
    this.timer.running = false;
    this.notify('timer');
  }

  finishTimer(completedPomodoro = false) {
    this.pauseTimer();
    const mins = Math.max(1, Math.round(this.timer.elapsedSeconds / 60));
    if (this.timer.elapsedSeconds >= 30) {
      const p = this.getPaper(this.timer.paperId);
      this.logReadingActivity(
        this.timer.paperId || '',
        mins,
        0,
        completedPomodoro
          ? `完成一次专注番茄钟 (${mins} 分钟)${p ? ` · ${p.title}` : ''}`
          : `专注阅读 ${mins} 分钟${p ? ` · ${p.title}` : ''}`
      );
      this.toast(`专注结束！已记入 ${mins} 分钟阅读时长到热力图`, 'success');
    }
    this.timer.elapsedSeconds = 0;
    this.notify();
  }

  // Google Drive Sync (7.4-C)
  connectAndSyncDrive() {
    const clientId = (this.state.settings?.gdriveClientId || DEFAULT_GDRIVE_CLIENT_ID).trim();
    if (gdrive.isSignedIn()) {
      return this.syncGoogleDrive(false);
    }
    // Call gdrive.connect synchronously in click stack so mobile/Safari never block OAuth popup!
    return gdrive.connect(clientId).then(() => this.syncGoogleDrive(false));
  }

  async syncGoogleDrive(silent = false) {
    try {
      this.ui.syncMessage = '正在同步 Google Drive...';
      this.notify('sync');
      const { mergedState, summary } = await gdrive.syncAll(this.state, (msg) => {
        this.ui.syncMessage = msg;
        this.notify('sync');
      });
      this.state = mergedState;
      this.state.settings.gdriveLastSyncAt = new Date().toISOString();
      this.state.settings.gdriveFolderId = summary.folderId;
      await saveLibraryState(this.state);
      this.imageUrlMap = await getAllImageObjectUrls();
      this.ui.syncMessage = '';
      if (!silent) {
        const pdfNote = (summary.uploadedPdfs || summary.downloadedPdfs)
          ? ` · PDF ↑${summary.uploadedPdfs}/↓${summary.downloadedPdfs}`
          : '';
        const notesCount = (this.state.papers || []).filter(p => (p.notes || '').trim().length > 0).length;
        this.toast(`同步成功！共 ${summary.paperCount} 篇论文（含 ${notesCount} 篇精读笔记${pdfNote}）`, 'success');
      }
      this.notify('afterSync');
      return summary;
    } catch (e) {
      this.ui.syncMessage = '';
      if (!silent) this.toast(e.message || 'Google Drive 同步失败', 'error');
      this.notify('sync');
      throw e;
    }
  }

  // Filtered papers helper (5.1)
  getFilteredPapers() {
    const q = (this.ui.searchQuery || '').trim().toLowerCase();
    const f = this.ui.filters;
    const hls = this.state?.highlights || [];

    let list = (this.state?.papers || []).filter(p => {
      if (f.status !== 'all' && p.status !== f.status) return false;
      if (f.collectionId !== 'all' && p.collectionId !== f.collectionId) return false;
      if (f.tag !== 'all' && !(p.tags || []).includes(f.tag)) return false;
      if (f.venue !== 'all' && !(p.venue || '').toLowerCase().includes(f.venue.toLowerCase())) return false;
      if (f.minRating > 0 && (p.rating || 0) < f.minRating) return false;
      if (f.yearFrom && (!p.year || Number(p.year) < Number(f.yearFrom))) return false;
      if (f.yearTo && (!p.year || Number(p.year) > Number(f.yearTo))) return false;
      if (f.hasPdfOnly && !p.hasPdf) return false;

      if (q) {
        const pHls = hls.filter(h => h.paperId === p.id).map(h => `${h.text} ${h.note}`).join(' ');
        const haystack = [
          p.title, (p.authors || []).join(' '), p.venue, p.arxivId, p.doi,
          p.tldr, p.abstract, p.notes, (p.tags || []).join(' '), pHls,
        ].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (f.sortBy) {
        case 'completedAt': return (b.completedAt || '').localeCompare(a.completedAt || '');
        case 'rating':      return (b.rating || 0) - (a.rating || 0);
        case 'year':        return (b.year || 0) - (a.year || 0);
        case 'title':       return (a.title || '').localeCompare(b.title || '');
        default:            return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      }
    });
    return list;
  }

  getAllTags() {
    const set = new Set();
    for (const p of (this.state?.papers || [])) {
      for (const t of (p.tags || [])) set.add(t);
    }
    return Array.from(set).sort();
  }

  getAllVenues() {
    const set = new Set();
    for (const p of (this.state?.papers || [])) {
      if (p.venue) set.add(p.venue.replace(/\s+\d{4}$/, '').trim());
    }
    return Array.from(set).sort();
  }
}

export const store = new Store();
