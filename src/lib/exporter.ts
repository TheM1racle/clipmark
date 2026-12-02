import type { ExportBundle, ExportedScreenshot, Note } from '../types/clipmark';
import { getScreenshotsForNote } from './db';
import { blobToDataUrl } from './imagePipeline';

export function formatRuDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportNotesToJson(notes: Note[]): Promise<void> {
  const screenshots: ExportedScreenshot[] = [];

  for (const note of notes) {
    const records = await getScreenshotsForNote(note.id);
    for (const rec of records) {
      const dataUrl = await blobToDataUrl(rec.blob);
      screenshots.push({
        id: rec.id,
        noteId: rec.noteId,
        mimeType: rec.mimeType,
        width: rec.width,
        height: rec.height,
        sizeBytes: rec.sizeBytes,
        originalSizeBytes: rec.originalSizeBytes,
        createdAt: rec.createdAt,
        dataUrl,
      });
    }
  }

  const bundle: ExportBundle = {
    app: 'ClipMark',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    notes,
    screenshots,
  };

  const jsonBlob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(jsonBlob, `clipmark-backup-${stamp}.json`);
}

export async function exportNotesToMarkdown(notes: Note[]): Promise<void> {
  const chunks: string[] = [
    '# ClipMark — Экспорт заметок',
    '',
    `Дата экспорта: ${formatRuDateTime(new Date().toISOString())} · Заметок: ${notes.length}`,
    '',
    '---',
    '',
  ];

  for (const note of notes) {
    const title = note.pageTitle || note.domain;
    chunks.push(`## ${title}`);
    chunks.push('');
    const sourceLink = note.url ? `[${note.domain}](${note.url})` : note.domain;
    chunks.push(`Источник: ${sourceLink} · ${formatRuDateTime(note.createdAt)}`);
    chunks.push('');

    if (note.text) {
      const quoted = note.text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      chunks.push(quoted);
      chunks.push('');
    }

    if (note.comment) {
      chunks.push(`**Комментарий:** ${note.comment}`);
      chunks.push('');
    }

    const shots = await getScreenshotsForNote(note.id);
    if (shots.length > 0) {
      for (let i = 0; i < shots.length; i += 1) {
        const shot = shots[i];
        const dataUrl = await blobToDataUrl(shot.blob);
        chunks.push(`![Скриншот ${i + 1} (${shot.width}×${shot.height})](${dataUrl})`);
        chunks.push('');
      }
    }

    chunks.push('---');
    chunks.push('');
  }

  const mdBlob = new Blob([chunks.join('\n')], {
    type: 'text/markdown;charset=utf-8',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(mdBlob, `clipmark-notes-${stamp}.md`);
}

export function parseAndValidateImportJson(rawText: string): ExportBundle {
  const parsed = JSON.parse(rawText) as Partial<ExportBundle>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.notes)) {
    throw new Error('Неверный формат файла: отсутствует массив заметок');
  }

  const validNotes: Note[] = parsed.notes
    .filter((item): item is Note => Boolean(item && typeof item.id === 'string'))
    .map((item) => ({
      id: item.id,
      text: typeof item.text === 'string' ? item.text : '',
      comment: typeof item.comment === 'string' ? item.comment : '',
      url: typeof item.url === 'string' ? item.url : '',
      domain: typeof item.domain === 'string' ? item.domain : '',
      pageTitle: typeof item.pageTitle === 'string' ? item.pageTitle : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
      favorite: Boolean(item.favorite),
      screenshotIds: Array.isArray(item.screenshotIds) ? item.screenshotIds : [],
    }));

  const validShots: ExportedScreenshot[] = Array.isArray(parsed.screenshots)
    ? parsed.screenshots.filter(
        (s): s is ExportedScreenshot =>
          Boolean(s && typeof s.id === 'string' && typeof s.noteId === 'string' && typeof s.dataUrl === 'string')
      )
    : [];

  return {
    app: 'ClipMark',
    schemaVersion: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    notes: validNotes,
    screenshots: validShots,
  };
}
