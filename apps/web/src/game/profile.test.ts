import { describe, expect, it } from 'vitest';
import { cleanName, limitName, NAME_MAX, profileMeta, profileOf } from './profile';

describe('暱稱整理', () => {
  it('頭尾空白去掉、中間連續空白折成一個、換行當空白', () => {
    expect(cleanName('  小  明\n')).toBe('小 明');
  });
  it('超過上限就截斷，用字數算（表情符號算一個）', () => {
    expect(cleanName('一二三四五六七八九十')).toBe('一二三四五六七八');
    expect([...cleanName('😀'.repeat(20))!]).toHaveLength(NAME_MAX);
    expect(limitName('一二三四五六七八九十')).toBe('一二三四五六七八');
  });
  it('零寬字元與控制字元拿掉；全形英數轉半形', () => {
    expect(cleanName('a​b\u0007c')).toBe('abc');
    expect(cleanName('‮evil')).toBe('evil');
    expect(cleanName('ＡＢＣ')).toBe('ABC');
  });
  it('不是字串或整理後沒有字，回傳 null', () => {
    for (const raw of [undefined, null, 42, {}, '', '   ', '​']) expect(cleanName(raw)).toBeNull();
    expect(profileMeta('  ')).toBeUndefined();
    expect(profileMeta(' 小明 ')).toEqual({ name: '小明' });
  });
});

describe('房主端的名單名字', () => {
  it('沒有暱稱叫「玩家」，同名自動加號', () => {
    expect(profileOf(undefined, [])).toBe('玩家');
    expect(profileOf({ name: '小明' }, ['小明'])).toBe('小明2');
    expect(profileOf({ name: '小明' }, ['小明', '小明2'])).toBe('小明3');
    expect(profileOf({ name: 7 }, ['玩家'])).toBe('玩家2');
  });
});
