/** Island 2024 的人數與配件數量 */
import { ADVENTURER_VALUES } from './tiles';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/** 筏總數；每艘載 3 人 */
export const RAFT_TOTAL = 12;
export const RAFT_CAPACITY = 3;

export interface PlayerSetup {
  /** 每位玩家的冒險者人數 */
  readonly adventurers: number;
  /** 每位玩家開局放的筏數 */
  readonly rafts: number;
  /** 開局後留在供應區的筏數 */
  readonly raftSupply: number;
}

/**
 * 人數對應的配件。3–5 人照規則書；2 人每人一色、20 個冒險者、4 艘筏（實體規則書因無法改色才要各執兩色，
 * 網頁版不需要，裁定 2026-12-28 Q2）；6 人超出規則書，暫訂每人 8 個冒險者、2 艘筏（Q4）。
 */
export function playerSetup(players: number): PlayerSetup {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > MAX_PLAYERS) {
    throw new RangeError(`Island 2024 支援 ${MIN_PLAYERS}–${MAX_PLAYERS} 人`);
  }
  if (players === 2) {
    return { adventurers: 20, rafts: 4, raftSupply: RAFT_TOTAL - 2 * 4 };
  }
  const adventurers = players === 6 ? 8 : 10;
  return { adventurers, rafts: 2, raftSupply: RAFT_TOTAL - players * 2 };
}

/**
 * 每位玩家的寶藏值：2 人 20 個（1～5 各 4 個）；6 人 8 個，拿掉 1 和 5 各一個（平均維持 3 分，Q4）。
 */
export function valuesFor(players: number): readonly number[] {
  if (players === 2) return ADVENTURER_VALUES.flatMap((value) => [value, value]);
  if (players !== 6) return ADVENTURER_VALUES;
  const rest = [...ADVENTURER_VALUES];
  for (const value of [1, 5]) rest.splice(rest.indexOf(value), 1);
  return rest;
}
