import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Layers,
  Menu,
  Moon,
  Package,
  Settings,
  Star,
  Sun,
  X,
} from 'lucide-react';
import type {
  AppMode,
  ExtensionSettings,
  Note,
  SidebarFilter,
  StorageStats,
} from './types/clipmark';
import {
  clearAllData,
  ensureInitialSeed,
  getAllNotes,
  getStorageStats,
  importBundleIntoDb,
  subscribeToDbChanges,
} from './lib/db';
import {
  applyThemeToDocument,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from './lib/settings';
import { parseAndValidateImportJson } from './lib/exporter';
import { formatBytes } from './lib/imagePipeline';
import { DashboardView } from './components/DashboardView';
import { SandboxView } from './components/SandboxView';
import { BuildExtensionView } from './components/BuildExtensionView';
import { SettingsModal } from './components/SettingsModal';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('dashboard');
  const [filter, setFilter] = useState<SidebarFilter>({ type: 'all' });
  const [notes, setNotes] = useState<Note[]>([]);
  const [stats, setStats] = useState<StorageStats>({
    totalNotes: 0,
    totalScreenshots: 0,
    totalCompressedBytes: 0,
    totalOriginalBytes: 0,
  });
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback(
    (message: string, tone: 'success' | 'info' | 'error' = 'info') => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 2800);
    },
    []
  );

  const refreshData = useCallback(async () => {
    try {
      const [allNotes, storageStats] = await Promise.all([
        getAllNotes(),
        getStorageStats(),
      ]);
      setNotes(allNotes);
      setStats(storageStats);
    } catch {
      notify('Не удалось прочитать базу IndexedDB', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    (async () => {
      const loadedSettings = await loadSettings();
      if (!active) return;
      setSettings(loadedSettings);
      applyThemeToDocument(loadedSettings.theme);
      await ensureInitialSeed();
      if (!active) return;
      await refreshData();
    })();

    const unsubscribe = subscribeToDbChanges(() => {
      void refreshData();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshData]);

  const handleUpdateSettings = useCallback(async (next: ExtensionSettings) => {
    setSettings(next);
    applyThemeToDocument(next.theme);
    await saveSettings(next);
  }, []);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const bundle = parseAndValidateImportJson(text);
        const result = await importBundleIntoDb(bundle);
        notify(
          `Импортировано заметок: ${result.importedNotes}, скриншотов: ${result.importedScreenshots}${
            result.skippedNotes > 0 ? ` (пропущено дублей: ${result.skippedNotes})` : ''
          }`,
          'success'
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Не удалось импортировать JSON-файл',
          'error'
        );
      }
    },
    [notify]
  );

  const handleClearAll = useCallback(async () => {
    await clearAllData();
    setFilter({ type: 'all' });
    notify('Локальная база IndexedDB очищена', 'info');
  }, [notify]);

  const counts = useMemo(() => {
    let screenshots = 0;
    let favorites = 0;
    const domainMap = new Map<string, number>();

    for (const note of notes) {
      if (note.screenshotIds.length > 0) screenshots += 1;
      if (note.favorite) favorites += 1;
      domainMap.set(note.domain, (domainMap.get(note.domain) ?? 0) + 1);
    }

    const domains = Array.from(domainMap.entries()).sort((a, b) => b[1] - a[1]);
    return {
      all: notes.length,
      screenshots,
      favorites,
      domains,
    };
  }, [notes]);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {/* Brand Wordmark */}
        <div className="flex items-center justify-between px-2 pb-4">
          <button
            type="button"
            onClick={() => {
              setMode('dashboard');
              setFilter({ type: 'all' });
              setMobileNavOpen(false);
            }}
            className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <Bookmark className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            ClipMark
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Закрыть меню"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 md:hidden dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Workspace Mode Switcher */}
        <nav aria-label="Разделы рабочей области" className="space-y-1 border-b border-slate-100 pb-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('dashboard');
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'dashboard'
                ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <FolderArchive className="h-4 w-4 shrink-0" />
            <span>Хранилище заметок</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('sandbox');
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'sandbox'
                ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span>Тест на сайте и Popup</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('build');
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'build'
                ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Package className="h-4 w-4 shrink-0" />
            <span>Сборка Chrome / Firefox</span>
          </button>
        </nav>

        {/* Smart Filters */}
        <div className="mt-4 space-y-1">
          <div className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Коллекции
          </div>

          <button
            type="button"
            onClick={() => {
              setMode('dashboard');
              setFilter({ type: 'all' });
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
              mode === 'dashboard' && filter.type === 'all'
                ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Bookmark className="h-3.5 w-3.5 shrink-0" />
              Все заметки
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              {counts.all}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('dashboard');
              setFilter({ type: 'screenshots' });
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
              mode === 'dashboard' && filter.type === 'screenshots'
                ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
              Со скриншотами
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              {counts.screenshots}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('dashboard');
              setFilter({ type: 'favorites' });
              setMobileNavOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
              mode === 'dashboard' && filter.type === 'favorites'
                ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Star className="h-3.5 w-3.5 shrink-0" />
              Избранное
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              {counts.favorites}
            </span>
          </button>
        </div>

        {/* Source Domains */}
        {counts.domains.length > 0 && (
          <div className="mt-5 space-y-1">
            <div className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Сайты-источники
            </div>
            {counts.domains.map(([domain, count]) => {
              const active =
                mode === 'dashboard' &&
                filter.type === 'domain' &&
                filter.domain === domain;
              return (
                <button
                  key={domain}
                  type="button"
                  onClick={() => {
                    setMode('dashboard');
                    setFilter({ type: 'domain', domain });
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-mono text-[11.5px]">{domain}</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="border-t border-slate-200 px-3.5 py-3 dark:border-slate-800">
        <div className="mb-2.5 px-2 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
          WebP: {formatBytes(stats.totalCompressedBytes)} · {stats.totalScreenshots} фото
        </div>
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
            Настройки
          </button>
          <button
            type="button"
            aria-label="Переключить тему"
            onClick={() =>
              void handleUpdateSettings({
                ...settings,
                theme: settings.theme === 'dark' ? 'light' : 'dark',
              })
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {settings.theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Fixed Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 md:block dark:border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex md:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="fixed inset-0 bg-slate-950/50" />
          <aside
            className="relative z-10 w-64 max-w-[82vw] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header Bar */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 md:hidden dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Открыть навигацию"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="font-display text-sm font-bold">ClipMark</span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        {mode === 'dashboard' && (
          <DashboardView
            notes={notes}
            loading={loading}
            filter={filter}
            settings={settings}
            onNotify={notify}
            onImportJsonFile={handleImportJsonFile}
            onSwitchToSandbox={() => setMode('sandbox')}
          />
        )}

        {mode === 'sandbox' && (
          <SandboxView
            notes={notes}
            settings={settings}
            onNotify={notify}
            onOpenDashboard={() => setMode('dashboard')}
          />
        )}

        {mode === 'build' && <BuildExtensionView onNotify={notify} />}
      </div>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        stats={stats}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(next) => void handleUpdateSettings(next)}
        onImportJsonFile={handleImportJsonFile}
        onClearAll={handleClearAll}
      />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-50 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-md transition-opacity ${
            toast.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
              : toast.tone === 'success'
                ? 'border-emerald-200 bg-white text-slate-900 dark:border-emerald-800/70 dark:bg-slate-900 dark:text-slate-100'
                : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
