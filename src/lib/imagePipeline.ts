export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  originalSizeBytes: number;
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось декодировать изображение'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((result) => resolve(result), mimeType, quality);
  });
}

export async function compressImageToWebP(
  inputBlob: Blob,
  quality = 0.82,
  maxWidth = 1920
): Promise<CompressedImageResult> {
  const originalSizeBytes = inputBlob.size;

  let sourceWidth = 0;
  let sourceHeight = 0;
  let drawSource: CanvasImageSource;
  let cleanup: (() => void) | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(inputBlob);
      sourceWidth = bitmap.width;
      sourceHeight = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } catch {
      const img = await loadImageElement(inputBlob);
      sourceWidth = img.naturalWidth || img.width;
      sourceHeight = img.naturalHeight || img.height;
      drawSource = img;
    }
  } else {
    const img = await loadImageElement(inputBlob);
    sourceWidth = img.naturalWidth || img.width;
    sourceHeight = img.naturalHeight || img.height;
    drawSource = img;
  }

  const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1;
  const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
  const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cleanup?.();
    throw new Error('Контекст Canvas недоступен для сжатия изображения');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);
  cleanup?.();

  let compressed = await canvasToBlob(canvas, 'image/webp', quality);
  if (!compressed || compressed.type !== 'image/webp') {
    compressed = await canvasToBlob(canvas, 'image/jpeg', quality);
  }

  const finalBlob = compressed ?? inputBlob;
  return {
    blob: finalBlob,
    mimeType: finalBlob.type || 'image/webp',
    width: targetWidth,
    height: targetHeight,
    sizeBytes: finalBlob.size,
    originalSizeBytes,
  };
}

export function extractImagesFromClipboardEvent(event: ClipboardEvent): File[] {
  const items = event.clipboardData?.items;
  if (!items) return [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Ошибка чтения бинарных данных изображения'));
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} КБ`;
  return `${(kb / 1024).toFixed(2)} МБ`;
}

export async function createDemoScreenshotBlob(
  heading: string,
  domain: string,
  lines: string[]
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas недоступен');
  }

  // Crisp light architectural viewport screenshot
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top browser chrome strip
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, 64);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, 63, canvas.width, 1);

  // Address bar
  ctx.fillStyle = '#F1F5F9';
  ctx.beginPath();
  ctx.roundRect(140, 16, 680, 32, 8);
  ctx.fill();

  ctx.fillStyle = '#475569';
  ctx.font = '500 15px monospace';
  ctx.fillText(`https://${domain}`, 160, 37);

  // Main article surface
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(96, 104, 1088, 560, 12);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subtle diagram header
  ctx.fillStyle = '#64748B';
  ctx.font = '500 16px sans-serif';
  ctx.fillText(domain, 144, 158);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 34px sans-serif';
  ctx.fillText(heading.slice(0, 56), 144, 212);

  // Highlighted quote band
  ctx.fillStyle = '#EFF6FF';
  ctx.beginPath();
  ctx.roundRect(144, 248, 992, 112, 8);
  ctx.fill();
  ctx.strokeStyle = '#BFDBFE';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#1E3A8A';
  ctx.font = '500 21px sans-serif';
  lines.slice(0, 2).forEach((line, idx) => {
    ctx.fillText(line.slice(0, 80), 172, 294 + idx * 36);
  });

  // Clean architectural blocks below
  const blocks = [
    { x: 144, label: 'Content Script', sub: 'Shadow DOM · выделение' },
    { x: 492, label: 'Background Hub', sub: 'MV3 Worker / Event Page' },
    { x: 840, label: 'IndexedDB', sub: 'notes + WebP screenshots' },
  ];

  blocks.forEach((b, i) => {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(b.x, 408, 296, 136, 10);
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 22px sans-serif';
    ctx.fillText(b.label, b.x + 24, 464);

    ctx.fillStyle = '#475569';
    ctx.font = '400 16px monospace';
    ctx.fillText(b.sub, b.x + 24, 502);

    if (i < blocks.length - 1) {
      ctx.strokeStyle = '#1D4ED8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(b.x + 304, 476);
      ctx.lineTo(b.x + 340, 476);
      ctx.stroke();
    }
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 14px monospace';
  ctx.fillText(`ClipMark WebP Snapshot · ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`, 144, 620);

  const pngBlob = await canvasToBlob(canvas, 'image/png', 1);
  if (!pngBlob) {
    throw new Error('Не удалось создать изображение');
  }
  return pngBlob;
}
