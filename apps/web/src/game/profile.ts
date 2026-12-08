/**
 * 暱稱：玩家在開局或加入畫面輸入，連線時附在打招呼裡；房主檢查後放進名單，大家在遊戲中看到的就是這份。
 * 從網路來的內容一律不信任，所以長度、字元都在這裡限制（React 會跳脫文字，這裡不是為了防 XSS，
 * 而是不讓人用超長、不可見字元或換行把名單弄亂）。
 */
export const NAME_MAX = 8;

/** 整理成可以顯示的暱稱；不是字串或整理後是空的就回傳 null */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = [...raw.normalize('NFKC')]
    // 控制字元、零寬字元、方向控制字元全部拿掉；空白（含換行）折成一個半形空格
    .map((ch) => (/\s/u.test(ch) ? ' ' : ch))
    .filter((ch) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch))
    .join('')
    .replace(/ +/g, ' ')
    .trim();
  const clipped = [...name].slice(0, NAME_MAX).join('').trim();
  return clipped === '' ? null : clipped;
}

/** 輸入框用：邊打邊限制長度，不吃掉中間的空白 */
export const limitName = (raw: string): string => [...raw].slice(0, NAME_MAX).join('');

/** 打招呼附的內容 */
export const profileMeta = (name: string): { name: string } | undefined => {
  const clean = cleanName(name);
  return clean === null ? undefined : { name: clean };
};

/**
 * 房主端：把客人附的暱稱變成名單上的名字。沒有暱稱就叫「玩家」；
 * 和已經入座的人同名就加上 2、3…（名單上的真人一定有名字，沒有名字的座位就是電腦）。
 */
export function profileOf(meta: unknown, taken: readonly unknown[]): string {
  const base = cleanName((meta as { name?: unknown } | null | undefined)?.name) ?? '玩家';
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}${n}`;
  return name;
}

const KEY = 'sti.nickname';

/** 記住上次用的暱稱；瀏覽器不給存（私密視窗等）就當作沒有 */
export function loadNickname(): string {
  try {
    return cleanName(localStorage.getItem(KEY)) ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(name: string): void {
  try {
    const clean = cleanName(name);
    if (clean === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, clean);
  } catch {
    /* 存不了就算了，下次重打 */
  }
}
