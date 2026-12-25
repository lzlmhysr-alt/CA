// 7.4-C Google Drive Two-Way Sync (OAuth2 via Google Identity Services + Drive REST API v3)
// Uses minimal `drive.file` scope: only accesses the `PaperAtlas/` folder created by this app.

import { getPdfRecord, savePdfBlob, listPdfIds, getImageRecord, saveImageBlob, listImageIds } from './db.js';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'PaperAtlas';
const LIBRARY_FILE = 'library.json';
const TOKEN_CACHE_KEY = 'pa_gd_token_v1';

class GoogleDriveSync {
  constructor() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.gisLoaded = false;
    this.tokenClient = null;
    this.folderId = null;
    this.pdfsFolderId = null;
    this.imagesFolderId = null;
    this.syncStatus = 'disconnected'; // disconnected | connected | syncing | synced | error
    this.lastError = '';
    this._restoreTokenFromCache();
  }

  _restoreTokenFromCache() {
    try {
      const raw = localStorage.getItem(TOKEN_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.accessToken && parsed?.expiresAt && Date.now() < parsed.expiresAt - 60000) {
        this.accessToken = parsed.accessToken;
        this.tokenExpiresAt = parsed.expiresAt;
        this.syncStatus = 'connected';
      } else {
        localStorage.removeItem(TOKEN_CACHE_KEY);
      }
    } catch {}
  }

  _saveTokenToCache() {
    try {
      if (this.accessToken && this.tokenExpiresAt) {
        localStorage.setItem(TOKEN_CACHE_KEY, JSON.stringify({
          accessToken: this.accessToken,
          expiresAt: this.tokenExpiresAt,
        }));
      } else {
        localStorage.removeItem(TOKEN_CACHE_KEY);
      }
    } catch {}
  }

  async loadGisScript() {
    if (window.google?.accounts?.oauth2) {
      this.gisLoaded = true;
      return;
    }
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    if (existing) {
      await new Promise((resolve, reject) => {
        if (window.google?.accounts?.oauth2) { resolve(); return; }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('无法加载 Google 登录脚本（请检查网络/代理）')), { once: true });
        setTimeout(() => {
          if (window.google?.accounts?.oauth2) resolve();
          else reject(new Error('加载 Google 登录脚本超时，请检查能否访问 accounts.google.com'));
        }, 8000);
      });
      this.gisLoaded = true;
      return;
    }
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => { this.gisLoaded = true; resolve(); };
      s.onerror = () => reject(new Error('无法加载 Google 登录脚本（请检查网络或代理设置）'));
      document.head.appendChild(s);
    });
  }

  isSignedIn() {
    if (this.accessToken && Date.now() >= this.tokenExpiresAt - 30000) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      this._saveTokenToCache();
      if (this.syncStatus === 'connected' || this.syncStatus === 'synced') {
        this.syncStatus = 'disconnected';
      }
    }
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 30000);
  }

  /**
   * Call synchronously inside click handler whenever GIS script is already loaded
   * so Safari & mobile browsers never block the OAuth popup.
   */
  connect(clientId, { forcePrompt = false } = {}) {
    if (!clientId || !clientId.trim()) {
      return Promise.reject(new Error('请先在设置中填写你的 Google OAuth Client ID'));
    }

    const startOAuth = () => new Promise((resolve, reject) => {
      let settled = false;
      const done = (ok, val) => {
        if (settled) return;
        settled = true;
        if (ok) resolve(val);
        else reject(val);
      };

      try {
        this.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId.trim(),
          scope: SCOPE,
          callback: (resp) => {
            if (resp.error) {
              this.syncStatus = 'error';
              this.lastError = resp.error_description || resp.error;
              done(false, new Error(`Google 授权失败：${this.lastError}`));
              return;
            }
            this.accessToken = resp.access_token;
            this.tokenExpiresAt = Date.now() + (Number(resp.expires_in || 3500) * 1000);
            this.syncStatus = 'connected';
            this.lastError = '';
            this._saveTokenToCache();
            done(true, true);
          },
          error_callback: (err) => {
            this.syncStatus = 'error';
            const t = err?.type || 'unknown';
            const msg = t === 'popup_failed_to_open'
              ? '浏览器拦截了 Google 登录弹窗，请允许本网站的弹出窗口后重试'
              : t === 'popup_closed'
                ? '你关闭了 Google 授权窗口，尚未完成登录'
                : `Google 登录中断 (${t})`;
            this.lastError = msg;
            done(false, new Error(msg));
          },
        });
        this.tokenClient.requestAccessToken({ prompt: forcePrompt ? 'consent' : '' });
      } catch (e) {
        this.syncStatus = 'error';
        this.lastError = e.message || '初始化 Google 登录失败';
        done(false, e);
      }
    });

    if (window.google?.accounts?.oauth2) {
      this.gisLoaded = true;
      return startOAuth();
    }
    return this.loadGisScript().then(startOAuth);
  }

  disconnect() {
    if (this.accessToken && window.google?.accounts?.oauth2) {
      try { window.google.accounts.oauth2.revoke(this.accessToken); } catch {}
    }
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.folderId = null;
    this.pdfsFolderId = null;
    this.imagesFolderId = null;
    this.syncStatus = 'disconnected';
    this.lastError = '';
    this._saveTokenToCache();
  }

  async authFetch(url, options = {}) {
    if (!this.isSignedIn()) throw new Error('Google Drive 登录已过期，请点击重新授权');
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${this.accessToken}`);
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      this.syncStatus = 'disconnected';
      this._saveTokenToCache();
      throw new Error('Google 授权令牌已过期，请重新点击「授权并同步」');
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Google Drive API 错误 (${res.status}): ${txt.slice(0, 180)}`);
    }
    return res;
  }

  async findOrCreateFolder(name, parentId = null) {
    const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
    const q = `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false${parentClause}`;
    const res = await this.authFetch(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)&spaces=drive`
    );
    const data = await res.json();
    if (data.files && data.files.length > 0) return data.files[0].id;

    const meta = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    };
    const createRes = await this.authFetch(`${DRIVE_API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meta),
    });
    const created = await createRes.json();
    return created.id;
  }

  async ensureFolders() {
    this.folderId = await this.findOrCreateFolder(FOLDER_NAME);
    this.pdfsFolderId = await this.findOrCreateFolder('pdfs', this.folderId);
    this.imagesFolderId = await this.findOrCreateFolder('images', this.folderId);
    return { folderId: this.folderId, pdfsFolderId: this.pdfsFolderId, imagesFolderId: this.imagesFolderId };
  }

  async listFilesInFolder(folderId) {
    const q = `'${folderId}' in parents and trashed=false`;
    const res = await this.authFetch(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)&pageSize=1000`
    );
    const data = await res.json();
    return data.files || [];
  }

  /**
   * Spec-compliant Google Drive v3 multipart/related upload (works for JSON, large PDFs, and images).
   */
  async uploadFile(folderId, name, blob, existingFileId = null) {
    const mimeType = blob.type || (name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    const metadata = existingFileId
      ? { name, mimeType }
      : { name, mimeType, parents: [folderId] };

    const boundary = `paperatlas_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const preamble = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
    const closing = `\r\n--${boundary}--`;
    const bodyBlob = new Blob([preamble, blob, closing], { type: `multipart/related; boundary=${boundary}` });

    const url = existingFileId
      ? `${UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,modifiedTime`
      : `${UPLOAD_API}/files?uploadType=multipart&fields=id,modifiedTime`;

    const res = await this.authFetch(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: bodyBlob,
    });
    return await res.json();
  }

  async downloadFileBlob(fileId) {
    const res = await this.authFetch(`${DRIVE_API}/files/${fileId}?alt=media`);
    return await res.blob();
  }

  /**
   * Smart merge two library states by entity ID, updatedAt timestamp, and deletedIds tombstones
   */
  mergeLibraries(local, remote) {
    if (!remote || !Array.isArray(remote.papers)) return local;
    if (!local || !Array.isArray(local.papers)) return remote;

    // Merge tombstones (latest deletion timestamp wins per ID)
    const deletedIds = { ...(local.deletedIds || {}) };
    for (const [id, ts] of Object.entries(remote.deletedIds || {})) {
      if (!deletedIds[id] || new Date(ts) > new Date(deletedIds[id])) {
        deletedIds[id] = ts;
      }
    }

    const isDeleted = (item) => {
      const delTs = deletedIds[item.id];
      if (!delTs) return false;
      const itemTs = new Date(item.updatedAt || item.createdAt || 0).getTime();
      return new Date(delTs).getTime() >= itemTs;
    };

    const mergePaperRecord = (localP, remoteP) => {
      const tLocal = new Date(localP.updatedAt || localP.addedAt || 0).getTime();
      const tRemote = new Date(remoteP.updatedAt || remoteP.addedAt || 0).getTime();
      const base = tRemote > tLocal ? { ...localP, ...remoteP } : { ...remoteP, ...localP };

      // Field-level safe merge for detailed reading notes (NEVER let empty notes overwrite real notes!)
      const localNotes = (localP.notes || '').trim();
      const remoteNotes = (remoteP.notes || '').trim();
      if (localNotes && !remoteNotes) {
        base.notes = localP.notes;
        base.notesUpdatedAt = localP.notesUpdatedAt || localP.updatedAt || new Date().toISOString();
      } else if (!localNotes && remoteNotes) {
        base.notes = remoteP.notes;
        base.notesUpdatedAt = remoteP.notesUpdatedAt || remoteP.updatedAt || new Date().toISOString();
      } else if (localNotes && remoteNotes) {
        const ntLocal = new Date(localP.notesUpdatedAt || localP.updatedAt || 0).getTime();
        const ntRemote = new Date(remoteP.notesUpdatedAt || remoteP.updatedAt || 0).getTime();
        if (ntRemote > ntLocal) {
          base.notes = remoteP.notes;
          base.notesUpdatedAt = remoteP.notesUpdatedAt || remoteP.updatedAt;
        } else if (ntLocal > ntRemote) {
          base.notes = localP.notes;
          base.notesUpdatedAt = localP.notesUpdatedAt || localP.updatedAt;
        } else {
          // Equal timestamps (legacy records): keep the richer note so nothing is lost
          base.notes = remoteP.notes.length >= localP.notes.length ? remoteP.notes : localP.notes;
        }
      }

      // Preserve non-empty TL;DR / abstract / links / PDF status & merge rereadLogs by ID
      if (!base.tldr) base.tldr = localP.tldr || remoteP.tldr || '';
      if (!base.abstract) base.abstract = localP.abstract || remoteP.abstract || '';
      if (!base.url) base.url = localP.url || remoteP.url || '';
      if (!base.codeUrl) base.codeUrl = localP.codeUrl || remoteP.codeUrl || '';
      base.hasPdf = Boolean(localP.hasPdf || remoteP.hasPdf);
      base.totalPages = Math.max(Number(localP.totalPages) || 0, Number(remoteP.totalPages) || 0);
      base.currentPage = Math.max(Number(localP.currentPage) || 0, Number(remoteP.currentPage) || 0);
      base.readCount = Math.max(Number(localP.readCount) || 0, Number(remoteP.readCount) || 0);

      const rrMap = new Map();
      for (const r of (localP.rereadLogs || [])) rrMap.set(r.id, r);
      for (const r of (remoteP.rereadLogs || [])) if (!rrMap.has(r.id)) rrMap.set(r.id, r);
      base.rereadLogs = Array.from(rrMap.values());

      return base;
    };

    const mergeById = (arrA = [], arrB = [], isPapers = false) => {
      const map = new Map();
      for (const item of arrA) {
        if (!isDeleted(item)) map.set(item.id, item);
      }
      for (const item of arrB) {
        if (isDeleted(item)) continue;
        const cur = map.get(item.id);
        if (!cur) {
          map.set(item.id, item);
        } else if (isPapers) {
          map.set(item.id, mergePaperRecord(cur, item));
        } else {
          const tCur = new Date(cur.updatedAt || cur.createdAt || 0).getTime();
          const tNew = new Date(item.updatedAt || item.createdAt || 0).getTime();
          if (tNew > tCur) map.set(item.id, item);
        }
      }
      return Array.from(map.values());
    };

    // If this device only has initial untouched sample papers while cloud has real user data, adopt cloud cleanly
    const localOnlySeed = Boolean(local.isSeeded) && !remote.isSeeded;
    const remoteOnlySeed = Boolean(remote.isSeeded) && !local.isSeeded;

    const pick = (key, isPapers = false) => {
      if (localOnlySeed) return (remote[key] || []).filter(i => !isDeleted(i));
      if (remoteOnlySeed) return (local[key] || []).filter(i => !isDeleted(i));
      return mergeById(local[key], remote[key], isPapers);
    };

    const basePapers = pick('papers', true);
    const baseHighlights = pick('highlights');
    const baseRelations = pick('relations');
    const baseLogs = pick('readingLogs');
    const baseCols = mergeById(local.collections, remote.collections);

    return {
      ...local,
      isSeeded: Boolean(local.isSeeded && remote.isSeeded),
      deletedIds,
      updatedAt: new Date().toISOString(),
      papers: basePapers,
      collections: baseCols,
      highlights: baseHighlights,
      relations: baseRelations,
      readingLogs: baseLogs,
      goals: (new Date(remote.updatedAt || 0) > new Date(local.updatedAt || 0) && remote.goals)
        ? remote.goals
        : local.goals,
      settings: {
        ...local.settings, // keep local API keys, Client ID & theme safely on this device
      },
    };
  }

  /**
   * Full bidirectional sync: library.json + PDFs + pasted images
   */
  async syncAll(localState, onProgress = () => {}) {
    this.syncStatus = 'syncing';
    this.lastError = '';
    try {
      onProgress('正在定位 Google Drive PaperAtlas 文件夹...');
      const { folderId, pdfsFolderId, imagesFolderId } = await this.ensureFolders();

      // 1. Download & merge library.json
      onProgress('正在拉取并合并云端论文库...');
      const rootFiles = await this.listFilesInFolder(folderId);
      const libFile = rootFiles.find(f => f.name === LIBRARY_FILE);
      let merged = localState;
      if (libFile) {
        try {
          const remoteBlob = await this.downloadFileBlob(libFile.id);
          const remoteJson = JSON.parse(await remoteBlob.text());
          merged = this.mergeLibraries(localState, remoteJson);
        } catch (e) {
          console.warn('Remote library parse skipped:', e);
        }
      }

      // 2. Sync PDFs bidirectionally
      onProgress('正在双向同步 PDF 文件...');
      const remotePdfs = await this.listFilesInFolder(pdfsFolderId);
      const remotePdfMap = new Map(remotePdfs.map(f => [f.name, f]));
      const localPdfIds = await listPdfIds();
      const validPaperIds = new Set((merged.papers || []).map(p => p.id));
      let uploadedPdfs = 0, downloadedPdfs = 0;

      for (const pid of localPdfIds) {
        if (!validPaperIds.has(pid)) continue;
        const fname = `${pid}.pdf`;
        if (!remotePdfMap.has(fname)) {
          const rec = await getPdfRecord(pid);
          if (rec?.blob) {
            onProgress(`正在上传 PDF (${uploadedPdfs + 1})...`);
            await this.uploadFile(pdfsFolderId, fname, rec.blob);
            uploadedPdfs++;
          }
        }
      }
      for (const rf of remotePdfs) {
        if (!rf.name.endsWith('.pdf')) continue;
        const pid = rf.name.slice(0, -4);
        if (!validPaperIds.has(pid)) continue;
        if (!localPdfIds.includes(pid)) {
          onProgress(`正在下载 PDF (${downloadedPdfs + 1})...`);
          const blob = await this.downloadFileBlob(rf.id);
          await savePdfBlob(pid, blob, rf.name);
          downloadedPdfs++;
        }
        // Ensure paper metadata reflects PDF availability locally
        const pObj = merged.papers.find(p => p.id === pid);
        if (pObj) { pObj.hasPdf = true; pObj.isSamplePdf = false; }
      }

      // 3. Sync pasted images bidirectionally
      onProgress('正在同步笔记截图...');
      const remoteImgs = await this.listFilesInFolder(imagesFolderId);
      const remoteImgMap = new Map(remoteImgs.map(f => [f.name, f]));
      const localImgIds = await listImageIds();
      for (const imgId of localImgIds) {
        if (!remoteImgMap.has(imgId)) {
          const rec = await getImageRecord(imgId);
          if (rec?.blob) await this.uploadFile(imagesFolderId, imgId, rec.blob);
        }
      }
      for (const ri of remoteImgs) {
        if (!localImgIds.includes(ri.name)) {
          const blob = await this.downloadFileBlob(ri.id);
          await saveImageBlob(ri.name, blob);
        }
      }

      // 4. Upload merged library.json (strip sensitive API keys)
      onProgress('正在保存最新论文库到云盘...');
      const cloudSafeState = {
        ...merged,
        settings: {
          theme: merged.settings?.theme || 'light',
          aiProvider: merged.settings?.aiProvider || 'gemini',
          aiModel: merged.settings?.aiModel || 'gemini-4-hydrogen',
          gdriveAutoSync: merged.settings?.gdriveAutoSync || false,
        },
      };

      const libBlob = new Blob([JSON.stringify(cloudSafeState, null, 2)], { type: 'application/json' });
      await this.uploadFile(folderId, LIBRARY_FILE, libBlob, libFile?.id || null);

      this.syncStatus = 'synced';
      return {
        mergedState: merged,
        summary: {
          paperCount: merged.papers.length,
          uploadedPdfs,
          downloadedPdfs,
          folderId,
        },
      };
    } catch (err) {
      this.syncStatus = 'error';
      this.lastError = err.message || '同步失败';
      throw err;
    }
  }
}

export const gdrive = new GoogleDriveSync();
