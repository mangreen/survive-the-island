import { describe, expect, it } from 'vitest';
import { fullscreenSupported, isFullscreen, setFullscreen } from './fullscreen';

/** 只有用到的部分：假的 document */
function fake(options: { enabled?: boolean; webkit?: boolean; reject?: boolean } = {}) {
  const calls: string[] = [];
  let current: Element | null = null;
  const root = {
    requestFullscreen: options.webkit
      ? undefined
      : async () => {
          calls.push('enter');
          if (options.reject) throw new Error('denied');
          current = root as unknown as Element;
        },
    webkitRequestFullscreen: async () => {
      calls.push('enter-webkit');
      current = root as unknown as Element;
    },
  };
  const source = {
    fullscreenEnabled: options.webkit ? undefined : (options.enabled ?? true),
    webkitFullscreenEnabled: options.webkit ? true : undefined,
    get fullscreenElement() {
      return options.webkit ? undefined : current;
    },
    get webkitFullscreenElement() {
      return options.webkit ? current : undefined;
    },
    documentElement: root,
    exitFullscreen: options.webkit
      ? undefined
      : async () => {
          calls.push('exit');
          current = null;
        },
    webkitExitFullscreen: async () => {
      calls.push('exit-webkit');
      current = null;
    },
  };
  return { source: source as unknown as Document, calls };
}

describe('全螢幕', () => {
  it('瀏覽器不支援（例如 iPhone）就判定不支援，點了也不做事', async () => {
    const { source, calls } = fake({ enabled: false });
    expect(fullscreenSupported(source)).toBe(false);
    await setFullscreen(true, source);
    expect(calls).toEqual([]);
    expect(fullscreenSupported(null)).toBe(false);
  });

  it('進入、離開；已經是那個狀態就不重複呼叫', async () => {
    const { source, calls } = fake();
    expect(isFullscreen(source)).toBe(false);
    await setFullscreen(true, source);
    await setFullscreen(true, source);
    expect(isFullscreen(source)).toBe(true);
    await setFullscreen(false, source);
    await setFullscreen(false, source);
    expect(isFullscreen(source)).toBe(false);
    expect(calls).toEqual(['enter', 'exit']);
  });

  it('只有 webkit 前綴的瀏覽器也能用', async () => {
    const { source, calls } = fake({ webkit: true });
    expect(fullscreenSupported(source)).toBe(true);
    await setFullscreen(true, source);
    expect(isFullscreen(source)).toBe(true);
    await setFullscreen(false, source);
    expect(calls).toEqual(['enter-webkit', 'exit-webkit']);
  });

  it('瀏覽器拒絕時不丟錯、維持原狀', async () => {
    const { source } = fake({ reject: true });
    await expect(setFullscreen(true, source)).resolves.toBeUndefined();
    expect(isFullscreen(source)).toBe(false);
  });
});
