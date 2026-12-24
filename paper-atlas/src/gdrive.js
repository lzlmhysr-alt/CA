// 7.4-C Google Drive Two-Way Sync (OAuth2 via Google Identity Services + Drive REST API v3)
// Uses the minimal, privacy-safe `drive.file` scope: only accesses the `PaperAtlas` folder created by this app.

import { getPdfRecord, savePdfBlob, listPdfIds, getImageRecord, saveImageBlob, listImageIds } from './db.js';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'PaperAtlas';
const LIBRARY_FILE = 'library.json';

class GoogleDriveSync {
  constructor() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.userEmail = '';
    this.gisLoaded = false;
    this.tokenClient = null;
    this.folderId = null;
    this.pdfsFolderId = null;
    this.imagesFolderId = null;
    this.syncStatus = 'disconnected'; // disconnected | connected | syncing | synced | error
    this.lastError = '';
  }

  async loadGisScript() {
    if (this.gisLoaded || window.google?.accounts?.oauth2) {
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
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 30000);
  }

  async connect(clientId) {
    if (!clientId || !clientId.trim()) {
      throw new Error('请先在设置中填写你的 Google OAuth Client ID');
    }
    await this.loadGisScript();
    return new Promise((resolve, reject) => {
      this.tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId.trim(),
        scope: SCOPE,
        callback: async (resp) => {
          if (resp.error) {
            this.syncStatus = 'error';
            this.lastError = resp.error_description || resp.error;
            reject(new Error(this.lastError));
            return;
          }
          this.accessToken = resp.access_token;
          this.tokenExpiresAt = Date.now() + (Number(resp.expires_in || 3500) * 1000);
          this.syncStatus = 'connected';
          this.lastError = '';
          resolve(true);
        },
      });
      this.tokenClient.requestAccessToken({ prompt: this.accessToken ? '' : 'consent' });
    });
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
  }

  async authFetch(url, options = {}) {
    if (!this.isSignedIn()) throw new Error('Google Drive 登录已过期，请重新连接');
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${this.accessToken}`);
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Google Drive API 错误 (${res.status}): ${txt.slice(0, 160)}`);
    }
    return res;
  }

  async findOrCreateFolder(name, parentId = null) {
    const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
    const q = `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false${parentClause}`;
    const res = await this.authFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`);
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
    if (!this.folderId) this.folderId = await this.findOrCreateFolder(FOLDER_NAME);
    if (!this.pdfsFolderId) this.pdfsFolderId = await this.findOrCreateFolder('pdfs', this.folderId);
    if (!this.imagesFolderId) this.imagesFolderId = await this.findOrCreateFolder('images', this.folderId);
    return { folderId: this.folderId, pdfsFolderId: this.pdfsFolderId, imagesFolderId: this.imagesFolderId };
  }

  async listFilesInFolder(folderId) {
    const q = `'${folderId}' in parents and trashed=false`;
    const res = await this.authFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime,size)&pageSize=1000`);
    const data = await res.json();
    return data.files || [];
  }

  async uploadFile(folderId, name, blob, existingFileId = null) {
    const metadata = existingFileId ? { name } : { name, parents: [folderId] };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', blob);

    const url = existingFileId
      ? `${UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,modifiedTime`
      : `${UPLOAD_API}/files?uploadType=multipart&fields=id,modifiedTime`;

    const res = await this.authFetch(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      body: form,
    });
    return await res.json();
  }

  async downloadFileBlob(fileId) {
    const res = await this.authFetch(`${DRIVE_API}/files/${fileId}?alt=media`);
    return await res.blob();
  }

  /**
   * Smart merge two library states by entity ID & updatedAt timestamp
   */
  mergeLibraries(local, remote) {
    if (!remote || !Array.isArray(remote.papers)) return local;
    if (!local || !Array.isArray(local.papers)) return remote;

    const mergeById = (arrA = [], arrB = []) => {
      const map = new Map();
      for (const item of arrA) map.set(item.id, item);
      for (const item of arrB) {
        const cur = map.get(item.id);
        if (!cur) {
          map.set(item.id, item);
        } else {
          const tCur = new Date(cur.updatedAt || cur.createdAt || 0).getTime();
          const tNew = new Date(item.updatedAt || item.createdAt || 0).getTime();
          if (tNew > tCur) map.set(item.id, item);
        }
      }
      return Array.from(map.values());
    };

    const localOnlySeed = local.isSeeded && !remote.isSeeded;
    const basePapers = localOnlySeed ? remote.papers : mergeById(local.papers, remote.papers);
    const baseHighlights = localOnlySeed ? remote.highlights : mergeById(local.highlights, remote.highlights);
    const baseRelations = localOnlySeed ? remote.relations : mergeById(local.relations, remote.relations);
    const baseLogs = localOnlySeed ? remote.readingLogs : mergeById(local.readingLogs, remote.readingLogs);
    const baseCols = mergeById(local.collections, remote.collections);

    return {
      ...local,
      isSeeded: local.isSeeded && remote.isSeeded,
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
        ...local.settings, // keep local API keys & theme safely on this device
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

      // 1. Sync library.json
      onProgress('正在同步论文库与笔记...');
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

      // Strip sensitive API keys before uploading library.json to Drive
      const cloudSafeState = {
        ...merged,
        settings: {
          theme: merged.settings?.theme || 'light',
          aiProvider: merged.settings?.aiProvider || 'gemini',
          aiModel: merged.settings?.aiModel || 'gemini-2.5-flash',
          gdriveAutoSync: merged.settings?.gdriveAutoSync || false,
        },
      };

      const libBlob = new Blob([JSON.stringify(cloudSafeState, null, 2)], { type: 'application/json' });
      await this.uploadFile(folderId, LIBRARY_FILE, libBlob, libFile?.id || null);

      // 2. Sync PDFs bidirectionally
      onProgress('正在同步 PDF 文件...');
      const remotePdfs = await this.listFilesInFolder(pdfsFolderId);
      const remotePdfMap = new Map(remotePdfs.map(f => [f.name, f]));
      const localPdfIds = await listPdfIds();
      let uploadedPdfs = 0, downloadedPdfs = 0;

      for (const pid of localPdfIds) {
        const fname = `${pid}.pdf`;
        if (!remotePdfMap.has(fname)) {
          const rec = await getPdfRecord(pid);
          if (rec?.blob) {
            await this.uploadFile(pdfsFolderId, fname, rec.blob);
            uploadedPdfs++;
          }
        }
      }
      for (const rf of remotePdfs) {
        if (!rf.name.endsWith('.pdf')) continue;
        const pid = rf.name.slice(0, -4);
        if (!localPdfIds.includes(pid)) {
          const blob = await this.downloadFileBlob(rf.id);
          await savePdfBlob(pid, blob, rf.name);
          downloadedPdfs++;
        }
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

      this.syncStatus = 'synced';
      return {
        mergedState: merged,
        summary: { uploadedPdfs, downloadedPdfs, folderId },
      };
    } catch (err) {
      this.syncStatus = 'error';
      this.lastError = err.message || '同步失败';
      throw err;
    }
  }
}

export const gdrive = new GoogleDriveSync();
