import { describe, expect, it } from 'vitest';
import {
  chainLooksValid,
  createBackupWriter,
  generateBackupKey,
  openBackup,
  type SealedItem,
} from './backup';

interface Codecs {
  TextEncoder: new () => { encode(text: string): Uint8Array };
  TextDecoder: new () => { decode(data: Uint8Array): string };
}
const codecs = globalThis as unknown as Codecs;
const bytes = (text: string) => new codecs.TextEncoder().encode(text);
const text = (data: Uint8Array) => new codecs.TextDecoder().decode(data);

async function chainOf(key: string, ctx: string, ...parts: string[]): Promise<SealedItem[]> {
  const writer = createBackupWriter({ key, ctx });
  const items: SealedItem[] = [];
  for (const part of parts) items.push(await writer.append(bytes(part)));
  return items;
}

describe('封存備份（加密鏈）', () => {
  it('寫進去的順序就是開啟後的順序，內容還原', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'ROOM1', 'a', 'b', 'c');
    const opened = await openBackup({ key, ctx: 'ROOM1', items });
    expect(opened.ok && opened.items.map(text)).toEqual(['a', 'b', 'c']);
    expect(opened.ok && opened.lastSeq).toBe(2);
  });

  it('密文裡看不到明文；同樣的內容每次密文不同', async () => {
    const key = generateBackupKey();
    const [one] = await chainOf(key, 'R', 'secret-seed-123');
    const [two] = await chainOf(key, 'R', 'secret-seed-123');
    expect(JSON.stringify(one)).not.toContain('secret-seed-123');
    expect(one!.data).not.toBe(two!.data);
  });

  it('鑰匙不對、鑰匙格式不對：開不起來', async () => {
    const items = await chainOf(generateBackupKey(), 'R', 'x');
    const wrong = await openBackup({ key: generateBackupKey(), ctx: 'R', items });
    expect(wrong).toEqual({ ok: false, reason: 'bad-seal' });
    const bad = await openBackup({ key: 'not-a-key', ctx: 'R', items });
    expect(bad).toEqual({ ok: false, reason: 'bad-seal' });
  });

  it('內容被改：開不起來（整串失敗，不回傳一半）', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'R', 'a', 'b', 'c');
    const flipped = items.map((item, i) =>
      i === 1 ? { ...item, data: item.data.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) } : item,
    );
    expect(await openBackup({ key, ctx: 'R', items: flipped })).toMatchObject({ ok: false });
  });

  it('拼到別的房間：開不起來', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'ROOM1', 'a', 'b');
    expect(await openBackup({ key, ctx: 'ROOM2', items })).toEqual({
      ok: false,
      reason: 'bad-seal',
    });
  });

  it('刪掉中間一項、重排、重複：鏈斷了', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'R', 'a', 'b', 'c', 'd');
    const skipped = [items[0]!, items[1]!, items[3]!];
    expect(await openBackup({ key, ctx: 'R', items: skipped })).toEqual({
      ok: false,
      reason: 'broken-chain',
    });
    const swapped = [items[0]!, items[2]!, items[1]!, items[3]!];
    expect(await openBackup({ key, ctx: 'R', items: swapped })).toEqual({
      ok: false,
      reason: 'broken-chain',
    });
    const duplicated = [items[0]!, items[1]!, items[1]!, items[2]!];
    expect(await openBackup({ key, ctx: 'R', items: duplicated })).toEqual({
      ok: false,
      reason: 'broken-chain',
    });
  });

  it('用同一把鑰匙、同一個房間的另一條鏈的項目換掉其中一項：鏈斷了（前一項雜湊對不上）', async () => {
    const key = generateBackupKey();
    const mine = await chainOf(key, 'R', 'a', 'b', 'c');
    const other = await chainOf(key, 'R', 'x', 'y', 'z');
    const spliced = [mine[0]!, other[1]!, mine[2]!];
    expect(await openBackup({ key, ctx: 'R', items: spliced })).toEqual({
      ok: false,
      reason: 'broken-chain',
    });
  });

  it('刪掉開頭：鏈不是從頭開始，開不起來', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'R', 'a', 'b', 'c');
    expect(await openBackup({ key, ctx: 'R', items: items.slice(1) })).toEqual({
      ok: false,
      reason: 'broken-chain',
    });
  });

  it('尾端被截掉：看不出來，等於比較落後（接手流程用回退處理）', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'R', 'a', 'b', 'c');
    const opened = await openBackup({ key, ctx: 'R', items: items.slice(0, 2) });
    expect(opened.ok && opened.items.map(text)).toEqual(['a', 'b']);
  });

  it('空的一串：回報 empty', async () => {
    expect(await openBackup({ key: generateBackupKey(), ctx: 'R', items: [] })).toEqual({
      ok: false,
      reason: 'empty',
    });
  });

  it('快照取代之前全部：只回傳最後一份快照起的項目，之前的項目就算掉了也沒關係', async () => {
    const key = generateBackupKey();
    const writer = createBackupWriter({ key, ctx: 'R' });
    const items = [
      await writer.append(bytes('a')),
      await writer.append(bytes('b')),
      await writer.checkpoint(bytes('SNAP1')),
      await writer.append(bytes('c')),
    ];
    const full = await openBackup({ key, ctx: 'R', items });
    expect(full.ok && full.items.map(text)).toEqual(['SNAP1', 'c']);
    const trimmed = await openBackup({ key, ctx: 'R', items: items.slice(2) });
    expect(trimmed.ok && trimmed.items.map(text)).toEqual(['SNAP1', 'c']);
  });

  it('同時呼叫也依呼叫順序排進鏈裡', async () => {
    const key = generateBackupKey();
    const writer = createBackupWriter({ key, ctx: 'R' });
    const items = await Promise.all(['1', '2', '3', '4', '5'].map((x) => writer.append(bytes(x))));
    const opened = await openBackup({ key, ctx: 'R', items });
    expect(opened.ok && opened.items.map(text)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('接著既有的鏈寫（房主還原／換人之後），整串仍然連續', async () => {
    const key = generateBackupKey();
    const before = await chainOf(key, 'R', 'a', 'b');
    const writer = createBackupWriter({ key, ctx: 'R', continueFrom: before });
    const next = await writer.append(bytes('c'));
    expect(next.seq).toBe(2);
    const opened = await openBackup({ key, ctx: 'R', items: [...before, next] });
    expect(opened.ok && opened.items.map(text)).toEqual(['a', 'b', 'c']);
  });

  it('不需要鑰匙的形狀檢查：正常的鏈通過，斷掉或亂資料不通過', async () => {
    const key = generateBackupKey();
    const items = await chainOf(key, 'R', 'a', 'b', 'c');
    expect(await chainLooksValid(items)).toBe(true);
    expect(await chainLooksValid([items[0]!, items[2]!])).toBe(false);
    expect(await chainLooksValid([{ ...items[0]!, seq: 1.5 }])).toBe(false);
    expect(await chainLooksValid([{ ...items[0]!, kind: 'x' as never }])).toBe(false);
    expect(await chainLooksValid([])).toBe(true);
  });
});
