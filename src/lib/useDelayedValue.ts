import { useEffect, useRef, useState } from 'react';

/**
 * Shows each new value only after `delayMs`, so live data on the watch page stays in step with a delayed
 * broadcast (anti stream-sniping). The first value shows at once. With no delay, values pass straight through.
 */
export function useDelayedValue<T>(value: T, delayMs: number, same: (a: T, b: T) => boolean = Object.is): T {
  const [shown, setShown] = useState(value);
  const last = useRef(value);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (same(last.current, value)) return;
    last.current = value;
    if (delayMs <= 0) { setShown(value); return; }
    const timer = window.setTimeout(() => {
      timers.current = timers.current.filter(id => id !== timer);
      setShown(value);
    }, delayMs);
    timers.current.push(timer);
  }, [value, delayMs, same]);

  // Turning the delay off catches up immediately.
  useEffect(() => {
    if (delayMs > 0) return;
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current = [];
    setShown(last.current);
  }, [delayMs]);

  useEffect(() => () => timers.current.forEach(id => window.clearTimeout(id)), []);
  return shown;
}
