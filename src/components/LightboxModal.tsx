import { useEffect } from 'react';
import { Download, Trash2, X } from 'lucide-react';
import type { ScreenshotView } from '../types/clipmark';
import { formatBytes } from '../lib/imagePipeline';
import { triggerFileDownload } from '../lib/exporter';

interface LightboxModalProps {
  screenshot: ScreenshotView | null;
  onClose: () => void;
  onDelete: (screenshotId: string) => void;
}

export function LightboxModal({ screenshot, onClose, onDelete }: LightboxModalProps) {
  useEffect(() => {
    if (!screenshot) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [screenshot, onClose]);

  if (!screenshot) return null;

  const savedPercent =
    screenshot.originalSizeBytes > screenshot.sizeBytes
      ? Math.round((1 - screenshot.sizeBytes / screenshot.originalSizeBytes) * 100)
      : 0;

  const ext = screenshot.mimeType.includes('webp') ? 'webp' : 'jpg';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр скриншота"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
            <span>
              {screenshot.width}×{screenshot.height}
            </span>
            <span aria-hidden="true">·</span>
            <span>{screenshot.mimeType.replace('image/', '').toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(screenshot.sizeBytes)}</span>
            {savedPercent > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400">сжатие -{savedPercent}%</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                triggerFileDownload(
                  screenshot.blob,
                  `clipmark-screenshot-${screenshot.id.slice(0, 8)}.${ext}`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-blue-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Скачать
            </button>
            <button
              type="button"
              onClick={() => {
                onDelete(screenshot.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-900/50 focus-visible:outline-2 focus-visible:outline-red-500 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Удалить
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть просмотр"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-950 p-6">
          <img
            src={screenshot.objectUrl}
            alt="Прикреплённый скриншот заметки"
            referrerPolicy="no-referrer"
            className="max-h-[76vh] max-w-full rounded-lg border border-slate-800 object-contain"
          />
        </div>
      </div>
    </div>
  );
}
