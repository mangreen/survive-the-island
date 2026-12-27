/** 全螢幕：把整個網頁（不是只有畫布）撐滿，聊天、選單、按鈕都還在。只有使用者點了才會進去。 */
import { useSyncExternalStore } from 'react';

/** 舊版 Safari 只有 webkit 前綴；iPhone 的 Safari 兩個都沒有，沒有就不顯示開關 */
interface FullscreenDocument extends Document {
  readonly webkitFullscreenEnabled?: boolean;
  readonly webkitFullscreenElement?: Element | null;
  readonly webkitExitFullscreen?: () => Promise<void> | void;
}
interface FullscreenElement extends HTMLElement {
  readonly webkitRequestFullscreen?: () => Promise<void> | void;
}

const doc = (): FullscreenDocument | null =>
  typeof document === 'undefined' ? null : (document as FullscreenDocument);

export function fullscreenSupported(source: FullscreenDocument | null = doc()): boolean {
  if (!source) return false;
  return source.fullscreenEnabled === true || source.webkitFullscreenEnabled === true;
}

export function isFullscreen(source: FullscreenDocument | null = doc()): boolean {
  if (!source) return false;
  return (source.fullscreenElement ?? source.webkitFullscreenElement ?? null) !== null;
}

/** 進入或離開；瀏覽器拒絕（沒有使用者動作、被政策擋）就維持原狀，不丟錯 */
export async function setFullscreen(
  on: boolean,
  source: FullscreenDocument | null = doc(),
): Promise<void> {
  if (!source || !fullscreenSupported(source) || isFullscreen(source) === on) return;
  try {
    if (on) {
      const root = source.documentElement as FullscreenElement;
      await (root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.());
    } else {
      await (source.exitFullscreen?.() ?? source.webkitExitFullscreen?.());
    }
  } catch {
    // 使用者在瀏覽器那邊拒絕，沒有什麼要補救的
  }
}

const subscribe = (notify: () => void) => {
  const source = doc();
  if (!source) return () => undefined;
  // 按 Esc 或瀏覽器自己的鈕離開，也要同步到開關
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
    source.addEventListener(type, notify);
  }
  return () => {
    for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
      source.removeEventListener(type, notify);
    }
  };
};

export const useFullscreen = (): boolean => useSyncExternalStore(subscribe, () => isFullscreen());
