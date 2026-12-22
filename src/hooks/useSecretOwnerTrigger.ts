import {useCallback, useEffect, useRef} from 'react';

const REQUIRED_TAPS = 5;
const RESET_WINDOW_MS = 2500;

export function useSecretOwnerTrigger(onTrigger: () => void) {
  const countRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return useCallback(() => {
    countRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    if (countRef.current >= REQUIRED_TAPS) {
      countRef.current = 0;
      timerRef.current = null;
      onTriggerRef.current();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      countRef.current = 0;
      timerRef.current = null;
    }, RESET_WINDOW_MS);
  }, []);
}
