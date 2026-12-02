import { useState } from 'react';
import { Check, Copy, Download, ShieldCheck } from 'lucide-react';
import {
  buildExtensionZip,
  getChromeManifest,
  getFirefoxManifest,
  type TargetBrowser,
} from '../lib/extensionBuilder';
import { triggerFileDownload } from '../lib/exporter';

interface BuildExtensionViewProps {
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

export function BuildExtensionView({ onNotify }: BuildExtensionViewProps) {
  const [downloading, setDownloading] = useState<TargetBrowser | null>(null);
  const [manifestTab, setManifestTab] = useState<TargetBrowser>('chrome');
  const [copiedManifest, setCopiedManifest] = useState(false);

  const manifestText = JSON.stringify(
    manifestTab === 'chrome' ? getChromeManifest() : getFirefoxManifest(),
    null,
    2
  );

  const handleDownload = async (target: TargetBrowser) => {
    setDownloading(target);
    try {
      const zipBlob = await buildExtensionZip(target);
      const filename =
        target === 'chrome' ? 'clipmark-chrome-mv3.zip' : 'clipmark-firefox-mv3.zip';
      triggerFileDownload(zipBlob, filename);
      onNotify(
        `Архив ${filename} собран и готов к установке в ${target === 'chrome' ? 'Chrome' : 'Firefox'}`,
        'success'
      );
    } catch {
      onNotify('Ошибка при упаковке ZIP-архива расширения', 'error');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            Релиз MV3
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Сборка для Chrome и Firefox
          </h1>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-5 sm:p-8 dark:bg-slate-950">
        <div className="mx-auto max-w-5xl space-y-8">
          {/* Intro */}
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Готовые пакеты расширения ClipMark (Manifest V3)
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Каждый ZIP-архив содержит полностью автономное, CSP-совместимое расширение:
              целевой манифест, Background Hub с общим IndexedDB, Content Script в Shadow DOM,
              быстрый Popup (380×520), полноценный Dashboard и набор иконок PNG.
            </p>
          </div>

          {/* Two-Column Target Browser Downloads */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Chromium · Edge · Brave · Opera
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Google Chrome (MV3)
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Использует событийный <span className="font-mono">background.service_worker</span>{' '}
                  без состояния в оперативной памяти и общий IndexedDB в origin расширения.
                </p>

                <ol className="space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  <li>1. Скачайте и распакуйте архив в локальную папку.</li>
                  <li>
                    2. Откройте <span className="font-mono text-slate-900 dark:text-slate-200">chrome://extensions</span> и включите «Режим разработчика».
                  </li>
                  <li>3. Нажмите «Загрузить распакованное расширение» и выберите папку.</li>
                </ol>
              </div>

              <div className="mt-6 pt-2">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => void handleDownload('chrome')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {downloading === 'chrome'
                    ? 'Сборка архива...'
                    : 'Скачать clipmark-chrome-mv3.zip'}
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Gecko ≥ 109 · Firefox Desktop
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Mozilla Firefox (MV3)
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Сконфигурирован с <span className="font-mono">background.scripts</span> и блоком{' '}
                  <span className="font-mono">browser_specific_settings.gecko</span> для полной
                  совместимости с Firefox MV3.
                </p>

                <ol className="space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  <li>1. Скачайте архив и распакуйте в локальную папку.</li>
                  <li>
                    2. Перейдите в <span className="font-mono text-slate-900 dark:text-slate-200">about:debugging#/runtime/this-firefox</span>.
                  </li>
                  <li>
                    3. Нажмите «Загрузить временное дополнение» и выберите файл{' '}
                    <span className="font-mono">manifest.json</span>.
                  </li>
                </ol>
              </div>

              <div className="mt-6 pt-2">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => void handleDownload('firefox')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  <Download className="h-4 w-4" />
                  {downloading === 'firefox'
                    ? 'Сборка архива...'
                    : 'Скачать clipmark-firefox-mv3.zip'}
                </button>
              </div>
            </div>
          </div>

          {/* Permissions & MV3 Architecture Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Матрица прав доступа и решений под Manifest V3
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-6 py-3 font-medium">Элемент / Право</th>
                    <th className="px-6 py-3 font-medium">Назначение</th>
                    <th className="px-6 py-3 font-medium">Учтённое ограничение MV3</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  <tr>
                    <td className="px-6 py-3.5 font-mono text-slate-900 dark:text-slate-100">
                      storage
                    </td>
                    <td className="px-6 py-3.5">Настройки кнопки, темы и сжатия WebP</td>
                    <td className="px-6 py-3.5">
                      Тяжёлые изображения не хранятся в storage.local (лимит 10 МБ) — для них используется IndexedDB
                    </td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3.5 font-mono text-slate-900 dark:text-slate-100">
                      activeTab, tabs
                    </td>
                    <td className="px-6 py-3.5">Фиксация URL и заголовка текущей вкладки в Popup</td>
                    <td className="px-6 py-3.5">
                      Корректная обработка защищённых страниц chrome:// и about: без ошибок
                    </td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3.5 font-mono text-slate-900 dark:text-slate-100">
                      host_permissions: &lt;all_urls&gt;
                    </td>
                    <td className="px-6 py-3.5">Всплывающая мини-кнопка на любом сайте</td>
                    <td className="px-6 py-3.5">
                      Изоляция в Shadow DOM; запись в IndexedDB идёт через Background Hub, а не из origin сайта
                    </td>
                  </tr>
                  <tr>
                    <td className="px-6 py-3.5 font-mono text-slate-900 dark:text-slate-100">
                      Событие paste (Ctrl+V)
                    </td>
                    <td className="px-6 py-3.5">Вставка скриншотов из буфера обмена</td>
                    <td className="px-6 py-3.5">
                      Право clipboardRead не запрашивается — упрощает модерацию в Chrome Web Store и AMO
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Manifest Inspector */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setManifestTab('chrome')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    manifestTab === 'chrome'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  manifest.json (Chrome)
                </button>
                <button
                  type="button"
                  onClick={() => setManifestTab('firefox')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    manifestTab === 'firefox'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  manifest.json (Firefox)
                </button>
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(manifestText);
                    setCopiedManifest(true);
                    setTimeout(() => setCopiedManifest(false), 1500);
                  } catch {
                    onNotify('Не удалось скопировать manifest.json', 'error');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {copiedManifest ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Скопировано
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Копировать JSON
                  </>
                )}
              </button>
            </div>

            <pre className="overflow-x-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-200">
              <code>{manifestText}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
