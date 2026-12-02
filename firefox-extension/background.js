/* ClipMark Background Hub — Chrome MV3 Service Worker & Firefox MV3 Event Script */
const ext = typeof browser !== 'undefined' ? browser : chrome;
const DB_NAME = 'clipmark_db';
const DB_VERSION = 1;
const NOTES_STORE = 'notes';
const SCREENSHOTS_STORE = 'screenshots';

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

async function saveTextNote(payload) {
  const db = await openDb();
  const now = payload.createdAt || new Date().toISOString();
  const note = {
    id: crypto.randomUUID(),
    text: String(payload.text || '').trim(),
    comment: String(payload.comment || '').trim(),
    url: String(payload.url || '').trim(),
    domain: extractDomain(payload.url || ''),
    pageTitle: String(payload.pageTitle || '').trim() || extractDomain(payload.url || ''),
    createdAt: now,
    updatedAt: now,
    favorite: false,
    screenshotIds: [],
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    tx.objectStore(NOTES_STORE).put(note);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const count = await new Promise((resolve) => {
    const tx = db.transaction(NOTES_STORE, 'readonly');
    const req = tx.objectStore(NOTES_STORE).count();
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => resolve(0);
  });

  db.close();

  try {
    const actionApi = ext.action || ext.browserAction;
    if (actionApi && actionApi.setBadgeText) {
      actionApi.setBadgeBackgroundColor({ color: '#1D4ED8' });
      actionApi.setBadgeText({ text: count > 99 ? '99+' : String(count) });
    }
  } catch {
    // Ignore badge errors
  }

  try {
    const bc = new BroadcastChannel('clipmark_sync');
    bc.postMessage({ type: 'DB_UPDATED', noteId: note.id });
    bc.close();
  } catch {
    // Ignore broadcast errors
  }

  return { ok: true, note };
}

ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'SAVE_TEXT_NOTE') {
    saveTextNote(message.payload || {})
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (message.type === 'OPEN_DASHBOARD') {
    const url = ext.runtime.getURL('dashboard.html');
    ext.tabs.create({ url });
    sendResponse({ ok: true });
    return false;
  }

  return undefined;
});
