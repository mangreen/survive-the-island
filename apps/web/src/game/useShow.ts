/** 追蹤目前這一步的演出：演到哪、能不能開始操作。 */
import { useEffect, useState } from 'react';
import { holdMillis, type Show } from './shows';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useShow(show: Show | null, step: number, fast: boolean) {
  // 演到一半切換快慢不影響這一段，場景裡的動畫長度也是開始時決定的
  const [timing, setTiming] = useState({ step, fast });
  if (timing.step !== step) setTiming({ step, fast });
  const hold = reducedMotion() ? 0 : holdMillis(show, timing.fast);

  const [revealed, setRevealed] = useState(step);
  useEffect(() => {
    const timer = setTimeout(() => setRevealed(step), hold);
    return () => clearTimeout(timer);
  }, [step, hold]);

  return { show, busy: hold > 0 && revealed !== step, fast: timing.fast };
}
