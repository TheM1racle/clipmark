import JSZip from 'jszip';

export type TargetBrowser = 'chrome' | 'firefox';

export function getChromeManifest(): Record<string, unknown> {
  return {
    manifest_version: 3,
    name: 'ClipMark — Заметки и скриншоты',
    version: '1.0.0',
    description:
      'Сохраняйте выделенный текст с любого сайта и вставляйте скриншоты (Ctrl+V) с фиксацией URL и времени. Локальное хранилище IndexedDB (WebP) и экспорт в JSON/Markdown.',
    permissions: ['storage', 'activeTab', 'tabs'],
    host_permissions: ['<all_urls>'],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_title: 'ClipMark — Быстрые заметки',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };
}

export function getFirefoxManifest(): Record<string, unknown> {
  return {
    manifest_version: 3,
    name: 'ClipMark — Заметки и скриншоты',
    version: '1.0.0',
    description:
      'Сохраняйте выделенный текст с любого сайта и вставляйте скриншоты (Ctrl+V) с фиксацией URL и времени. Локальное хранилище IndexedDB (WebP) и экспорт в JSON/Markdown.',
    permissions: ['storage', 'activeTab', 'tabs'],
    host_permissions: ['<all_urls>'],
    background: {
      scripts: ['background.js'],
    },
    browser_specific_settings: {
      gecko: {
        id: 'clipmark@local.extension',
        strict_min_version: '109.0',
      },
    },
    action: {
      default_title: 'ClipMark — Быстрые заметки',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };
}

function generateExtensionIconBlob(size: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas недоступен'));
      return;
    }

    const r = Math.round(size * 0.22);
    ctx.fillStyle = '#1D4ED8';
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.fill();

    // Minimal crisp bookmark/clip silhouette
    ctx.fillStyle = '#FFFFFF';
    const padX = size * 0.28;
    const padTop = size * 0.2;
    const padBottom = size * 0.8;
    const w = size - padX * 2;
    const midX = size * 0.5;
    const notchY = size * 0.64;

    ctx.beginPath();
    ctx.moveTo(padX, padTop);
    ctx.lineTo(padX + w, padTop);
    ctx.lineTo(padX + w, padBottom);
    ctx.lineTo(midX, notchY);
    ctx.lineTo(padX, padBottom);
    ctx.closePath();
    ctx.fill();

    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Ошибка генерации иконки'));
    }, 'image/png');
  });
}

const BACKGROUND_JS = `/* ClipMark Background Hub — Chrome MV3 Service Worker & Firefox MV3 Event Script */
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
      return (u.protocol + '//' + (u.hostname || u.pathname)).replace(/\\/+$/, '');
    }
    return u.hostname.replace(/^www\\./, '') || 'локальная-заметка';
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
`;

const CONTENT_JS = `/* ClipMark Content Script — Shadow DOM Highlight Action */
(() => {
  if (window.__clipmarkContentLoaded) return;
  window.__clipmarkContentLoaded = true;

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const SETTINGS_KEY = 'clipmark_settings_v1';

  let enabled = true;
  let hostEl = null;
  let shadowRoot = null;
  let btnEl = null;
  let labelEl = null;
  let activeText = '';
  let hideTimer = null;
  let debounceTimer = null;

  function loadEnabledFlag() {
    try {
      const storage = ext.storage && ext.storage.local;
      if (!storage) return;
      const result = storage.get(SETTINGS_KEY);
      if (result && typeof result.then === 'function') {
        result.then((data) => {
          const cfg = data && data[SETTINGS_KEY];
          if (cfg && typeof cfg.floatingButtonEnabled === 'boolean') {
            enabled = cfg.floatingButtonEnabled;
          }
        }).catch(() => {});
      } else {
        storage.get(SETTINGS_KEY, (data) => {
          const cfg = data && data[SETTINGS_KEY];
          if (cfg && typeof cfg.floatingButtonEnabled === 'boolean') {
            enabled = cfg.floatingButtonEnabled;
          }
        });
      }
    } catch {
      enabled = true;
    }
  }

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      if (changes[SETTINGS_KEY] && changes[SETTINGS_KEY].newValue) {
        const next = changes[SETTINGS_KEY].newValue;
        if (typeof next.floatingButtonEnabled === 'boolean') {
          enabled = next.floatingButtonEnabled;
          if (!enabled) hideButton();
        }
      }
    });
  }

  function ensureHost() {
    if (hostEl) return;
    hostEl = document.createElement('div');
    hostEl.id = 'clipmark-shadow-host';
    hostEl.style.position = 'fixed';
    hostEl.style.top = '0';
    hostEl.style.left = '0';
    hostEl.style.zIndex = '2147483647';
    hostEl.style.pointerEvents = 'none';

    shadowRoot = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = \`
      :host { all: initial; }
      .cm-btn {
        pointer-events: auto;
        position: fixed;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border: 1px solid rgba(15, 23, 42, 0.14);
        border-radius: 8px;
        background: #0F172A;
        color: #FFFFFF;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
        opacity: 0;
        transform: translateY(4px);
        transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 140ms cubic-bezier(0.16, 1, 0.3, 1), background-color 140ms ease;
      }
      .cm-btn.visible {
        opacity: 1;
        transform: translateY(0);
      }
      .cm-btn:hover {
        background: #1D4ED8;
      }
      .cm-btn.saved {
        background: #16A34A;
        border-color: #15803D;
      }
      .cm-icon {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
    \`;

    btnEl = document.createElement('button');
    btnEl.type = 'button';
    btnEl.className = 'cm-btn';
    btnEl.style.display = 'none';

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('class', 'cm-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z');
    icon.appendChild(path);

    labelEl = document.createElement('span');
    labelEl.textContent = 'Сохранить';

    btnEl.appendChild(icon);
    btnEl.appendChild(labelEl);

    btnEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    btnEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!activeText) return;
      saveCurrentSelection();
    });

    shadowRoot.appendChild(style);
    shadowRoot.appendChild(btnEl);
    document.documentElement.appendChild(hostEl);
  }

  function hideButton() {
    if (!btnEl) return;
    btnEl.classList.remove('visible', 'saved');
    btnEl.style.display = 'none';
    activeText = '';
  }

  function isEditableTarget(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return Boolean(el.isContentEditable);
  }

  function showForSelection() {
    if (!enabled) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      hideButton();
      return;
    }

    if (isEditableTarget(sel.anchorNode) || isEditableTarget(sel.focusNode)) {
      hideButton();
      return;
    }

    const text = sel.toString().trim();
    if (text.length < 2) {
      hideButton();
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideButton();
      return;
    }

    ensureHost();
    activeText = text;
    clearTimeout(hideTimer);

    btnEl.classList.remove('saved');
    labelEl.textContent = 'Сохранить';
    btnEl.style.display = 'inline-flex';

    const btnWidth = 118;
    const btnHeight = 34;
    const margin = 10;

    let left = rect.left + rect.width / 2 - btnWidth / 2;
    left = Math.max(margin, Math.min(window.innerWidth - btnWidth - margin, left));

    let top = rect.top - btnHeight - 8;
    if (top < margin) {
      top = Math.min(window.innerHeight - btnHeight - margin, rect.bottom + 8);
    }

    btnEl.style.left = Math.round(left) + 'px';
    btnEl.style.top = Math.round(top) + 'px';
    requestAnimationFrame(() => btnEl.classList.add('visible'));
  }

  function saveCurrentSelection() {
    const payload = {
      text: activeText,
      url: window.location.href,
      pageTitle: document.title || window.location.hostname,
      createdAt: new Date().toISOString(),
    };

    const onSaved = (res) => {
      if (res && res.ok) {
        btnEl.classList.add('saved');
        labelEl.textContent = 'Сохранено';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          hideButton();
          const sel = window.getSelection();
          if (sel) sel.removeAllRanges();
        }, 1150);
      } else {
        labelEl.textContent = 'Ошибка';
      }
    };

    try {
      const maybePromise = ext.runtime.sendMessage({ type: 'SAVE_TEXT_NOTE', payload });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(onSaved).catch(() => onSaved({ ok: false }));
      } else {
        ext.runtime.sendMessage({ type: 'SAVE_TEXT_NOTE', payload }, onSaved);
      }
    } catch {
      onSaved({ ok: false });
    }
  }

  document.addEventListener('mouseup', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(showForSelection, 80);
  });

  document.addEventListener('keyup', (e) => {
    if (e.key === 'Escape') {
      hideButton();
      return;
    }
    if (e.shiftKey) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(showForSelection, 80);
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (hostEl && (e.target === hostEl || hostEl.contains(e.target))) return;
    hideButton();
  });

  window.addEventListener('scroll', hideButton, { passive: true });
  loadEnabledFlag();
})();
`;

const EXTENSION_SHARED_DB_JS = `/* Shared IndexedDB + WebP pipeline for Popup & Dashboard */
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
        return (u.protocol + '//' + (u.hostname || u.pathname)).replace(/\\/+$/, '');
      }
      return u.hostname.replace(/^www\\./, '') || 'локальная-заметка';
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
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
    notifySync();
    return note;
  }

  async function updateNote(noteId, patch) {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    const store = tx.objectStore(NOTES_STORE);
    const existing = await reqToPromise(store.get(noteId));
    if (!existing) { db.close(); return null; }
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    store.put(next);
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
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
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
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
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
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
      const tabs = query && typeof query.then === 'function'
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
`;

const POPUP_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <title>ClipMark</title>
  <link rel="stylesheet" href="popup.css" />
</head>
<body>
  <header class="topbar">
    <span class="brand">ClipMark</span>
    <button id="open-dashboard" class="btn-link" type="button">Открыть хранилище</button>
  </header>

  <main class="container">
    <section class="tab-context">
      <div id="tab-title" class="tab-title">Загрузка вкладки...</div>
      <div id="tab-domain" class="tab-domain"></div>
      <div id="protected-note" class="notice" hidden>
        Системная страница браузера: мини-кнопка на странице ограничена MV3, но вы можете создать заметку и вставить скриншот здесь.
      </div>
    </section>

    <section class="composer">
      <textarea id="note-text" rows="3" placeholder="Введите заметку или нажмите Ctrl+V, чтобы прикрепить скриншот..."></textarea>
      <div id="pending-shots" class="shots-row" hidden></div>
      <div class="composer-bar">
        <span class="hint">Ctrl+V — вставить скриншот (WebP)</span>
        <button id="save-note" class="btn-primary" type="button">Сохранить</button>
      </div>
    </section>

    <section class="recent">
      <div class="section-head">
        <span>Последние заметки</span>
        <span id="notes-count" class="mono">0</span>
      </div>
      <div id="recent-list" class="recent-list"></div>
    </section>
  </main>

  <script src="shared.js"></script>
  <script src="popup.js"></script>
</body>
</html>
`;

const POPUP_CSS = `* { box-sizing: border-box; }
body {
  margin: 0;
  width: 380px;
  min-height: 480px;
  max-height: 580px;
  display: flex;
  flex-direction: column;
  background: #F8FAFC;
  color: #0F172A;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #FFFFFF;
  border-bottom: 1px solid #E2E8F0;
}
.brand { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
.btn-link {
  border: none;
  background: transparent;
  color: #1D4ED8;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 4px 6px;
}
.btn-link:hover { text-decoration: underline; }
.container { padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto; flex: 1; }
.tab-context { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 12px; }
.tab-title { font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tab-domain { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #64748B; margin-top: 2px; }
.notice { margin-top: 8px; padding-top: 8px; border-top: 1px solid #E2E8F0; color: #B45309; font-size: 11px; line-height: 1.4; }
.composer { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
textarea {
  width: 100%;
  resize: vertical;
  border: 1px solid #E2E8F0;
  border-radius: 6px;
  padding: 8px 10px;
  font: inherit;
  color: #0F172A;
  background: #F8FAFC;
  outline: none;
}
textarea:focus { border-color: #1D4ED8; background: #FFFFFF; }
.shots-row { display: flex; flex-wrap: wrap; gap: 6px; }
.shot-thumb { width: 56px; height: 42px; object-fit: cover; border-radius: 4px; border: 1px solid #CBD5E1; }
.composer-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.hint { font-size: 11px; color: #64748B; }
.btn-primary {
  border: none;
  border-radius: 6px;
  background: #1D4ED8;
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
  padding: 7px 14px;
  cursor: pointer;
}
.btn-primary:hover { background: #1E40AF; }
.section-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 6px; }
.mono { font-family: ui-monospace, SFMono-Regular, monospace; font-variant-numeric: tabular-nums; }
.recent-list { display: flex; flex-direction: column; gap: 8px; }
.note-item { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 12px; }
.note-body { font-size: 12.5px; line-height: 1.45; color: #0F172A; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.note-meta { margin-top: 6px; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #64748B; }
.empty { text-align: center; color: #64748B; padding: 18px 8px; font-size: 12px; }
`;

const POPUP_JS = `/* ClipMark Popup Controller */
(() => {
  const pendingFiles = [];
  let activeTab = { url: '', title: '' };

  const tabTitleEl = document.getElementById('tab-title');
  const tabDomainEl = document.getElementById('tab-domain');
  const protectedEl = document.getElementById('protected-note');
  const textEl = document.getElementById('note-text');
  const pendingEl = document.getElementById('pending-shots');
  const saveBtn = document.getElementById('save-note');
  const recentEl = document.getElementById('recent-list');
  const countEl = document.getElementById('notes-count');
  const openDashBtn = document.getElementById('open-dashboard');

  function renderPending() {
    pendingEl.innerHTML = '';
    if (pendingFiles.length === 0) {
      pendingEl.hidden = true;
      return;
    }
    pendingEl.hidden = false;
    pendingFiles.forEach((file) => {
      const img = document.createElement('img');
      img.className = 'shot-thumb';
      img.src = URL.createObjectURL(file);
      img.alt = 'Скриншот из буфера обмена';
      pendingEl.appendChild(img);
    });
  }

  async function renderRecent() {
    const notes = await ClipMarkExt.getAllNotes();
    countEl.textContent = String(notes.length);
    recentEl.innerHTML = '';
    if (notes.length === 0) {
      const div = document.createElement('div');
      div.className = 'empty';
      div.textContent = 'Пока нет заметок. Выделите текст на сайте или вставьте скриншот.';
      recentEl.appendChild(div);
      return;
    }

    notes.slice(0, 6).forEach((note) => {
      const item = document.createElement('div');
      item.className = 'note-item';

      const body = document.createElement('div');
      body.className = 'note-body';
      body.textContent = note.text || note.comment || 'Заметка со скриншотом';

      const meta = document.createElement('div');
      meta.className = 'note-meta';
      const shotsPart = note.screenshotIds && note.screenshotIds.length > 0
        ? ' · скриншотов: ' + note.screenshotIds.length
        : '';
      meta.textContent = note.domain + ' · ' + ClipMarkExt.formatDate(note.createdAt) + shotsPart;

      item.appendChild(body);
      item.appendChild(meta);
      recentEl.appendChild(item);
    });
  }

  document.addEventListener('paste', (event) => {
    const items = event.clipboardData && event.clipboardData.items;
    if (!items) return;
    let added = false;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          pendingFiles.push(file);
          added = true;
        }
      }
    }
    if (added) renderPending();
  });

  saveBtn.addEventListener('click', async () => {
    const text = textEl.value.trim();
    if (!text && pendingFiles.length === 0) return;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Сохранение...';
    try {
      const note = await ClipMarkExt.createNote({
        text,
        comment: '',
        url: activeTab.url || '',
        pageTitle: activeTab.title || 'Быстрая заметка',
      });
      for (const file of pendingFiles) {
        await ClipMarkExt.addScreenshot(note.id, file);
      }
      textEl.value = '';
      pendingFiles.length = 0;
      renderPending();
      await renderRecent();
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Сохранить';
    }
  });

  openDashBtn.addEventListener('click', () => {
    const url = ClipMarkExt.ext.runtime.getURL('dashboard.html');
    ClipMarkExt.ext.tabs.create({ url });
  });

  async function init() {
    activeTab = await ClipMarkExt.getActiveTab();
    tabTitleEl.textContent = activeTab.title || 'Текущая вкладка';
    tabDomainEl.textContent = ClipMarkExt.extractDomain(activeTab.url || '');
    protectedEl.hidden = !ClipMarkExt.isProtectedUrl(activeTab.url || '');
    await renderRecent();
  }

  init();
})();
`;

const DASHBOARD_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ClipMark — Хранилище заметок</title>
  <link rel="stylesheet" href="dashboard.css" />
</head>
<body>
  <div class="layout">
    <aside class="sidebar">
      <div class="sidebar-brand">ClipMark</div>
      <nav class="nav">
        <button class="nav-btn active" data-filter="all" type="button">Все заметки <span id="count-all" class="mono">0</span></button>
        <button class="nav-btn" data-filter="screenshots" type="button">Со скриншотами <span id="count-shots" class="mono">0</span></button>
        <button class="nav-btn" data-filter="favorites" type="button">Избранное <span id="count-fav" class="mono">0</span></button>
      </nav>
      <div class="domains-title">Сайты-источники</div>
      <div id="domains-list" class="domains-list"></div>
    </aside>

    <div class="workspace">
      <header class="header">
        <input id="search-input" class="search" type="search" placeholder="Поиск по тексту, комментарию или сайту..." />
        <div class="header-actions">
          <button id="export-md" class="btn-secondary" type="button">Экспорт Markdown</button>
          <button id="export-json" class="btn-primary" type="button">Экспорт JSON</button>
        </div>
      </header>

      <div class="split">
        <section id="notes-list" class="notes-list"></section>
        <section id="detail-pane" class="detail-pane">
          <div class="empty-detail">Выберите заметку слева или выделите текст на любом сайте.</div>
        </section>
      </div>
    </div>
  </div>

  <script src="shared.js"></script>
  <script src="dashboard.js"></script>
</body>
</html>
`;

const DASHBOARD_CSS = `* { box-sizing: border-box; }
body {
  margin: 0;
  background: #F8FAFC;
  color: #0F172A;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 14px;
}
.layout { display: flex; min-height: 100vh; }
.sidebar {
  width: 256px;
  flex-shrink: 0;
  background: #FFFFFF;
  border-right: 1px solid #E2E8F0;
  padding: 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.sidebar-brand { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; padding: 0 8px; }
.nav { display: flex; flex-direction: column; gap: 4px; }
.nav-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border: none;
  background: transparent;
  padding: 9px 10px;
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  color: #334155;
  cursor: pointer;
  text-align: left;
}
.nav-btn:hover { background: #F1F5F9; }
.nav-btn.active { background: #EFF6FF; color: #1D4ED8; font-weight: 600; }
.domains-title { font-size: 12px; font-weight: 600; color: #64748B; padding: 8px 10px 0; }
.domains-list { display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.mono { font-family: ui-monospace, SFMono-Regular, monospace; font-variant-numeric: tabular-nums; font-size: 12px; color: #64748B; }
.workspace { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 24px;
  background: #FFFFFF;
  border-bottom: 1px solid #E2E8F0;
}
.search {
  flex: 1;
  max-width: 440px;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  padding: 8px 12px;
  font: inherit;
  font-size: 13px;
  background: #F8FAFC;
  outline: none;
}
.search:focus { border-color: #1D4ED8; background: #FFFFFF; }
.header-actions { display: flex; align-items: center; gap: 8px; }
.btn-primary, .btn-secondary, .btn-danger {
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 8px 14px;
  cursor: pointer;
  white-space: nowrap;
}
.btn-primary { border: 1px solid #1D4ED8; background: #1D4ED8; color: #FFFFFF; }
.btn-primary:hover { background: #1E40AF; }
.btn-secondary { border: 1px solid #CBD5E1; background: #FFFFFF; color: #0F172A; }
.btn-secondary:hover { background: #F8FAFC; }
.btn-danger { border: 1px solid #FECACA; background: #FFFFFF; color: #DC2626; }
.btn-danger:hover { background: #FEF2F2; }
.split { flex: 1; display: grid; grid-template-columns: 380px 1fr; min-height: 0; }
.notes-list { border-right: 1px solid #E2E8F0; overflow-y: auto; background: #FFFFFF; }
.list-row {
  width: 100%;
  border: none;
  border-bottom: 1px solid #F1F5F9;
  background: transparent;
  padding: 14px 18px;
  text-align: left;
  cursor: pointer;
  display: block;
}
.list-row:hover { background: #F8FAFC; }
.list-row.selected { background: #EFF6FF; }
.list-text { font-size: 13.5px; color: #0F172A; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.list-meta { margin-top: 6px; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; color: #64748B; }
.detail-pane { padding: 28px 32px; overflow-y: auto; }
.empty-detail { color: #64748B; padding: 48px 0; text-align: center; }
.detail-card { max-width: 760px; display: flex; flex-direction: column; gap: 18px; }
.detail-title { font-size: 18px; font-weight: 700; margin: 0; }
.detail-source { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #475569; }
.detail-source a { color: #1D4ED8; text-decoration: none; }
.detail-source a:hover { text-decoration: underline; }
.field-label { font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 6px; display: block; }
.detail-textarea {
  width: 100%;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  padding: 12px 14px;
  font: inherit;
  line-height: 1.6;
  background: #FFFFFF;
  color: #0F172A;
  resize: vertical;
}
.detail-textarea:focus { outline: none; border-color: #1D4ED8; }
.shots-box { border: 1px dashed #CBD5E1; border-radius: 8px; padding: 14px; background: #FFFFFF; }
.shots-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; margin-top: 12px; }
.shot-card { border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden; background: #F8FAFC; }
.shot-card img { width: 100%; height: 120px; object-fit: cover; display: block; }
.shot-meta { padding: 6px 8px; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #64748B; }
.detail-actions { display: flex; align-items: center; gap: 10px; }
`;

const DASHBOARD_JS = `/* ClipMark Standalone Extension Dashboard */
(() => {
  let notes = [];
  let filter = { type: 'all' };
  let search = '';
  let selectedId = null;

  const listEl = document.getElementById('notes-list');
  const detailEl = document.getElementById('detail-pane');
  const domainsEl = document.getElementById('domains-list');
  const searchEl = document.getElementById('search-input');

  function getFiltered() {
    return notes.filter((n) => {
      if (filter.type === 'screenshots' && (!n.screenshotIds || n.screenshotIds.length === 0)) return false;
      if (filter.type === 'favorites' && !n.favorite) return false;
      if (filter.type === 'domain' && n.domain !== filter.domain) return false;
      if (search) {
        const q = search.toLowerCase();
        const hay = (n.text + ' ' + n.comment + ' ' + n.pageTitle + ' ' + n.domain + ' ' + n.url).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderSidebar() {
    document.getElementById('count-all').textContent = String(notes.length);
    document.getElementById('count-shots').textContent = String(notes.filter((n) => n.screenshotIds && n.screenshotIds.length > 0).length);
    document.getElementById('count-fav').textContent = String(notes.filter((n) => n.favorite).length);

    document.querySelectorAll('.nav-btn[data-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filter.type);
    });

    const domainCounts = new Map();
    notes.forEach((n) => domainCounts.set(n.domain, (domainCounts.get(n.domain) || 0) + 1));
    domainsEl.innerHTML = '';
    Array.from(domainCounts.entries()).sort((a, b) => b[1] - a[1]).forEach(([domain, count]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-btn' + (filter.type === 'domain' && filter.domain === domain ? ' active' : '');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = domain;
      nameSpan.style.overflow = 'hidden';
      nameSpan.style.textOverflow = 'ellipsis';
      nameSpan.style.whiteSpace = 'nowrap';
      const countSpan = document.createElement('span');
      countSpan.className = 'mono';
      countSpan.textContent = String(count);
      btn.appendChild(nameSpan);
      btn.appendChild(countSpan);
      btn.addEventListener('click', () => {
        filter = { type: 'domain', domain };
        renderAll();
      });
      domainsEl.appendChild(btn);
    });
  }

  function renderList() {
    const filtered = getFiltered();
    listEl.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-detail';
      empty.textContent = 'Заметки не найдены.';
      listEl.appendChild(empty);
      return;
    }

    if (!filtered.some((n) => n.id === selectedId)) {
      selectedId = filtered[0].id;
    }

    filtered.forEach((note) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'list-row' + (note.id === selectedId ? ' selected' : '');

      const txt = document.createElement('div');
      txt.className = 'list-text';
      txt.textContent = note.text || note.comment || 'Заметка со скриншотом';

      const meta = document.createElement('div');
      meta.className = 'list-meta';
      const shots = note.screenshotIds && note.screenshotIds.length > 0 ? ' · скриншотов: ' + note.screenshotIds.length : '';
      meta.textContent = note.domain + ' · ' + ClipMarkExt.formatDate(note.createdAt) + shots;

      btn.appendChild(txt);
      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        selectedId = note.id;
        renderList();
        renderDetail();
      });
      listEl.appendChild(btn);
    });
  }

  async function renderDetail() {
    const note = notes.find((n) => n.id === selectedId);
    detailEl.innerHTML = '';
    if (!note) {
      const empty = document.createElement('div');
      empty.className = 'empty-detail';
      empty.textContent = 'Выберите заметку слева.';
      detailEl.appendChild(empty);
      return;
    }

    const card = document.createElement('div');
    card.className = 'detail-card';

    const title = document.createElement('h1');
    title.className = 'detail-title';
    title.textContent = note.pageTitle || note.domain;

    const source = document.createElement('div');
    source.className = 'detail-source';
    if (note.url && /^https?:\\/\\//i.test(note.url)) {
      const link = document.createElement('a');
      link.href = note.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = note.url;
      source.appendChild(link);
      source.appendChild(document.createTextNode(' · ' + ClipMarkExt.formatDate(note.createdAt)));
    } else {
      source.textContent = note.domain + ' · ' + ClipMarkExt.formatDate(note.createdAt);
    }

    const textWrap = document.createElement('div');
    const textLabel = document.createElement('label');
    textLabel.className = 'field-label';
    textLabel.textContent = 'Сохранённый фрагмент';
    const textArea = document.createElement('textarea');
    textArea.className = 'detail-textarea';
    textArea.rows = 5;
    textArea.value = note.text;
    textArea.addEventListener('change', async () => {
      await ClipMarkExt.updateNote(note.id, { text: textArea.value });
      await reload();
    });
    textWrap.appendChild(textLabel);
    textWrap.appendChild(textArea);

    const commentWrap = document.createElement('div');
    const commentLabel = document.createElement('label');
    commentLabel.className = 'field-label';
    commentLabel.textContent = 'Комментарий';
    const commentArea = document.createElement('textarea');
    commentArea.className = 'detail-textarea';
    commentArea.rows = 3;
    commentArea.placeholder = 'Добавьте заметку или контекст...';
    commentArea.value = note.comment;
    commentArea.addEventListener('change', async () => {
      await ClipMarkExt.updateNote(note.id, { comment: commentArea.value });
      await reload();
    });
    commentWrap.appendChild(commentLabel);
    commentWrap.appendChild(commentArea);

    const shotsBox = document.createElement('div');
    shotsBox.className = 'shots-box';
    const shotsTitle = document.createElement('div');
    shotsTitle.className = 'field-label';
    shotsTitle.textContent = 'Скриншоты — нажмите Ctrl+V на странице, чтобы прикрепить WebP-снимок';
    shotsBox.appendChild(shotsTitle);

    const shots = await ClipMarkExt.getScreenshots(note.id);
    if (shots.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'shots-grid';
      shots.forEach((s) => {
        const sc = document.createElement('div');
        sc.className = 'shot-card';
        const img = document.createElement('img');
        img.src = URL.createObjectURL(s.blob);
        img.alt = 'Скриншот заметки';
        const sm = document.createElement('div');
        sm.className = 'shot-meta';
        sm.textContent = s.width + '×' + s.height + ' · ' + ClipMarkExt.formatBytes(s.sizeBytes);
        sc.appendChild(img);
        sc.appendChild(sm);
        grid.appendChild(sc);
      });
      shotsBox.appendChild(grid);
    }

    const actions = document.createElement('div');
    actions.className = 'detail-actions';

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'btn-secondary';
    favBtn.textContent = note.favorite ? 'Убрать из избранного' : 'В избранное';
    favBtn.addEventListener('click', async () => {
      await ClipMarkExt.updateNote(note.id, { favorite: !note.favorite });
      await reload();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-danger';
    delBtn.textContent = 'Удалить заметку';
    delBtn.addEventListener('click', async () => {
      await ClipMarkExt.deleteNote(note.id);
      selectedId = null;
      await reload();
    });

    actions.appendChild(favBtn);
    actions.appendChild(delBtn);

    card.appendChild(title);
    card.appendChild(source);
    card.appendChild(textWrap);
    card.appendChild(commentWrap);
    card.appendChild(shotsBox);
    card.appendChild(actions);
    detailEl.appendChild(card);
  }

  function renderAll() {
    renderSidebar();
    renderList();
    renderDetail();
  }

  async function reload() {
    notes = await ClipMarkExt.getAllNotes();
    renderAll();
  }

  document.querySelectorAll('.nav-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      filter = { type: btn.dataset.filter };
      renderAll();
    });
  });

  searchEl.addEventListener('input', () => {
    search = searchEl.value.trim();
    renderList();
    renderDetail();
  });

  document.addEventListener('paste', async (event) => {
    if (!selectedId) return;
    const items = event.clipboardData && event.clipboardData.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          await ClipMarkExt.addScreenshot(selectedId, file);
          await reload();
        }
      }
    }
  });

  document.getElementById('export-json').addEventListener('click', async () => {
    const filtered = getFiltered();
    const screenshots = [];
    for (const n of filtered) {
      const list = await ClipMarkExt.getScreenshots(n.id);
      for (const s of list) {
        screenshots.push({
          id: s.id,
          noteId: s.noteId,
          mimeType: s.mimeType,
          width: s.width,
          height: s.height,
          sizeBytes: s.sizeBytes,
          originalSizeBytes: s.originalSizeBytes,
          createdAt: s.createdAt,
          dataUrl: await ClipMarkExt.blobToDataUrl(s.blob),
        });
      }
    }
    const blob = new Blob([JSON.stringify({ app: 'ClipMark', schemaVersion: 1, exportedAt: new Date().toISOString(), notes: filtered, screenshots }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'clipmark-backup.json';
    a.click();
  });

  document.getElementById('export-md').addEventListener('click', async () => {
    const filtered = getFiltered();
    const lines = ['# ClipMark — Экспорт заметок', ''];
    for (const n of filtered) {
      lines.push('## ' + (n.pageTitle || n.domain));
      lines.push('Источник: ' + (n.url || n.domain) + ' · ' + ClipMarkExt.formatDate(n.createdAt));
      lines.push('');
      if (n.text) lines.push('> ' + n.text.replace(/\\n/g, '\\n> '), '');
      if (n.comment) lines.push('**Комментарий:** ' + n.comment, '');
      lines.push('---', '');
    }
    const blob = new Blob([lines.join('\\n')], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'clipmark-notes.md';
    a.click();
  });

  try {
    const bc = new BroadcastChannel('clipmark_sync');
    bc.onmessage = () => reload();
  } catch {}

  reload();
})();
`;

export async function buildExtensionZip(target: TargetBrowser): Promise<Blob> {
  const zip = new JSZip();
  const manifest = target === 'chrome' ? getChromeManifest() : getFirefoxManifest();

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('background.js', BACKGROUND_JS);
  zip.file('content.js', CONTENT_JS);
  zip.file('shared.js', EXTENSION_SHARED_DB_JS);
  zip.file('popup.html', POPUP_HTML);
  zip.file('popup.css', POPUP_CSS);
  zip.file('popup.js', POPUP_JS);
  zip.file('dashboard.html', DASHBOARD_HTML);
  zip.file('dashboard.css', DASHBOARD_CSS);
  zip.file('dashboard.js', DASHBOARD_JS);

  const [icon16, icon48, icon128] = await Promise.all([
    generateExtensionIconBlob(16),
    generateExtensionIconBlob(48),
    generateExtensionIconBlob(128),
  ]);

  zip.file('icons/icon16.png', icon16);
  zip.file('icons/icon48.png', icon48);
  zip.file('icons/icon128.png', icon128);

  return zip.generateAsync({ type: 'blob' });
}
