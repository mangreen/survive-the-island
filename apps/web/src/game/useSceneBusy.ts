/** 場景裡的演出還在跑，就先不開放操作：計時器算的長度和實際畫面可能差一點（掉格、重排要時間） */
import { useEffect, useState } from 'react';
import type { BoardScene } from '../scene/boardScene';

/** 演出不可能比這更久；超過就當壞了，不要把玩家卡住 */
export const SCENE_BUSY_LIMIT = 9000;

export function useSceneBusy(scene: BoardScene | null): boolean {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!scene) return;
    let guard: ReturnType<typeof setTimeout> | undefined;
    const listen = (now: boolean) => {
      clearTimeout(guard);
      setBusy(now);
      if (now) guard = setTimeout(() => setBusy(false), SCENE_BUSY_LIMIT);
    };
    const stop = scene.onBusy(listen);
    return () => {
      stop();
      clearTimeout(guard);
      setBusy(false);
    };
  }, [scene]);
  return busy;
}
