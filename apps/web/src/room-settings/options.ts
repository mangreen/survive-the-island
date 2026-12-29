/**
 * 房間設定的選項清單。各項彼此獨立，開局前由房主決定，所有玩家看得到。
 * 這裡只有選項 id 與預設值；說明文字在語系檔。
 */
import type { GameSettings, RulesSetting } from '@sti/rules';

export const ROOM_SETTINGS = {
  /** 規則版本：目前只有 Atlantis；M9、M10 加 Island 2024、融合版（只有一個版本時不顯示） */
  version: { options: ['atlantis'], defaultValue: 'atlantis' },
  /** 擴充：潛水骰與海豚（挑戰 #6） */
  dolphins: { options: ['off', 'on'], defaultValue: 'off' },
  /** 擴充：巨型烏賊 */
  squid: { options: ['off', 'add', 'replace'], defaultValue: 'off' },
  squidStrength: { options: ['standard', 'mild'], defaultValue: 'standard' },
  /** 挑戰 #1 擁擠、#5 大擁擠（5–6 人）：兩者互斥，所以合成一個三選一 */
  crowding: { options: ['off', 'crowded', 'packed'], defaultValue: 'off' },
  /** 挑戰 #2 撐到最後、#3 人數決勝、#4 全島沉沒 */
  lastStand: { options: ['off', 'on'], defaultValue: 'off' },
  headcount: { options: ['off', 'on'], defaultValue: 'off' },
  sunkIsland: { options: ['off', 'on'], defaultValue: 'off' },
  tileBacks: { options: ['bounded', 'classic'], defaultValue: 'bounded' },
  creatures: { options: ['player', 'nature'], defaultValue: 'player' },
  sinking: { options: ['player', 'nature'], defaultValue: 'player' },
  /** 只有 2 人局能選 */
  crew: { options: ['ten', 'twenty'], defaultValue: 'ten' },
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

/** 設定分組：版本、擴充、挑戰（大廳各自收合）；其餘不分組，照原樣排在後面 */
export const RULE_GROUPS = {
  version: ['version'],
  expansion: ['dolphins', 'squid', 'squidStrength'],
  challenge: ['crowding', 'lastStand', 'headcount', 'sunkIsland'],
} as const satisfies Record<string, readonly RoomSettingId[]>;

export type RuleGroupId = keyof typeof RULE_GROUPS;

/**
 * 引擎已經有作用的規則開關。**沒做完的不顯示**：選了卻沒效果會誤導玩家。
 * 每個規則的 PR 完成引擎之後才把它加進來（M8-2：#2 #3 #4；M8-3：#1 #5；M8-5：潛水骰與海豚；M8-6：烏賊）。
 */
export const IMPLEMENTED_RULES: readonly RoomSettingId[] = [
  'lastStand',
  'headcount',
  'sunkIsland',
  'crowding',
  'dolphins',
  'squid',
  'squidStrength',
];

/** 一次開多個選項的快捷（全部恢復預設用 `DEFAULT_SELECTION`） */
export const RULE_PRESETS = {
  /** 擴充全開（烏賊用「加入」模式），挑戰不動 */
  expansions: { dolphins: 'on', squid: 'add' },
} as const satisfies Record<string, Partial<Record<RoomSettingId, string>>>;

/** 大擁擠（#5）只有 5–6 人才能選 */
export const PACKED_MIN_PLAYERS = 5;

/** 某項設定現在有哪些選項能選（目前只有「擁擠」會依人數少一項） */
export function visibleOptions(id: RoomSettingId, playerCount: number): readonly string[] {
  const options: readonly string[] = ROOM_SETTINGS[id].options;
  return id === 'crowding' && playerCount < PACKED_MIN_PLAYERS
    ? options.filter((option) => option !== 'packed')
    : options;
}

/** 目前人數與模式下，大廳要顯示哪些設定（依 `ROOM_SETTINGS` 的順序） */
export function visibleSettings(
  selection: RoomSelection,
  playerCount: number,
  online: boolean,
  implemented: readonly RoomSettingId[] = IMPLEMENTED_RULES,
): RoomSettingId[] {
  const versions = ROOM_SETTINGS.version.options.length;
  return (Object.keys(ROOM_SETTINGS) as RoomSettingId[]).filter((id) => {
    if (id === 'crew') return playerCount === 2;
    if (online === false && ONLINE_ONLY.includes(id)) return false;
    if (id === 'version') return versions > 1;
    if (isRuleSetting(id) && !implemented.includes(id)) return false;
    if (id === 'squidStrength') return selection.squid !== 'off';
    return true;
  });
}

const isRuleSetting = (id: RoomSettingId): boolean =>
  Object.values(RULE_GROUPS).some((ids) => (ids as readonly RoomSettingId[]).includes(id));

/** 改一項設定 */
export function changeSetting(
  selection: RoomSelection,
  changes: Partial<Record<RoomSettingId, string>>,
): RoomSelection {
  return { ...selection, ...changes } as unknown as RoomSelection;
}

/** 目前選的規則轉成引擎設定；跟基本規則一樣的就省略（舊格式、舊版本的房間都看得懂） */
export function rulesSetting(
  selection: RoomSelection,
  playerCount: number,
): RulesSetting | undefined {
  const on = (id: RoomSettingId) => selection[id] === 'on';
  const rules: Record<string, unknown> = {};
  if (on('dolphins')) rules.dolphins = true;
  if (selection.squid !== 'off') {
    rules.squid = selection.squid;
    if (selection.squidStrength !== 'standard') rules.squidStrength = selection.squidStrength;
  }
  if (selection.crowding === 'crowded') rules.crowded = true;
  if (selection.crowding === 'packed' && playerCount >= PACKED_MIN_PLAYERS) rules.packed = true;
  if (on('lastStand')) rules.lastStand = true;
  if (on('headcount')) rules.headcount = true;
  if (on('sunkIsland')) rules.sunkIsland = true;
  return Object.keys(rules).length > 0 ? (rules as RulesSetting) : undefined;
}

export function gameSettings(selection: RoomSelection, playerCount: number): GameSettings {
  const rules = rulesSetting(selection, playerCount);
  return {
    playerCount,
    tileBacks: selection.tileBacks,
    creatures: selection.creatures,
    sinking: selection.sinking,
    explorersPerPlayer: playerCount === 2 && selection.crew === 'twenty' ? 20 : 10,
    placement: selection.placement,
    ...(rules && { rules }),
  };
}
