/* Shared IndexedDB + WebP pipeline for Popup & Dashboard */
const ClipMarkExt = (() => {
  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const DB_NAME = 'clipmark_db';
  const DB_VERSION = 1;
  const NOTES_STORE = 'notes';
  const SCREENSHOTS_STORE = 'screenshots';
  const SETTINGS_KEY = 'clipmark_settings_v1';

  function extractDomain(rawUrl) {
    if (!rawUrl) return 'локальная-заметка';
    try {
      const u = new URL(rawUrl);
      if (u.protocol === 'chrome:' || u.protocol === 'about:' || u.protocol === 'edge:') {
        return (u.protocol + '//' + (u.hostname || u.pathname)).replace(/\/+$/, '');
      }
      return u.hostname.replace(/^www\./, '') || 'локальная-заметка';
    } catch {
      return 'локальная-заметка';
    }
  }

  function isProtectedUrl(url) {
    const s = String(url || '').toLowerCase();
    return (
      s.startsWith('chrome://') ||
      s.startsWith('edge://') ||
      s.startsWith('about:') ||
      s.startsWith('chrome-extension://') ||
      s.startsWith('moz-extension://') ||
      s.includes('chromewebstore.google.com') ||
      s.includes('chrome.google.com/webstore') ||
      s.includes('addons.mozilla.org')
    );
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(NOTES_STORE)) {
          const ns = db.createObjectStore(NOTES_STORE, { keyPath: 'id' });
          ns.createIndex('by_createdAt', 'createdAt', { unique: false });
          ns.createIndex('by_domain', 'domain', { unique: false });
        }
        if (!db.objectStoreNames.contains(SCREENSHOTS_STORE)) {
          const ss = db.createObjectStore(SCREENSHOTS_STORE, { keyPath: 'id' });
          ss.createIndex('by_noteId', 'noteId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function notifySync() {
    try {
      const bc = new BroadcastChannel('clipmark_sync');
      bc.postMessage({ type: 'DB_UPDATED', at: Date.now() });
      bc.close();
    } catch {}
  }

  async function compressToWebP(blob, quality = 0.82, maxWidth = 1920) {
    const bitmap = await createImageBitmap(blob);
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    let out = await new Promise((r) => canvas.toBlob(r, 'image/webp', quality));
    if (!out || out.type !== 'image/webp') {
      out = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    }
    const finalBlob = out || blob;
    return {
      blob: finalBlob,
      mimeType: finalBlob.type || 'image/webp',
      width,
      height,
      sizeBytes: finalBlob.size,
      originalSizeBytes: blob.size,
    };
  }

  async function getAllNotes() {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, 'readonly');
    const notes = await reqToPromise(tx.objectStore(NOTES_STORE).getAll());
    db.close();
    return notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async function getScreenshots(noteId) {
    const db = await openDb();
    const tx = db.transaction(SCREENSHOTS_STORE, 'readonly');
    const rows = await reqToPromise(tx.objectStore(SCREENSHOTS_STORE).index('by_noteId').getAll(noteId));
    db.close();
    return rows;
  }

  async function createNote({ text, comment, url, pageTitle }) {
    const now = new Date().toISOString();
    const note = {
      id: crypto.randomUUID(),
      text: String(text || '').trim(),
      comment: String(comment || '').trim(),
      url: String(url || '').trim(),
      domain: extractDomain(url || ''),
      pageTitle: String(pageTitle || '').trim() || extractDomain(url || ''),
      createdAt: now,
      updatedAt: now,
      favorite: false,
      screenshotIds: [],
    };
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    tx.objectStore(NOTES_STORE).put(note);
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    notifySync();
    return note;
  }

  async function updateNote(noteId, patch) {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    const store = tx.objectStore(NOTES_STORE);
    const existing = await reqToPromise(store.get(noteId));
    if (!existing) {
      db.close();
      return null;
    }
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    store.put(next);
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    notifySync();
    return next;
  }

  async function deleteNote(noteId) {
    const db = await openDb();
    const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
    const shotStore = tx.objectStore(SCREENSHOTS_STORE);
    const shots = await reqToPromise(shotStore.index('by_noteId').getAll(noteId));
    shots.forEach((s) => shotStore.delete(s.id));
    tx.objectStore(NOTES_STORE).delete(noteId);
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    notifySync();
  }

  async function addScreenshot(noteId, imageBlob) {
    const compressed = await compressToWebP(imageBlob, 0.82, 1920);
    const rec = {
      id: crypto.randomUUID(),
      noteId,
      blob: compressed.blob,
      mimeType: compressed.mimeType,
      width: compressed.width,
      height: compressed.height,
      sizeBytes: compressed.sizeBytes,
      originalSizeBytes: compressed.originalSizeBytes,
      createdAt: new Date().toISOString(),
    };
    const db = await openDb();
    const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
    const noteStore = tx.objectStore(NOTES_STORE);
    const existing = await reqToPromise(noteStore.get(noteId));
    if (existing) {
      tx.objectStore(SCREENSHOTS_STORE).put(rec);
      noteStore.put({
        ...existing,
        screenshotIds: [...(existing.screenshotIds || []), rec.id],
        updatedAt: new Date().toISOString(),
      });
    }
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    notifySync();
    return rec;
  }

  function formatDate(iso) {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  }

  function formatBytes(b) {
    if (b < 1024) return b + ' Б';
    const kb = b / 1024;
    return kb < 1024 ? kb.toFixed(1) + ' КБ' : (kb / 1024).toFixed(2) + ' МБ';
  }

  function blobToDataUrl(blob) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  }

  async function getActiveTab() {
    try {
      const query = ext.tabs.query({ active: true, currentWindow: true });
      const tabs =
        query && typeof query.then === 'function'
          ? await query
          : await new Promise((r) => ext.tabs.query({ active: true, currentWindow: true }, r));
      return (tabs && tabs[0]) || { url: '', title: '' };
    } catch {
      return { url: '', title: '' };
    }
  }

  return {
    ext,
    SETTINGS_KEY,
    extractDomain,
    isProtectedUrl,
    getAllNotes,
    getScreenshots,
    createNote,
    updateNote,
    deleteNote,
    addScreenshot,
    formatDate,
    formatBytes,
    blobToDataUrl,
    getActiveTab,
  };
})();
