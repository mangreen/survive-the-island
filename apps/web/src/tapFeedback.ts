/** 按鈕的點擊回饋：手指或滑鼠一按下去就彈一下，輕點也看得到，不用等動作做完才知道有沒有按到 */
const TAPPED = 'tapped';

interface Pressable {
  closest(selector: string): Pressable | null;
  readonly disabled?: boolean;
  readonly classList: { add(name: string): void; remove(name: string): void };
  readonly offsetWidth?: number;
}

/** 事件目標往上找最近的、能按的按鈕 */
export function pressedButton<T extends Pressable>(target: T | null): T | null {
  const button = target?.closest('button') as T | null | undefined;
  return button && !button.disabled ? button : null;
}

export function installTapFeedback(doc: Document = document): () => void {
  const onDown = (event: PointerEvent) => {
    const button = pressedButton(
      event.target as unknown as Pressable | null,
    ) as unknown as HTMLButtonElement | null;
    if (!button) return;
    // 連按時動畫要重頭來過
    button.classList.remove(TAPPED);
    void button.offsetWidth;
    button.classList.add(TAPPED);
    // 手機上再給一下很輕的震動（不支援的瀏覽器會略過）
    if (event.pointerType === 'touch') navigator.vibrate?.(8);
  };
  const onEnd = (event: AnimationEvent) => {
    if (event.animationName === 'tap-pop') (event.target as Element).classList.remove(TAPPED);
  };
  doc.addEventListener('pointerdown', onDown, { capture: true });
  doc.addEventListener('animationend', onEnd, { capture: true });
  return () => {
    doc.removeEventListener('pointerdown', onDown, { capture: true });
    doc.removeEventListener('animationend', onEnd, { capture: true });
  };
}
