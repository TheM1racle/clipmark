import type { ExtensionSettings } from '../types/clipmark';

const SETTINGS_KEY = 'clipmark_settings_v1';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  floatingButtonEnabled: true,
  theme: 'light',
  webpQuality: 0.82,
  maxImageWidth: 1920,
};

interface ExtensionStorageApi {
  storage?: {
    local?: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>> | void;
      set: (items: Record<string, unknown>) => Promise<void> | void;
    };
  };
}

function getExtensionStorage() {
  const api = (globalThis as unknown as { browser?: ExtensionStorageApi; chrome?: ExtensionStorageApi }).browser
    ?? (globalThis as unknown as { chrome?: ExtensionStorageApi }).chrome;
  return api?.storage?.local;
}

export async function loadSettings(): Promise<ExtensionSettings> {
  try {
    const extStorage = getExtensionStorage();
    if (extStorage) {
      const result = await extStorage.get(SETTINGS_KEY);
      const saved = (result as Record<string, unknown> | undefined)?.[SETTINGS_KEY];
      if (saved && typeof saved === 'object') {
        return { ...DEFAULT_SETTINGS, ...(saved as Partial<ExtensionSettings>) };
      }
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ExtensionSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    // Ignore parse error
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(next: ExtensionSettings): Promise<void> {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }

  try {
    const extStorage = getExtensionStorage();
    if (extStorage) {
      await extStorage.set({ [SETTINGS_KEY]: next });
    }
  } catch {
    // Ignore when not in extension context
  }
}

export function applyThemeToDocument(theme: 'light' | 'dark'): void {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
