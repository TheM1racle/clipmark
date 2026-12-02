/* ClipMark Standalone Extension Dashboard */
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
    document.getElementById('count-shots').textContent = String(
      notes.filter((n) => n.screenshotIds && n.screenshotIds.length > 0).length
    );
    document.getElementById('count-fav').textContent = String(notes.filter((n) => n.favorite).length);

    document.querySelectorAll('.nav-btn[data-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filter.type);
    });

    const domainCounts = new Map();
    notes.forEach((n) => domainCounts.set(n.domain, (domainCounts.get(n.domain) || 0) + 1));
    domainsEl.innerHTML = '';
    Array.from(domainCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .forEach(([domain, count]) => {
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
      const shots =
        note.screenshotIds && note.screenshotIds.length > 0 ? ' · скриншотов: ' + note.screenshotIds.length : '';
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
    if (note.url && /^https?:\/\//i.test(note.url)) {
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
    const blob = new Blob(
      [
        JSON.stringify(
          {
            app: 'ClipMark',
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            notes: filtered,
            screenshots,
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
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
      if (n.text) lines.push('> ' + n.text.replace(/\n/g, '\n> '), '');
      if (n.comment) lines.push('**Комментарий:** ' + n.comment, '');
      lines.push('---', '');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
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
