import { useCallback, useRef, useState } from 'react';
import { ToastMessage } from '../types/conversion';
import { createId } from '../utils/fileUtils';

export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastMessage['type'], title: string, description?: string, durationMs = 3800) => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        timersRef.current.delete(id);
      }, durationMs);
      timersRef.current.set(id, timer);
      return id;
    },
    []
  );

  return { toasts, pushToast, dismissToast };
}
