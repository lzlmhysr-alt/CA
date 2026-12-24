// IndexedDB persistence for library state, PDF blobs, and pasted note images + Export/Import

const DB_NAME = 'PaperAtlasDB';
const DB_VERSION = 1;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('pdfs')) db.createObjectStore('pdfs');
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGet(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, key, val) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbKeys(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAllKeys();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// Library JSON state
export async function loadLibraryState() {
  return await idbGet('kv', 'library');
}

export async function saveLibraryState(state) {
  return await idbPut('kv', 'library', state);
}

// PDF binary blobs: stored as { blob, name, size, updatedAt }
export async function savePdfBlob(paperId, blob, name = 'paper.pdf') {
  return await idbPut('pdfs', paperId, {
    blob,
    name,
    size: blob.size,
    updatedAt: new Date().toISOString(),
  });
}

export async function getPdfRecord(paperId) {
  return await idbGet('pdfs', paperId);
}

export async function deletePdfBlob(paperId) {
  return await idbDelete('pdfs', paperId);
}

export async function listPdfIds() {
  return await idbKeys('pdfs');
}

// Pasted note images: stored as { blob, mime, updatedAt }
export async function saveImageBlob(imgId, blob) {
  return await idbPut('images', imgId, {
    blob,
    mime: blob.type || 'image/png',
    updatedAt: new Date().toISOString(),
  });
}

export async function getImageRecord(imgId) {
  return await idbGet('images', imgId);
}

export async function listImageIds() {
  return await idbKeys('images');
}

export async function getAllImageObjectUrls() {
  const ids = await listImageIds();
  const map = {};
  for (const id of ids) {
    const rec = await getImageRecord(id);
    if (rec?.blob) map[id] = URL.createObjectURL(rec.blob);
  }
  return map;
}

// Helper: Blob <-> base64 for JSON backup
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [header, b64] = dataUrl.split(',');
  const mime = (header.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 7.2 Export full JSON backup (with embedded pasted images)
export async function exportJSONBackup(state) {
  const imgIds = await listImageIds();
  const embeddedImages = {};
  for (const id of imgIds) {
    const rec = await getImageRecord(id);
    if (rec?.blob) embeddedImages[id] = await blobToDataUrl(rec.blob);
  }
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    library: state,
    images: embeddedImages,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `paperatlas-backup-${new Date().toISOString().slice(0, 10)}.json`);
}

export async function importJSONBackup(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const library = parsed.library || parsed;
  if (!library || !Array.isArray(library.papers)) {
    throw new Error('JSON 文件格式不正确，未找到 papers 数组');
  }
  if (parsed.images && typeof parsed.images === 'object') {
    for (const [id, dataUrl] of Object.entries(parsed.images)) {
      await saveImageBlob(id, dataUrlToBlob(dataUrl));
    }
  }
  return library;
}

// 7.2 Export CSV (UTF-8 BOM for Excel)
export function exportCSV(state) {
  const headers = ['Title', 'Authors', 'Year', 'Venue', 'Status', 'Rating', 'Difficulty', 'Pages', 'TL;DR', 'Tags', 'arXiv/DOI', 'URL', 'CompletedAt'];
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = state.papers.map(p => [
    p.title,
    (p.authors || []).join('; '),
    p.year || '',
    p.venue || '',
    p.status || '',
    p.rating || '',
    p.difficulty || '',
    p.totalPages || '',
    p.tldr || '',
    (p.tags || []).join(', '),
    p.arxivId || p.doi || '',
    p.url || '',
    p.completedAt || '',
  ].map(csvCell).join(','));
  const content = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  triggerDownload(new Blob([content], { type: 'text/csv;charset=utf-8' }), `paperatlas-papers-${new Date().toISOString().slice(0, 10)}.csv`);
}

// Export BibTeX
export function exportBibTeX(papers) {
  const entries = papers.map(p => {
    const firstAuthor = ((p.authors || [])[0] || 'unknown').split(/\s+/).pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = `${firstAuthor}${p.year || 'xxxx'}${(p.title || 'paper').split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const lines = [
      `@article{${key},`,
      `  title     = {${p.title || ''}},`,
      `  author    = {${(p.authors || []).join(' and ')}},`,
      `  year      = {${p.year || ''}},`,
      p.venue ? `  journal   = {${p.venue}},` : null,
      p.doi ? `  doi       = {${p.doi}},` : null,
      p.arxivId ? `  eprint    = {${p.arxivId}},` : null,
      p.url ? `  url       = {${p.url}},` : null,
      `}`,
    ].filter(Boolean);
    return lines.join('\n');
  });
  triggerDownload(new Blob([entries.join('\n\n')], { type: 'text/plain;charset=utf-8' }), `paperatlas-${new Date().toISOString().slice(0, 10)}.bib`);
}

// 7.2 Export Markdown Notes ZIP
export async function exportMarkdownZip(state) {
  if (!window.JSZip) throw new Error('JSZip 未加载');
  const zip = new window.JSZip();
  const folder = zip.folder('PaperAtlas-Notes');
  for (const p of state.papers) {
    const safeName = (p.title || p.id).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    const paperHls = (state.highlights || []).filter(h => h.paperId === p.id);
    const hlSection = paperHls.length
      ? `\n\n## 🖍️ 荧光笔高亮摘录\n` + paperHls.map(h =>
          `- **[P.${h.pageNumber}]** > ${h.text}${h.note ? `\n  - *批注*：${h.note}` : ''}`
        ).join('\n')
      : '';

    const frontmatter = [
      '---',
      `title: "${(p.title || '').replace(/"/g, '\\"')}"`,
      `authors: [${(p.authors || []).map(a => `"${a}"`).join(', ')}]`,
      `year: ${p.year || ''}`,
      `venue: "${p.venue || ''}"`,
      `status: ${p.status}`,
      `rating: ${p.rating || 0}`,
      `tags: [${(p.tags || []).map(t => `"${t}"`).join(', ')}]`,
      `tldr: "${(p.tldr || '').replace(/"/g, '\\"')}"`,
      '---',
      '',
    ].join('\n');

    folder.file(`${safeName}.md`, frontmatter + (p.notes || '') + hlSection);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `paperatlas-notes-${new Date().toISOString().slice(0, 10)}.zip`);
}
