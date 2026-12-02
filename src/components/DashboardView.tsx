import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  ImagePlus,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ExtensionSettings,
  Note,
  ScreenshotView,
  SidebarFilter,
  SortOrder,
} from '../types/clipmark';
import {
  addScreenshotToNote,
  createNote,
  deleteNote,
  deleteScreenshot,
  getScreenshotsForNote,
  updateNote,
} from '../lib/db';
import {
  createDemoScreenshotBlob,
  extractImagesFromClipboardEvent,
  formatBytes,
} from '../lib/imagePipeline';
import {
  exportNotesToJson,
  exportNotesToMarkdown,
  formatRuDateTime,
} from '../lib/exporter';
import { LightboxModal } from './LightboxModal';

interface DashboardViewProps {
  notes: Note[];
  loading: boolean;
  filter: SidebarFilter;
  settings: ExtensionSettings;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
  onImportJsonFile: (file: File) => Promise<void>;
  onSwitchToSandbox: () => void;
}

export function DashboardView({
  notes,
  loading,
  filter,
  settings,
  onNotify,
  onImportJsonFile,
  onSwitchToSandbox,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [screenshots, setScreenshots] = useState<ScreenshotView[]>([]);
  const [loadingShots, setLoadingShots] = useState(false);
  const [compressingShot, setCompressingShot] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<ScreenshotView | null>(null);

  // Editable draft fields synced to active note
  const [draftText, setDraftText] = useState('');
  const [draftComment, setDraftComment] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Export menu & new note modal
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newText, setNewText] = useState('');
  const [newComment, setNewComment] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newPendingFiles, setNewPendingFiles] = useState<{ file: File; previewUrl: string }[]>([]);

  const fileUploadRef = useRef<HTMLInputElement>(null);
  const importJsonRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = notes.filter((note) => {
      if (filter.type === 'screenshots' && note.screenshotIds.length === 0) return false;
      if (filter.type === 'favorites' && !note.favorite) return false;
      if (filter.type === 'domain' && note.domain !== filter.domain) return false;
      if (q) {
        const hay = `${note.text} ${note.comment} ${note.pageTitle} ${note.domain} ${note.url}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return sortOrder === 'newest' ? diff : -diff;
    });
  }, [notes, filter, searchQuery, sortOrder]);

  const activeNote = useMemo(
    () => filteredNotes.find((n) => n.id === selectedNoteId) ?? filteredNotes[0] ?? null,
    [filteredNotes, selectedNoteId]
  );

  // Keep selectedNoteId aligned when filter changes
  useEffect(() => {
    if (activeNote && activeNote.id !== selectedNoteId) {
      setSelectedNoteId(activeNote.id);
    } else if (!activeNote && selectedNoteId !== null) {
      setSelectedNoteId(null);
    }
  }, [activeNote, selectedNoteId]);

  // Sync draft editor fields when active note changes
  useEffect(() => {
    if (!activeNote) {
      setDraftText('');
      setDraftComment('');
      return;
    }
    setDraftText(activeNote.text);
    setDraftComment(activeNote.comment);
    setSaveState('idle');
    setConfirmDeleteId(null);
  }, [activeNote?.id]);

  // Load screenshots for active note and cleanly revoke object URLs
  const loadActiveScreenshots = useCallback(async (noteId: string) => {
    setLoadingShots(true);
    try {
      const records = await getScreenshotsForNote(noteId);
      const views: ScreenshotView[] = records.map((rec) => ({
        ...rec,
        objectUrl: URL.createObjectURL(rec.blob),
      }));
      setScreenshots((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.objectUrl));
        return views;
      });
    } catch {
      onNotify('Не удалось загрузить скриншоты заметки', 'error');
    } finally {
      setLoadingShots(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!activeNote) {
      setScreenshots((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.objectUrl));
        return [];
      });
      return;
    }
    void loadActiveScreenshots(activeNote.id);
  }, [activeNote?.id, activeNote?.screenshotIds.length, loadActiveScreenshots]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      screenshots.forEach((s) => URL.revokeObjectURL(s.objectUrl));
    };
  }, []);

  // Close export dropdown on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [exportMenuOpen]);

  // Attach image helper
  const attachImagesToActiveNote = useCallback(
    async (files: Blob[]) => {
      if (!activeNote || files.length === 0) return;
      setCompressingShot(true);
      try {
        for (const file of files) {
          const rec = await addScreenshotToNote(activeNote.id, file, {
            quality: settings.webpQuality,
            maxWidth: settings.maxImageWidth,
          });
          const savedPct =
            rec.originalSizeBytes > rec.sizeBytes
              ? Math.round((1 - rec.sizeBytes / rec.originalSizeBytes) * 100)
              : 0;
          onNotify(
            `Скриншот сжат в WebP (${formatBytes(rec.sizeBytes)}${savedPct > 0 ? `, -${savedPct}%` : ''})`,
            'success'
          );
        }
        await loadActiveScreenshots(activeNote.id);
      } catch {
        onNotify('Не удалось обработать изображение', 'error');
      } finally {
        setCompressingShot(false);
      }
    },
    [activeNote, settings.webpQuality, settings.maxImageWidth, loadActiveScreenshots, onNotify]
  );

  // Global Ctrl+V listener in Dashboard
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const images = extractImagesFromClipboardEvent(event);
      if (images.length === 0) return;

      if (creatingNote) {
        event.preventDefault();
        const nextItems = images.map((file) => ({
          file,
          previewUrl: URL.createObjectURL(file),
        }));
        setNewPendingFiles((prev) => [...prev, ...nextItems]);
        onNotify('Скриншот из буфера обмена добавлен к новой заметке', 'info');
        return;
      }

      if (activeNote) {
        event.preventDefault();
        void attachImagesToActiveNote(images);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [creatingNote, activeNote, attachImagesToActiveNote, onNotify]);

  // Keyboard shortcut "/" to focus search
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (e.key === '/' && !inField && !creatingNote) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [creatingNote]);

  const handlePersistEdits = async (nextText: string, nextComment: string) => {
    if (!activeNote) return;
    if (nextText === activeNote.text && nextComment === activeNote.comment) return;
    setSaveState('saving');
    try {
      await updateNote(activeNote.id, { text: nextText, comment: nextComment });
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 1400);
    } catch {
      setSaveState('idle');
      onNotify('Ошибка автосохранения заметки', 'error');
    }
  };

  const handleCreateManualNote = async () => {
    if (!newText.trim() && !newComment.trim() && newPendingFiles.length === 0) {
      onNotify('Добавьте текст или вставьте скриншот через Ctrl+V', 'info');
      return;
    }

    try {
      const created = await createNote({
        text: newText,
        comment: newComment,
        url: newUrl,
        pageTitle: newTitle || (newUrl ? '' : 'Ручная заметка'),
      });

      for (const item of newPendingFiles) {
        await addScreenshotToNote(created.id, item.file, {
          quality: settings.webpQuality,
          maxWidth: settings.maxImageWidth,
        });
        URL.revokeObjectURL(item.previewUrl);
      }

      setNewText('');
      setNewComment('');
      setNewUrl('');
      setNewTitle('');
      setNewPendingFiles([]);
      setCreatingNote(false);
      setSelectedNoteId(created.id);
      onNotify('Заметка сохранена в IndexedDB', 'success');
    } catch {
      onNotify('Не удалось создать заметку', 'error');
    }
  };

  const sectionLabel = useMemo(() => {
    if (filter.type === 'all') return 'Все заметки';
    if (filter.type === 'screenshots') return 'Со скриншотами';
    if (filter.type === 'favorites') return 'Избранное';
    return filter.domain;
  }, [filter]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* Contextual Top Bar */}
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            Хранилище
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {sectionLabel}
          </h1>
          <span className="font-mono text-xs text-slate-400 tabular-nums dark:text-slate-500 whitespace-nowrap shrink-0">
            ({filteredNotes.length})
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative hidden w-64 sm:block lg:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по тексту или сайту... (/)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-900"
            />
          </div>

          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 z-30 mt-1.5 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={async () => {
                    setExportMenuOpen(false);
                    if (filteredNotes.length === 0) {
                      onNotify('Нет заметок для экспорта', 'info');
                      return;
                    }
                    await exportNotesToJson(filteredNotes);
                    onNotify(`Экспортировано в JSON: ${filteredNotes.length}`, 'success');
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileJson className="h-3.5 w-3.5 text-slate-500" />
                  <span>Скачать JSON (бэкап)</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setExportMenuOpen(false);
                    if (filteredNotes.length === 0) {
                      onNotify('Нет заметок для экспорта', 'info');
                      return;
                    }
                    await exportNotesToMarkdown(filteredNotes);
                    onNotify(`Экспортировано в Markdown: ${filteredNotes.length}`, 'success');
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileText className="h-3.5 w-3.5 text-slate-500" />
                  <span>Скачать Markdown (.md)</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    importJsonRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5 text-slate-500" />
                  <span>Импорт из JSON</span>
                </button>
              </div>
            )}
            <input
              ref={importJsonRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                await onImportJsonFile(f);
                e.target.value = '';
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => setCreatingNote(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Новая заметка
          </button>
        </div>
      </header>

      {/* Mobile Search Strip */}
      <div className="border-b border-slate-200 bg-white px-4 py-2.5 sm:hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по заметкам и сайтам..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Main Master-Detail Split */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Notes Column */}
        <section className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:w-[360px] lg:border-r lg:border-b-0 xl:w-[400px] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800/80">
            <span className="text-xs text-slate-500 dark:text-slate-400">Сортировка</span>
            <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setSortOrder('newest')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sortOrder === 'newest'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Сначала новые
              </button>
              <button
                type="button"
                onClick={() => setSortOrder('oldest')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sortOrder === 'oldest'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Сначала старые
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {[1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="animate-pulse space-y-2.5 px-4 py-4">
                    <div className="h-3.5 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3.5 w-3/5 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/60" />
                  </div>
                ))}
              </div>
            ) : filteredNotes.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {searchQuery ? 'Ничего не найдено' : 'В этом разделе пока пусто'}
                </p>
                <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {searchQuery
                    ? 'Попробуйте изменить поисковый запрос или сбросить фильтр.'
                    : 'Выделите текст на сайте или нажмите «Новая заметка», чтобы добавить первую запись.'}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Сбросить поиск
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setCreatingNote(true)}
                        className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        Создать заметку
                      </button>
                      <button
                        type="button"
                        onClick={onSwitchToSandbox}
                        className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Тест выделения
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredNotes.map((note) => {
                  const isSelected = activeNote?.id === note.id;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => setSelectedNoteId(note.id)}
                      className={`group block w-full px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-600 ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 text-sm leading-snug text-slate-900 dark:text-slate-100">
                          {note.text || note.comment || 'Заметка со скриншотом'}
                        </p>
                        {note.favorite && (
                          <Star className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-amber-500 text-amber-500" />
                        )}
                      </div>

                      {note.comment && note.text && (
                        <p className="mt-1 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                          {note.comment}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="max-w-[140px] truncate text-slate-700 dark:text-slate-300">
                          {note.domain}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRuDateTime(note.createdAt)}</span>
                        {note.screenshotIds.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 dark:text-blue-400">
                              {note.screenshotIds.length}{' '}
                              {note.screenshotIds.length === 1 ? 'скрин' : 'скрина'}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Detail Editor & Screenshots Pane */}
        <section className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-5 sm:p-8 dark:bg-slate-950">
          {!activeNote ? (
            <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
              <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Нет выбранной заметки
              </p>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Выберите запись из списка слева, создайте новую заметку или протестируйте
                всплывающую кнопку выделения во вкладке «Тест на сайте и Popup».
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6">
              {/* Source Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                    {activeNote.pageTitle || activeNote.domain}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {activeNote.url && /^https?:\/\//i.test(activeNote.url) ? (
                      <a
                        href={activeNote.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-md items-center gap-1 truncate text-blue-700 hover:underline dark:text-blue-400"
                      >
                        <span className="truncate">{activeNote.url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <span>{activeNote.domain}</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatRuDateTime(activeNote.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await updateNote(activeNote.id, { favorite: !activeNote.favorite });
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeNote.favorite
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${activeNote.favorite ? 'fill-current' : ''}`}
                    />
                    {activeNote.favorite ? 'В избранном' : 'Избранное'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          activeNote.text || activeNote.comment || activeNote.url
                        );
                        setCopiedId(activeNote.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      } catch {
                        onNotify('Не удалось скопировать текст', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {copiedId === activeNote.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Скопировано
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Копировать
                      </>
                    )}
                  </button>

                  {confirmDeleteId === activeNote.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteNote(activeNote.id);
                          setConfirmDeleteId(null);
                          onNotify('Заметка удалена', 'info');
                        }}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                      >
                        Удалить
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeNote.id)}
                      aria-label="Удалить заметку"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Highlighted Text Editor */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="note-quote-editor"
                    className="text-xs font-medium text-slate-600 dark:text-slate-400"
                  >
                    Сохранённый фрагмент текста
                  </label>
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    {saveState === 'saving'
                      ? 'Сохранение...'
                      : saveState === 'saved'
                        ? 'Сохранено'
                        : 'Автосохранение'}
                  </span>
                </div>
                <textarea
                  id="note-quote-editor"
                  rows={5}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onBlur={() => void handlePersistEdits(draftText, draftComment)}
                  placeholder="Выделенный текст с веб-страницы..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px] leading-relaxed text-slate-900 transition-colors focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-blue-500"
                />
              </div>

              {/* Personal Comment */}
              <div className="space-y-2">
                <label
                  htmlFor="note-comment-editor"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Комментарий и контекст
                </label>
                <textarea
                  id="note-comment-editor"
                  rows={3}
                  value={draftComment}
                  onChange={(e) => setDraftComment(e.target.value)}
                  onBlur={() => void handlePersistEdits(draftText, draftComment)}
                  placeholder="Добавьте выводы, теги или пометки к этой вырезке..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 transition-colors focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
                />
              </div>

              {/* Screenshots (Ctrl+V + WebP pipeline) */}
              <div
                className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const files = Array.from(e.dataTransfer.files).filter((f) =>
                    f.type.startsWith('image/')
                  );
                  if (files.length > 0) {
                    void attachImagesToActiveNote(files);
                  }
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Скриншоты ({screenshots.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Нажмите <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">Ctrl+V</kbd> в любом месте экрана, перетащите файл или выберите изображение — оно автоматически сожмётся в WebP.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={fileUploadRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        if (files.length > 0) {
                          void attachImagesToActiveNote(files);
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={compressingShot}
                      onClick={() => fileUploadRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Файл
                    </button>
                    <button
                      type="button"
                      disabled={compressingShot}
                      onClick={async () => {
                        const demoBlob = await createDemoScreenshotBlob(
                          activeNote.pageTitle || 'Снимок экрана',
                          activeNote.domain,
                          [
                            activeNote.text.slice(0, 74) || 'Пример скриншота, сжатого в WebP',
                            'Автоматическая оптимизация и сохранение в IndexedDB.',
                          ]
                        );
                        await attachImagesToActiveNote([demoBlob]);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      {compressingShot ? 'Сжатие WebP...' : 'Тест-скриншот'}
                    </button>
                  </div>
                </div>

                {loadingShots ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="h-36 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                  </div>
                ) : screenshots.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-950/50">
                    <ClipboardPaste className="h-5 w-5 text-slate-400" />
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                      Скопируйте любой скриншот и нажмите Ctrl+V, чтобы прикрепить его к этой заметке.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {screenshots.map((shot) => {
                      const savedPct =
                        shot.originalSizeBytes > shot.sizeBytes
                          ? Math.round((1 - shot.sizeBytes / shot.originalSizeBytes) * 100)
                          : 0;
                      return (
                        <div
                          key={shot.id}
                          className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxShot(shot)}
                            className="block w-full overflow-hidden bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-slate-900"
                          >
                            <img
                              src={shot.objectUrl}
                              alt="Прикреплённый скриншот"
                              referrerPolicy="no-referrer"
                              className="h-44 w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                            />
                          </button>
                          <div className="flex items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            <span className="truncate">
                              {shot.width}×{shot.height} · {formatBytes(shot.sizeBytes)}
                              {savedPct > 0 ? ` · -${savedPct}%` : ''}
                            </span>
                            <button
                              type="button"
                              aria-label="Удалить скриншот"
                              onClick={async () => {
                                await deleteScreenshot(activeNote.id, shot.id);
                                onNotify('Скриншот удалён', 'info');
                              }}
                              className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Create Manual Note Modal */}
      {creatingNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Новая заметка"
          onClick={() => setCreatingNote(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold">Новая заметка</h2>
              <button
                type="button"
                onClick={() => setCreatingNote(false)}
                aria-label="Закрыть окно"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Текст вырезки или заметки
                </label>
                <textarea
                  rows={4}
                  autoFocus
                  value={newText}
                  onChange={(e) => setNewText(e.target.value)}
                  placeholder="Введите текст или нажмите Ctrl+V, чтобы прикрепить скриншот..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:focus:bg-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Заголовок страницы
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Например, Документация API"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    URL сайта (необязательно)
                  </label>
                  <input
                    type="url"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://example.com/article"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:focus:bg-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Комментарий
                </label>
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Краткая пометка..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:focus:bg-slate-900"
                />
              </div>

              {newPendingFiles.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {newPendingFiles.map((item, index) => (
                    <div
                      key={item.previewUrl}
                      className="relative overflow-hidden rounded-md border border-slate-200 dark:border-slate-700"
                    >
                      <img
                        src={item.previewUrl}
                        alt="Предпросмотр скриншота"
                        className="h-14 w-20 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          URL.revokeObjectURL(item.previewUrl);
                          setNewPendingFiles((prev) => prev.filter((_, i) => i !== index));
                        }}
                        className="absolute top-0.5 right-0.5 rounded bg-slate-950/70 p-0.5 text-white hover:bg-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Ctrl+V вставит скриншот (WebP)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingNote(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateManualNote()}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox */}
      <LightboxModal
        screenshot={lightboxShot}
        onClose={() => setLightboxShot(null)}
        onDelete={async (shotId) => {
          if (!activeNote) return;
          await deleteScreenshot(activeNote.id, shotId);
          onNotify('Скриншот удалён', 'info');
        }}
      />
    </div>
  );
}
