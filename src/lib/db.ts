import type {
  ExportBundle,
  Note,
  ScreenshotRecord,
  StorageStats,
} from '../types/clipmark';
import { compressImageToWebP, createDemoScreenshotBlob, dataUrlToBlob } from './imagePipeline';

const DB_NAME = 'clipmark_db';
const DB_VERSION = 1;
const NOTES_STORE = 'notes';
const SCREENSHOTS_STORE = 'screenshots';
const SEED_FLAG_KEY = 'clipmark_seeded_v1';
const SYNC_CHANNEL_NAME = 'clipmark_sync';

type ChangeListener = () => void;
const listeners = new Set<ChangeListener>();

let syncChannel: BroadcastChannel | null = null;
if (typeof BroadcastChannel !== 'undefined') {
  try {
    syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    syncChannel.onmessage = () => {
      listeners.forEach((fn) => fn());
    };
  } catch {
    syncChannel = null;
  }
}

function notifyChange(): void {
  listeners.forEach((fn) => fn());
  try {
    syncChannel?.postMessage({ type: 'DB_UPDATED', at: Date.now() });
  } catch {
    // Ignore broadcast failure
  }
}

export function subscribeToDbChanges(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function extractDomain(rawUrl: string): string {
  if (!rawUrl) return 'локальная-заметка';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'chrome:' || parsed.protocol === 'about:' || parsed.protocol === 'edge:') {
      return `${parsed.protocol}//${parsed.hostname || parsed.pathname}`.replace(/\/+$/, '');
    }
    return parsed.hostname.replace(/^www\./, '') || 'локальная-заметка';
  } catch {
    return 'локальная-заметка';
  }
}

export function isProtectedBrowserUrl(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.startsWith('chrome://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('moz-extension://') ||
    lower.startsWith('chrome-extension://') ||
    lower.includes('chromewebstore.google.com') ||
    lower.includes('chrome.google.com/webstore') ||
    lower.includes('addons.mozilla.org')
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(NOTES_STORE)) {
        const noteStore = db.createObjectStore(NOTES_STORE, { keyPath: 'id' });
        noteStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        noteStore.createIndex('by_domain', 'domain', { unique: false });
      }
      if (!db.objectStoreNames.contains(SCREENSHOTS_STORE)) {
        const shotStore = db.createObjectStore(SCREENSHOTS_STORE, { keyPath: 'id' });
        shotStore.createIndex('by_noteId', 'noteId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
  });
}

function txPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка операции IndexedDB'));
  });
}

export async function getAllNotes(): Promise<Note[]> {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, 'readonly');
  const notes = await txPromise(tx.objectStore(NOTES_STORE).getAll() as IDBRequest<Note[]>);
  db.close();
  return notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getAllScreenshots(): Promise<ScreenshotRecord[]> {
  const db = await openDb();
  const tx = db.transaction(SCREENSHOTS_STORE, 'readonly');
  const rows = await txPromise(
    tx.objectStore(SCREENSHOTS_STORE).getAll() as IDBRequest<ScreenshotRecord[]>
  );
  db.close();
  return rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export async function getScreenshotsForNote(noteId: string): Promise<ScreenshotRecord[]> {
  const db = await openDb();
  const tx = db.transaction(SCREENSHOTS_STORE, 'readonly');
  const index = tx.objectStore(SCREENSHOTS_STORE).index('by_noteId');
  const rows = await txPromise(index.getAll(noteId) as IDBRequest<ScreenshotRecord[]>);
  db.close();
  return rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export interface CreateNoteInput {
  text: string;
  comment?: string;
  url: string;
  pageTitle: string;
  favorite?: boolean;
  createdAt?: string;
}

export async function createNote(input: CreateNoteInput): Promise<Note> {
  const now = input.createdAt ?? new Date().toISOString();
  const note: Note = {
    id: crypto.randomUUID(),
    text: input.text.trim(),
    comment: (input.comment ?? '').trim(),
    url: input.url.trim(),
    domain: extractDomain(input.url.trim()),
    pageTitle: input.pageTitle.trim() || extractDomain(input.url.trim()),
    createdAt: now,
    updatedAt: now,
    favorite: Boolean(input.favorite),
    screenshotIds: [],
  };

  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, 'readwrite');
  await txPromise(tx.objectStore(NOTES_STORE).put(note));
  db.close();
  notifyChange();
  return note;
}

export async function updateNote(
  noteId: string,
  patch: Partial<Pick<Note, 'text' | 'comment' | 'pageTitle' | 'url' | 'favorite'>>
): Promise<Note | null> {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, 'readwrite');
  const store = tx.objectStore(NOTES_STORE);
  const existing = await txPromise(store.get(noteId) as IDBRequest<Note | undefined>);
  if (!existing) {
    db.close();
    return null;
  }

  const nextUrl = patch.url !== undefined ? patch.url.trim() : existing.url;
  const updated: Note = {
    ...existing,
    ...patch,
    url: nextUrl,
    domain: patch.url !== undefined ? extractDomain(nextUrl) : existing.domain,
    updatedAt: new Date().toISOString(),
  };

  await txPromise(store.put(updated));
  db.close();
  notifyChange();
  return updated;
}

export async function deleteNote(noteId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
  const noteStore = tx.objectStore(NOTES_STORE);
  const shotStore = tx.objectStore(SCREENSHOTS_STORE);
  const shotIndex = shotStore.index('by_noteId');

  const shots = await txPromise(shotIndex.getAll(noteId) as IDBRequest<ScreenshotRecord[]>);
  for (const shot of shots) {
    shotStore.delete(shot.id);
  }
  noteStore.delete(noteId);

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось удалить заметку'));
  });

  db.close();
  notifyChange();
}

export async function addScreenshotToNote(
  noteId: string,
  rawImageBlob: Blob,
  options?: { quality?: number; maxWidth?: number }
): Promise<ScreenshotRecord> {
  const compressed = await compressImageToWebP(
    rawImageBlob,
    options?.quality ?? 0.82,
    options?.maxWidth ?? 1920
  );

  const record: ScreenshotRecord = {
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
  const shotStore = tx.objectStore(SCREENSHOTS_STORE);

  const existing = await txPromise(noteStore.get(noteId) as IDBRequest<Note | undefined>);
  if (!existing) {
    db.close();
    throw new Error('Заметка не найдена');
  }

  shotStore.put(record);
  const updatedNote: Note = {
    ...existing,
    screenshotIds: [...existing.screenshotIds, record.id],
    updatedAt: new Date().toISOString(),
  };
  noteStore.put(updatedNote);

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Ошибка сохранения скриншота'));
  });

  db.close();
  notifyChange();
  return record;
}

export async function deleteScreenshot(noteId: string, screenshotId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
  const noteStore = tx.objectStore(NOTES_STORE);
  const shotStore = tx.objectStore(SCREENSHOTS_STORE);

  shotStore.delete(screenshotId);
  const existing = await txPromise(noteStore.get(noteId) as IDBRequest<Note | undefined>);
  if (existing) {
    noteStore.put({
      ...existing,
      screenshotIds: existing.screenshotIds.filter((id) => id !== screenshotId),
      updatedAt: new Date().toISOString(),
    });
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось удалить скриншот'));
  });

  db.close();
  notifyChange();
}

export async function getStorageStats(): Promise<StorageStats> {
  const [notes, shots] = await Promise.all([getAllNotes(), getAllScreenshots()]);
  let totalCompressedBytes = 0;
  let totalOriginalBytes = 0;

  for (const shot of shots) {
    totalCompressedBytes += shot.sizeBytes;
    totalOriginalBytes += shot.originalSizeBytes;
  }

  return {
    totalNotes: notes.length,
    totalScreenshots: shots.length,
    totalCompressedBytes,
    totalOriginalBytes,
  };
}

export async function clearAllData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
  tx.objectStore(NOTES_STORE).clear();
  tx.objectStore(SCREENSHOTS_STORE).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось очистить базу'));
  });
  db.close();
  notifyChange();
}

export async function importBundleIntoDb(
  bundle: ExportBundle
): Promise<{ importedNotes: number; skippedNotes: number; importedScreenshots: number }> {
  const existingNotes = await getAllNotes();
  const existingIds = new Set(existingNotes.map((n) => n.id));

  let importedNotes = 0;
  let skippedNotes = 0;
  let importedScreenshots = 0;

  const screenshotsByNote = new Map<string, ExportBundle['screenshots']>();
  for (const s of bundle.screenshots) {
    const list = screenshotsByNote.get(s.noteId) ?? [];
    list.push(s);
    screenshotsByNote.set(s.noteId, list);
  }

  const db = await openDb();
  for (const note of bundle.notes) {
    if (existingIds.has(note.id)) {
      skippedNotes += 1;
      continue;
    }

    const noteShots = screenshotsByNote.get(note.id) ?? [];
    const hydratedShots: ScreenshotRecord[] = [];
    for (const s of noteShots) {
      try {
        const blob = await dataUrlToBlob(s.dataUrl);
        hydratedShots.push({
          id: s.id,
          noteId: note.id,
          blob,
          mimeType: s.mimeType || blob.type || 'image/webp',
          width: s.width,
          height: s.height,
          sizeBytes: blob.size,
          originalSizeBytes: s.originalSizeBytes || blob.size,
          createdAt: s.createdAt,
        });
      } catch {
        // Skip malformed screenshot
      }
    }

    const tx = db.transaction([NOTES_STORE, SCREENSHOTS_STORE], 'readwrite');
    tx.objectStore(NOTES_STORE).put({
      ...note,
      domain: note.domain || extractDomain(note.url),
      screenshotIds: hydratedShots.map((h) => h.id),
    });
    for (const shot of hydratedShots) {
      tx.objectStore(SCREENSHOTS_STORE).put(shot);
      importedScreenshots += 1;
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка импорта заметки'));
    });

    importedNotes += 1;
  }

  db.close();
  notifyChange();
  return { importedNotes, skippedNotes, importedScreenshots };
}

export async function ensureInitialSeed(): Promise<void> {
  try {
    if (localStorage.getItem(SEED_FLAG_KEY) === '1') {
      return;
    }
  } catch {
    return;
  }

  const existing = await getAllNotes();
  if (existing.length > 0) {
    try {
      localStorage.setItem(SEED_FLAG_KEY, '1');
    } catch {
      // Ignore
    }
    return;
  }

  const now = Date.now();
  const note1 = await createNote({
    text: 'В Manifest V3 контент-скрипт работает в origin открытой веб-страницы, поэтому запись в IndexedDB должна идти через фоновый Background Hub в extension:// origin.',
    comment: 'Ключевой принцип архитектуры ClipMark: единая база в Chrome и Firefox без дублирования по доменам.',
    url: 'https://developer.mozilla.org/ru/docs/Mozilla/Add-ons/WebExtensions/Manifest_v3',
    pageTitle: 'Миграция и архитектура расширений Manifest V3 — MDN Web Docs',
    favorite: true,
    createdAt: new Date(now - 1000 * 60 * 18).toISOString(),
  });

  try {
    const demoPng = await createDemoScreenshotBlob(
      'Схема передачи данных MV3 -> IndexedDB',
      'developer.mozilla.org',
      [
        'Content Script отправляет текст через runtime.sendMessage,',
        'а Background Hub сохраняет запись в общий IndexedDB.',
      ]
    );
    await addScreenshotToNote(note1.id, demoPng, { quality: 0.82, maxWidth: 1920 });
  } catch {
    // Ignore if canvas unavailable
  }

  await createNote({
    text: 'Изоляция всплывающей кнопки в ShadowRoot защищает её стили от агрессивных CSS-сбросов сторонних сайтов и не влияет на вёрстку страницы.',
    comment: 'Проверить отображение на тёмных и светлых сайтах, а также смещение координат у верхнего края окна.',
    url: 'https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts',
    pageTitle: 'Content scripts и изоляция DOM — Chrome for Developers',
    favorite: false,
    createdAt: new Date(now - 1000 * 60 * 95).toISOString(),
  });

  await createNote({
    text: 'Обработка нативного события paste (ClipboardEvent) позволяет вставлять скриншоты по Ctrl+V без запроса избыточного разрешения clipboardRead в манифесте.',
    comment: 'Ускоряет ревью в Chrome Web Store и Firefox AMO.',
    url: 'https://habr.com/ru/articles/browser-extensions-mv3-guide/',
    pageTitle: 'Практическое руководство по кроссбраузерным расширениям — Хабр',
    favorite: false,
    createdAt: new Date(now - 1000 * 60 * 240).toISOString(),
  });

  try {
    localStorage.setItem(SEED_FLAG_KEY, '1');
  } catch {
    // Ignore
  }
}
