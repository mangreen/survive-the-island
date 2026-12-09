/**
 * 房間設定的選項清單。各項彼此獨立，開局前由房主決定，所有玩家看得到。
 * 這裡只有選項 id 與預設值；說明文字在語系檔。
 */
import type { GameSettings } from '@sti/rules';

export const ROOM_SETTINGS = {
  tileBacks: { options: ['bounded', 'classic'], defaultValue: 'bounded' },
  creatures: { options: ['player', 'nature'], defaultValue: 'player' },
  sinking: { options: ['player', 'nature'], defaultValue: 'player' },
  /** 只有 2 人局能選 */
  colors: { options: ['one', 'two'], defaultValue: 'one' },
  /** 開局放人物的順序 */
  placement: { options: ['linear', 'snake'], defaultValue: 'linear' },
  /** 座位順序與顏色是否開局隨機抽（不影響規則，只決定 `newGame` 怎麼排座位） */
  seating: { options: ['random', 'fixed'], defaultValue: 'random' },
  /** 每一步的限時（秒）：只有線上對戰有（選項只在線上對戰顯示）；時間到由電腦替他走這一步。不影響規則 */
  turnLimit: { options: ['30', '60'], defaultValue: '60' },
} as const;

export type RoomSettingId = keyof typeof ROOM_SETTINGS;

export type RoomSettingValue<K extends RoomSettingId> =
  (typeof ROOM_SETTINGS)[K]['options'][number];

export type RoomSelection = { readonly [K in RoomSettingId]: RoomSettingValue<K> };

export const DEFAULT_SELECTION = Object.fromEntries(
  Object.entries(ROOM_SETTINGS).map(([id, setting]) => [id, setting.defaultValue]),
) as unknown as RoomSelection;

/** 每步限時（毫秒） */
export const turnLimitMs = (selection: RoomSelection): number => Number(selection.turnLimit) * 1000;

/** 只有線上對戰才有的設定（離線單機不顯示） */
export const ONLINE_ONLY: readonly RoomSettingId[] = ['turnLimit'];

export function gameSettings(selection: RoomSelection, playerCount: number): GameSettings {
  return {
    playerCount,
    tileBacks: selection.tileBacks,
    creatures: selection.creatures,
    sinking: selection.sinking,
    twoColors: playerCount === 2 && selection.colors === 'two',
    placement: selection.placement,
  };
}
