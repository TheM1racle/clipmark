import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ClipboardPaste,
  ExternalLink,
  Globe,
  Lock,
  X,
} from 'lucide-react';
import type { ExtensionSettings, Note } from '../types/clipmark';
import {
  addScreenshotToNote,
  createNote,
  extractDomain,
  isProtectedBrowserUrl,
} from '../lib/db';
import {
  createDemoScreenshotBlob,
  extractImagesFromClipboardEvent,
  formatBytes,
} from '../lib/imagePipeline';
import { formatRuDateTime } from '../lib/exporter';

interface SandboxPage {
  id: string;
  url: string;
  title: string;
  heading: string;
  subtitle: string;
  paragraphs: string[];
  protectedPage?: boolean;
}

const SANDBOX_PAGES: SandboxPage[] = [
  {
    id: 'mdn',
    url: 'https://developer.mozilla.org/ru/docs/Mozilla/Add-ons/WebExtensions/Manifest_v3',
    title: 'Архитектура Manifest V3 — MDN Web Docs',
    heading: 'Кроссбраузерные расширения в Manifest V3',
    subtitle: 'Выделите любой фрагмент текста ниже, чтобы проверить всплывающую кнопку ClipMark',
    paragraphs: [
      'В Manifest V3 фоновые процессы стали событийными: Chrome использует Service Worker, который автоматически выгружается из памяти после простоя, тогда как Firefox MV3 поддерживает Event Pages через поле background.scripts и требует идентификатор дополнения в browser_specific_settings.gecko.',
      'Контент-скрипты выполняются в изолированной среде JavaScript, но разделяют DOM и origin открытого сайта. Поэтому прямая запись из Content Script в IndexedDB сохранила бы заметки внутри базы конкретного домена, сделав их недоступными в общем хранилище расширения.',
      'Надёжное архитектурное решение — передавать выделенный фрагмент через runtime.sendMessage в Background Hub, который работает в собственном origin расширения и записывает заметку в единый IndexedDB, синхронизируя открытые окна через BroadcastChannel.',
    ],
  },
  {
    id: 'habr',
    url: 'https://habr.com/ru/articles/shadow-dom-isolation-extensions/',
    title: 'Изоляция виджетов расширений через Shadow DOM — Хабр',
    heading: 'Почему всплывающие кнопки расширений изолируют в Shadow DOM',
    subtitle: 'Практические заметки по защите UI-элементов на сторонних сайтах',
    paragraphs: [
      'Когда расширение встраивает кнопку сохранения поверх произвольного веб-сайта, обычные CSS-классы почти неизбежно конфликтуют с глобальными стилями страницы, сбросами Tailwind или агрессивными правилами !important.',
      'Монтирование мини-кнопки внутри ShadowRoot с правилом :host { all: initial } полностью отсекает наследование стилей сайта и гарантирует одинаковую читаемость кнопки на тёмных документациях, новостных порталах и сложных SPA-приложениях.',
      'Не менее важна обработка события mousedown с вызовом preventDefault(): без него клик по всплывающей кнопке снимает текстовое выделение до того, как обработчик успеет зафиксировать цитату и отправить её в хранилище.',
    ],
  },
  {
    id: 'webdev',
    url: 'https://web.dev/articles/choose-the-right-image-format',
    title: 'Оптимизация изображений и сжатие WebP — web.dev',
    heading: 'Хранение скриншотов в браузере без переполнения памяти',
    subtitle: 'Сравнение PNG из буфера обмена и сжатого WebP в IndexedDB',
    paragraphs: [
      'Стандартный скриншот экрана с Retina-дисплея в буфере обмена обычно хранится как несжатый PNG весом от 800 КБ до 3 МБ. В хранилище chrome.storage.local лимит составляет около 10 МБ, поэтому десяток таких снимков мгновенно исчерпает квоту.',
      'Перекодирование изображения при вставке по Ctrl+V через Canvas API в формат WebP с ограничением максимальной ширины до 1920 пикселей уменьшает объём файла в 4–8 раз при сохранении чёткости интерфейсного текста.',
      'Хранение бинарных Blob-объектов в отдельном object store IndexedDB позволяет мгновенно загружать список текстовых заметок без декодирования изображений до момента открытия конкретной карточки.',
    ],
  },
  {
    id: 'chrome-internal',
    url: 'chrome://extensions',
    title: 'Расширения — Системная страница Chrome',
    heading: 'Служебная страница браузера (chrome://extensions)',
    subtitle: 'Демонстрация ограничения Manifest V3 на защищённых системных URL',
    paragraphs: [
      'На системных страницах chrome://, about:, edge:// и в магазинах расширений браузер жёстко запрещает запуск Content Script. Всплывающая кнопка выделения здесь не отображается — это встроенное требование безопасности Manifest V3.',
      'При этом вы по-прежнему можете открыть Popup справа, увидеть предупреждение о защищённой странице, создать заметку вручную и вставить скриншот через Ctrl+V.',
    ],
    protectedPage: true,
  },
];

interface SandboxViewProps {
  notes: Note[];
  settings: ExtensionSettings;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
  onOpenDashboard: () => void;
}

export function SandboxView({
  notes,
  settings,
  onNotify,
  onOpenDashboard,
}: SandboxViewProps) {
  const [activePageId, setActivePageId] = useState<string>(SANDBOX_PAGES[0].id);
  const activePage = SANDBOX_PAGES.find((p) => p.id === activePageId) ?? SANDBOX_PAGES[0];
  const isProtected = isProtectedBrowserUrl(activePage.url);

  // Real Shadow DOM floating button container inside the sandbox article
  const articleRef = useRef<HTMLDivElement>(null);
  const shadowHostRef = useRef<HTMLDivElement>(null);
  const shadowBtnRef = useRef<HTMLButtonElement | null>(null);
  const shadowLabelRef = useRef<HTMLSpanElement | null>(null);
  const selectedTextRef = useRef<string>('');
  const hideTimerRef = useRef<number | null>(null);
  const activePageRef = useRef<SandboxPage>(activePage);
  const settingsRef = useRef<ExtensionSettings>(settings);

  activePageRef.current = activePage;
  settingsRef.current = settings;

  // Popup state
  const [popupText, setPopupText] = useState('');
  const [popupSaving, setPopupSaving] = useState(false);
  const [pendingShots, setPendingShots] = useState<{ blob: Blob; previewUrl: string }[]>([]);

  // Mount real Shadow DOM overlay for the sandbox article
  useEffect(() => {
    const host = shadowHostRef.current;
    if (!host) return;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .cm-btn {
        pointer-events: auto;
        position: fixed;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 8px 13px;
        border: 1px solid rgba(15, 23, 42, 0.16);
        border-radius: 8px;
        background: #0F172A;
        color: #FFFFFF;
        font-family: "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif;
        font-size: 13px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.24);
        opacity: 0;
        transform: translateY(4px);
        transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 140ms cubic-bezier(0.16, 1, 0.3, 1), background-color 140ms ease;
      }
      .cm-btn.visible { opacity: 1; transform: translateY(0); }
      .cm-btn:hover { background: #1D4ED8; }
      .cm-btn.saved { background: #16A34A; border-color: #15803D; }
      .cm-icon { width: 14px; height: 14px; flex-shrink: 0; }
    `;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-btn';
    btn.style.display = 'none';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('class', 'cm-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z');
    svg.appendChild(path);

    const label = document.createElement('span');
    label.textContent = 'Сохранить';

    btn.appendChild(svg);
    btn.appendChild(label);

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = selectedTextRef.current;
      if (!text) return;

      const page = activePageRef.current;
      try {
        await createNote({
          text,
          comment: '',
          url: page.url,
          pageTitle: page.title,
        });
        btn.classList.add('saved');
        label.textContent = 'Сохранено';
        onNotify(`Выделение сохранено (${extractDomain(page.url)})`, 'success');
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(() => {
          btn.classList.remove('visible', 'saved');
          btn.style.display = 'none';
          selectedTextRef.current = '';
          window.getSelection()?.removeAllRanges();
        }, 1100);
      } catch {
        onNotify('Ошибка сохранения выделения', 'error');
      }
    });

    shadow.appendChild(style);
    shadow.appendChild(btn);
    shadowBtnRef.current = btn;
    shadowLabelRef.current = label;

    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [onNotify]);

  // Selection detection inside the simulated web page
  useEffect(() => {
    const hideBtn = () => {
      const btn = shadowBtnRef.current;
      if (!btn) return;
      btn.classList.remove('visible', 'saved');
      btn.style.display = 'none';
      selectedTextRef.current = '';
    };

    const handleSelection = () => {
      if (!settingsRef.current.floatingButtonEnabled || activePageRef.current.protectedPage) {
        hideBtn();
        return;
      }

      const container = articleRef.current;
      const btn = shadowBtnRef.current;
      const label = shadowLabelRef.current;
      if (!container || !btn || !label) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        hideBtn();
        return;
      }

      const anchorInside = sel.anchorNode && container.contains(sel.anchorNode);
      const focusInside = sel.focusNode && container.contains(sel.focusNode);
      if (!anchorInside || !focusInside) {
        hideBtn();
        return;
      }

      const text = sel.toString().trim();
      if (text.length < 2) {
        hideBtn();
        return;
      }

      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        hideBtn();
        return;
      }

      selectedTextRef.current = text;
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);

      btn.classList.remove('saved');
      label.textContent = 'Сохранить';
      btn.style.display = 'inline-flex';

      const btnWidth = 124;
      const btnHeight = 36;
      const margin = 12;

      let left = rect.left + rect.width / 2 - btnWidth / 2;
      left = Math.max(margin, Math.min(window.innerWidth - btnWidth - margin, left));

      let top = rect.top - btnHeight - 8;
      if (top < margin) {
        top = Math.min(window.innerHeight - btnHeight - margin, rect.bottom + 8);
      }

      btn.style.left = `${Math.round(left)}px`;
      btn.style.top = `${Math.round(top)}px`;
      requestAnimationFrame(() => btn.classList.add('visible'));
    };

    const onMouseUp = () => window.setTimeout(handleSelection, 60);
    const onMouseDown = (e: MouseEvent) => {
      if (shadowHostRef.current && e.target === shadowHostRef.current) return;
      hideBtn();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideBtn();
      else if (e.shiftKey) window.setTimeout(handleSelection, 60);
    };

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('scroll', hideBtn, { passive: true, capture: true });

    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('scroll', hideBtn, true);
    };
  }, []);

  // Global Ctrl+V listener for the live Popup panel
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const files = extractImagesFromClipboardEvent(event);
      if (files.length === 0) return;
      event.preventDefault();
      const added = files.map((file) => ({
        blob: file,
        previewUrl: URL.createObjectURL(file),
      }));
      setPendingShots((prev) => [...prev, ...added]);
      onNotify('Скриншот из буфера обмена прикреплён к Popup', 'info');
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [onNotify]);

  // Cleanup pending previews on unmount
  useEffect(() => {
    return () => {
      pendingShots.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    };
  }, []);

  const handlePopupSave = async () => {
    if (!popupText.trim() && pendingShots.length === 0) {
      onNotify('Введите текст заметки или вставьте скриншот (Ctrl+V)', 'info');
      return;
    }
    setPopupSaving(true);
    try {
      const note = await createNote({
        text: popupText,
        comment: '',
        url: activePage.url,
        pageTitle: activePage.title,
      });

      for (const shot of pendingShots) {
        const rec = await addScreenshotToNote(note.id, shot.blob, {
          quality: settings.webpQuality,
          maxWidth: settings.maxImageWidth,
        });
        URL.revokeObjectURL(shot.previewUrl);
        onNotify(`Скриншот сжат в WebP (${formatBytes(rec.sizeBytes)})`, 'success');
      }

      setPopupText('');
      setPendingShots([]);
      if (pendingShots.length === 0) {
        onNotify('Быстрая заметка сохранена из Popup', 'success');
      }
    } catch {
      onNotify('Не удалось сохранить заметку из Popup', 'error');
    } finally {
      setPopupSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* Real Shadow DOM host for the floating highlight button */}
      <div
        ref={shadowHostRef}
        className="pointer-events-none fixed top-0 left-0 z-50"
      />

      {/* Contextual Top Bar */}
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            Песочница MV3
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Выделение на сайте и живой Popup
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenDashboard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Открыть хранилище ({notes.length})
        </button>
      </header>

      {/* Split Workspace: Simulated Browser Page + Real 380px Popup */}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto bg-slate-50 p-5 lg:flex-row lg:p-6 dark:bg-slate-950">
        {/* Simulated Browser Window */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Simulated Tabs & Address Bar */}
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center gap-1.5">
              {SANDBOX_PAGES.map((page) => {
                const active = page.id === activePage.id;
                return (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => setActivePageId(page.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700'
                        : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                    }`}
                  >
                    {page.protectedPage ? (
                      <Lock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <Globe className="h-3 w-3 text-slate-400" />
                    )}
                    {extractDomain(page.url)}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <span className="truncate">{activePage.url}</span>
            </div>
          </div>

          {/* Highlightable Article Body */}
          <div ref={articleRef} className="flex-1 overflow-y-auto p-6 sm:p-8">
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="space-y-2 border-b border-slate-100 pb-5 dark:border-slate-800">
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {extractDomain(activePage.url)} · интерактивная страница
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {activePage.heading}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {activePage.subtitle}
                </p>
              </div>

              {!settings.floatingButtonEnabled && !isProtected && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Всплывающая кнопка при выделении сейчас выключена в настройках. Включите её в
                  разделе «Настройки», чтобы проверить появление Shadow DOM кнопки.
                </div>
              )}

              {isProtected && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    На служебных URL (chrome://, about:) браузер блокирует Content Script.
                    Попробуйте выделить текст здесь — кнопка не появится, но Popup справа продолжит
                    корректно работать.
                  </span>
                </div>
              )}

              <div className="space-y-4 text-[15px] leading-7 text-slate-700 dark:text-slate-300">
                {activePage.paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Live Interactive Extension Popup (380px wide) */}
        <aside className="flex w-full shrink-0 flex-col lg:w-[380px]">
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="font-display text-xs font-semibold text-slate-700 dark:text-slate-300">
              Быстрый Popup расширения (380×520)
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              IndexedDB · синхронно
            </span>
          </div>

          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {/* Popup Top Bar */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  ClipMark
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap shrink-0"
              >
                Хранилище
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-3.5 p-4">
              {/* Active Tab Context */}
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                  {activePage.title}
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {extractDomain(activePage.url)}
                </div>
                {isProtected && (
                  <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] leading-snug text-amber-700 dark:border-slate-800 dark:text-amber-300">
                    Защищённая страница MV3: можно сохранить заметку вручную и вставить скриншот по
                    Ctrl+V.
                  </div>
                )}
              </div>

              {/* Quick Note + Ctrl+V Screenshot Composer */}
              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <textarea
                  rows={3}
                  value={popupText}
                  onChange={(e) => setPopupText(e.target.value)}
                  placeholder="Быстрая заметка к текущей странице или нажмите Ctrl+V для скриншота..."
                  className="w-full resize-none rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                />

                {pendingShots.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {pendingShots.map((shot, idx) => (
                      <div
                        key={shot.previewUrl}
                        className="relative overflow-hidden rounded border border-slate-200 dark:border-slate-700"
                      >
                        <img
                          src={shot.previewUrl}
                          alt="Скриншот для Popup"
                          className="h-12 w-16 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(shot.previewUrl);
                            setPendingShots((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="absolute top-0.5 right-0.5 rounded bg-slate-950/75 p-0.5 text-white hover:bg-red-600"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const demoBlob = await createDemoScreenshotBlob(
                        activePage.heading,
                        extractDomain(activePage.url),
                        [
                          activePage.paragraphs[0]?.slice(0, 74) ?? 'Снимок текущей вкладки',
                          'Сжат в WebP прямо из Popup расширения ClipMark.',
                        ]
                      );
                      setPendingShots((prev) => [
                        ...prev,
                        { blob: demoBlob, previewUrl: URL.createObjectURL(demoBlob) },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                  >
                    <ClipboardPaste className="h-3 w-3" />
                    Тест Ctrl+V
                  </button>

                  <button
                    type="button"
                    disabled={popupSaving}
                    onClick={() => void handlePopupSave()}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {popupSaving ? (
                      'Сжатие...'
                    ) : (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Сохранить
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Recent Notes Feed inside Popup */}
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span>Последние заметки</span>
                  <span className="font-mono text-[11px] tabular-nums">{notes.length}</span>
                </div>

                <div className="max-h-[220px] space-y-2 overflow-y-auto pr-0.5">
                  {notes.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                      Выделите текст слева — заметка мгновенно появится здесь.
                    </div>
                  ) : (
                    notes.slice(0, 5).map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={onOpenDashboard}
                        className="block w-full rounded-lg border border-slate-200 bg-white p-2.5 text-left transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-blue-800"
                      >
                        <p className="line-clamp-2 text-xs leading-snug text-slate-800 dark:text-slate-200">
                          {note.text || note.comment || 'Заметка со скриншотом'}
                        </p>
                        <div className="mt-1.5 truncate font-mono text-[10.5px] text-slate-500 tabular-nums dark:text-slate-400">
                          {note.domain} · {formatRuDateTime(note.createdAt)}
                          {note.screenshotIds.length > 0
                            ? ` · скринов: ${note.screenshotIds.length}`
                            : ''}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
