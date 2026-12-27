import { useCallback, useEffect, useState } from 'react';
import { HistoryEntry } from '../types/conversion';
import { clearHistoryStorage, loadHistory, saveHistory } from '../utils/storage';
import { createId } from '../utils/fileUtils';

export function useConversionHistory(limit = 100) {
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  useEffect(() => {
    saveHistory(history, limit);
  }, [history, limit]);

  const addHistoryEntry = useCallback(
    (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => {
      const next: HistoryEntry = {
        ...entry,
        id: createId('hist'),
        convertedAt: Date.now(),
      };
      setHistory((prev) => [next, ...prev].slice(0, limit));
      return next;
    },
    [limit]
  );

  const removeHistoryEntry = useCallback((id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    clearHistoryStorage();
  }, []);

  return { history, addHistoryEntry, removeHistoryEntry, clearHistory };
}
