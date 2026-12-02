/* ClipMark Popup Controller */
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
      const shotsPart =
        note.screenshotIds && note.screenshotIds.length > 0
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
