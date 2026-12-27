import { useCallback, useEffect, useState } from 'react';
import { UserPreferences } from '../types/conversion';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from '../utils/storage';

export function usePreferences() {
  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences({ ...DEFAULT_PREFERENCES });
  }, []);

  return { preferences, updatePreferences, resetPreferences };
}
