import { useEffect, useRef, useState } from 'react';
import { Moon, Sun, Trash2, Upload, X } from 'lucide-react';
import type { ExtensionSettings, StorageStats } from '../types/clipmark';
import { formatBytes } from '../lib/imagePipeline';

interface SettingsModalProps {
  isOpen: boolean;
  settings: ExtensionSettings;
  stats: StorageStats;
  onClose: () => void;
  onUpdateSettings: (next: ExtensionSettings) => void;
  onImportJsonFile: (file: File) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export function SettingsModal({
  isOpen,
  settings,
  stats,
  onClose,
  onUpdateSettings,
  onImportJsonFile,
  onClearAll,
}: SettingsModalProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setConfirmClear(false);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const savedPercent =
    stats.totalOriginalBytes > stats.totalCompressedBytes
      ? Math.round((1 - stats.totalCompressedBytes / stats.totalOriginalBytes) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Настройки ClipMark"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold">Настройки расширения</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 px-6 py-5">
          {/* Theme */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium">Оформление интерфейса</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Применяется ко всем разделам Dashboard и предпросмотра
              </div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'light' })}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.theme === 'light'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                Светлая
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'dark' })}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.theme === 'dark'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                Тёмная
              </button>
            </div>
          </div>

          {/* Floating button toggle */}
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div>
              <div className="text-sm font-medium">Всплывающая кнопка при выделении</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Показывать мини-кнопку «Сохранить» рядом с выделенным текстом
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.floatingButtonEnabled}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  floatingButtonEnabled: !settings.floatingButtonEnabled,
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                settings.floatingButtonEnabled
                  ? 'bg-blue-700'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.floatingButtonEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* WebP quality */}
          <div className="space-y-2.5 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <label htmlFor="webp-quality" className="text-sm font-medium">
                Качество сжатия WebP
              </label>
              <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                {Math.round(settings.webpQuality * 100)}%
              </span>
            </div>
            <input
              id="webp-quality"
              type="range"
              min={65}
              max={92}
              step={1}
              value={Math.round(settings.webpQuality * 100)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  webpQuality: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-blue-700"
            />
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Компактнее (65%)</span>
              <span>Оптимально (82%)</span>
              <span>Макс. чёткость (92%)</span>
            </div>
          </div>

          {/* Max image width */}
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div>
              <div className="text-sm font-medium">Макс. ширина скриншота</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Крупные Retina-снимки автоматически масштабируются
              </div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {[1280, 1920, 2560].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, maxImageWidth: w })}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                    settings.maxImageWidth === w
                      ? 'bg-white font-medium text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {w}px
                </button>
              ))}
            </div>
          </div>

          {/* Storage & Backup */}
          <div className="space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Локальная база IndexedDB</span>
              <span className="font-mono tabular-nums">
                {stats.totalNotes} заметок · {stats.totalScreenshots} скриншотов ·{' '}
                {formatBytes(stats.totalCompressedBytes)}
                {savedPercent > 0 ? ` (-${savedPercent}%)` : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setImporting(true);
                  try {
                    await onImportJsonFile(file);
                  } finally {
                    setImporting(false);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                {importing ? 'Импорт...' : 'Импортировать JSON'}
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Очистить базу
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-lg px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAll();
                      setConfirmClear(false);
                      onClose();
                    }}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                  >
                    Подтвердить удаление
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
