/**
 * 規則版本與開關（M8，ADR-0011）。
 *
 * 引擎只認這一份結構：`GameSettings.rules` 全部可省略，省略＝Atlantis 基本規則，
 * 所以 M8 之前的設定與存檔照常可用。要判斷某個規則有沒有開，一律用 `ruleOptions(settings)`，
 * 不要在各處自己讀設定字串。之後加規則版本（Island 2024、融合版）時，在 `RULE_VERSIONS` 增加項目，
 * 已有版本的程式不用動。
 */

export const RULE_VERSIONS = ['atlantis'] as const;
export type RuleVersion = (typeof RULE_VERSIONS)[number];

/** 巨型烏賊：關閉／加入遊戲／取代鯨魚 */
export type SquidMode = 'off' | 'add' | 'replace';
/** 烏賊強度：標準，或溫和（擴充規則書的變體 2：放上場時不移除人物） */
export type SquidStrength = 'standard' | 'mild';

export interface RulesSetting {
  readonly version?: RuleVersion;
  /** 擴充：潛水骰與海豚（挑戰 #6） */
  readonly dolphins?: boolean;
  /** 擴充：巨型烏賊 */
  readonly squid?: SquidMode;
  readonly squidStrength?: SquidStrength;
  /** 挑戰 #1 擁擠：開局內陸板塊可放 2 個人物 */
  readonly crowded?: boolean;
  /** 挑戰 #2 撐到最後：場上沒有人物了才結束，火山當漩渦 */
  readonly lastStand?: boolean;
  /** 挑戰 #3 人數決勝：比救出人數，忽略分值 */
  readonly headcount?: boolean;
  /** 挑戰 #4 全島沉沒：最後一片板塊移走就結束，火山當漩渦 */
  readonly sunkIsland?: boolean;
  /** 挑戰 #5 大擁擠（5–6 人）：10 個人物全上場、兩人共站一格、沉板塊後可小移動 */
  readonly packed?: boolean;
}

export type RuleOptions = Required<RulesSetting>;

/** Atlantis 基本規則：全部關閉 */
export const BASE_RULES: RuleOptions = {
  version: 'atlantis',
  dolphins: false,
  squid: 'off',
  squidStrength: 'standard',
  crowded: false,
  lastStand: false,
  headcount: false,
  sunkIsland: false,
  packed: false,
};

const FLAGS = ['dolphins', 'crowded', 'lastStand', 'headcount', 'sunkIsland', 'packed'] as const;

/** 補齊預設值；沒給 `rules` 就是基本規則 */
export function ruleOptions(settings: { readonly rules?: RulesSetting }): RuleOptions {
  return { ...BASE_RULES, ...definedOnly(settings.rules ?? {}) };
}

function definedOnly(rules: RulesSetting): RulesSetting {
  return Object.fromEntries(Object.entries(rules).filter(([, value]) => value !== undefined));
}

/** 有哪些規則不能這樣開；沒問題回傳 null。引擎開局和大廳畫面共用 */
export function rulesProblem(
  playerCount: number,
  rules: RulesSetting | undefined,
): 'version' | 'value' | 'exclusive' | 'players' | null {
  if (rules === undefined) return null;
  const given = rules as Record<string, unknown>;
  if (given.version !== undefined && !RULE_VERSIONS.includes(given.version as RuleVersion)) {
    return 'version';
  }
  const squid = given.squid;
  const strength = given.squidStrength;
  if (
    (squid !== undefined && squid !== 'off' && squid !== 'add' && squid !== 'replace') ||
    (strength !== undefined && strength !== 'standard' && strength !== 'mild') ||
    FLAGS.some((flag) => given[flag] !== undefined && typeof given[flag] !== 'boolean')
  ) {
    return 'value';
  }
  const options = ruleOptions({ rules });
  if (options.crowded && options.packed) return 'exclusive';
  if (options.packed && playerCount < 5) return 'players';
  return null;
}

export const RULES_PROBLEM_TEXT = {
  version: '不支援的規則版本',
  value: '規則設定的值不正確',
  exclusive: '擁擠（#1）與大擁擠（#5）不能同時開',
  players: '大擁擠（#5）只有 5–6 人能選',
} as const;
