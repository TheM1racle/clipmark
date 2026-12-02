export interface Note {
  id: string;
  text: string;
  comment: string;
  url: string;
  domain: string;
  pageTitle: string;
  createdAt: string;
  updatedAt: string;
  favorite: boolean;
  screenshotIds: string[];
}

export interface ScreenshotRecord {
  id: string;
  noteId: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  originalSizeBytes: number;
  createdAt: string;
}

export interface ScreenshotView extends ScreenshotRecord {
  objectUrl: string;
}

export interface ExtensionSettings {
  floatingButtonEnabled: boolean;
  theme: 'light' | 'dark';
  webpQuality: number;
  maxImageWidth: number;
}

export interface ExportedScreenshot {
  id: string;
  noteId: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  originalSizeBytes: number;
  createdAt: string;
  dataUrl: string;
}

export interface ExportBundle {
  app: 'ClipMark';
  schemaVersion: 1;
  exportedAt: string;
  notes: Note[];
  screenshots: ExportedScreenshot[];
}

export interface StorageStats {
  totalNotes: number;
  totalScreenshots: number;
  totalCompressedBytes: number;
  totalOriginalBytes: number;
}

export type AppMode = 'dashboard' | 'sandbox' | 'build';

export type SidebarFilter =
  | { type: 'all' }
  | { type: 'screenshots' }
  | { type: 'favorites' }
  | { type: 'domain'; domain: string };

export type SortOrder = 'newest' | 'oldest';
