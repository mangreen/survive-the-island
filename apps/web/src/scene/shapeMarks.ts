/** 頭頂形狀（色弱輔助）的設定：存在這台裝置的瀏覽器，預設開。 */
import { useSyncExternalStore } from 'react';
import { setMarksEnabled } from '../paper/playerShapes';
import type { BoardScene } from './boardScene';

const KEY = 'sti.marks';

export function loadMarks(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): boolean {
  try {
    const text = storage?.getItem(KEY);
    const raw: unknown = text ? JSON.parse(text) : null;
    const shapes = (raw as { shapes?: unknown } | null)?.shapes;
    return typeof shapes === 'boolean' ? shapes : true;
  } catch {
    return true;
  }
}

export function saveMarks(
  on: boolean,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ shapes: on }));
  } catch {
    /* 存不了就算了 */
  }
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

let shapes = loadMarks();
// 場景建立之前就先定好，人物一開始就是對的外形
setMarksEnabled(shapes);
let scene: BoardScene | null = null;
const listeners = new Set<() => void>();

export const marks = {
  get: () => shapes,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** 場景準備好了：之後設定一變就重建人物外形 */
  attach(next: BoardScene | null) {
    scene = next;
  },
  set(on: boolean) {
    shapes = on;
    saveMarks(on);
    scene?.setShapeMarks(on);
    for (const listener of listeners) listener();
  },
};

export const useMarks = (): boolean => useSyncExternalStore(marks.subscribe, marks.get);
