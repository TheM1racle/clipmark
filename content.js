/* ClipMark Content Script — Shadow DOM Highlight Action */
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
        result
          .then((data) => {
            const cfg = data && data[SETTINGS_KEY];
            if (cfg && typeof cfg.floatingButtonEnabled === 'boolean') {
              enabled = cfg.floatingButtonEnabled;
            }
          })
          .catch(() => {});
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
    style.textContent = `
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
      .cm-btn.visible { opacity: 1; transform: translateY(0); }
      .cm-btn:hover { background: #1D4ED8; }
      .cm-btn.saved { background: #16A34A; border-color: #15803D; }
      .cm-icon { width: 14px; height: 14px; flex-shrink: 0; }
    `;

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
