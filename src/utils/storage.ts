import { HistoryEntry, UserPreferences } from '../types/conversion';

const PREFS_KEY = 'convertly_preferences_v1';
const HISTORY_KEY = 'convertly_history_v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultImageFormat: 'webp',
  defaultImageQuality: 85,
  defaultPdfImageFormat: 'png',
  autoDownloadSingle: false,
  preserveFilenames: true,
  historyLimit: 100,
  customBackendUrl: '',
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      defaultImageQuality:
        typeof parsed.defaultImageQuality === 'number'
          ? Math.min(100, Math.max(10, parsed.defaultImageQuality))
          : DEFAULT_PREFERENCES.defaultImageQuality,
      historyLimit:
        typeof parsed.historyLimit === 'number'
          ? Math.min(500, Math.max(10, parsed.historyLimit))
          : DEFAULT_PREFERENCES.historyLimit,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(entries: HistoryEntry[], limit = 100): void {
  try {
    const trimmed = entries.slice(0, limit);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearHistoryStorage(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore errors
  }
}
