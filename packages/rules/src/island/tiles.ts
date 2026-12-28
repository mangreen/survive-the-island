/**
 * Island 2024 的板塊、生物與配件數量。數字來自使用者提供的板塊說明圖與規則書（裁定 2026-12-28）。
 */

export type IslandTerrain = 'beach' | 'forest' | 'mountain';

/** 沉沒順序：先海灘、再森林、最後山 */
export const TERRAIN_ORDER: readonly IslandTerrain[] = ['beach', 'forest', 'mountain'];

export const TERRAIN_COUNTS: Readonly<Record<IslandTerrain, number>> = {
  beach: 16,
  forest: 16,
  mountain: 8,
};

/** 板塊背面：紅框＝翻出立刻生效；綠框＝留著之後的行動階段使用 */
export type IslandTileKind =
  | 'shark'
  | 'kaiju'
  | 'raft'
  | 'whirlpool'
  | 'volcano'
  | 'paddles'
  | 'dolphin'
  | 'dive'
  | 'creatureDie'
  | 'repellent';

export const EFFECT_KINDS = ['shark', 'kaiju', 'raft', 'whirlpool', 'volcano'] as const;
export const ABILITY_KINDS = ['paddles', 'dolphin', 'dive', 'creatureDie', 'repellent'] as const;

export type IslandEffectKind = (typeof EFFECT_KINDS)[number];
export type IslandAbilityKind = (typeof ABILITY_KINDS)[number];

export const isEffectKind = (kind: IslandTileKind): kind is IslandEffectKind =>
  (EFFECT_KINDS as readonly string[]).includes(kind);

/** 每種背面在各地形的片數（40 片的組成） */
export const TILE_DISTRIBUTION: Readonly<
  Record<IslandTileKind, Readonly<Record<IslandTerrain, number>>>
> = {
  shark: { beach: 3, forest: 3, mountain: 0 },
  kaiju: { beach: 3, forest: 2, mountain: 0 },
  raft: { beach: 1, forest: 3, mountain: 0 },
  whirlpool: { beach: 0, forest: 2, mountain: 4 },
  volcano: { beach: 0, forest: 0, mountain: 4 },
  paddles: { beach: 2, forest: 0, mountain: 0 },
  dolphin: { beach: 3, forest: 1, mountain: 0 },
  dive: { beach: 0, forest: 2, mountain: 0 },
  creatureDie: { beach: 2, forest: 2, mountain: 0 },
  repellent: { beach: 2, forest: 1, mountain: 0 },
};

export interface IslandTileFace {
  readonly terrain: IslandTerrain;
  readonly kind: IslandTileKind;
}

/** 40 片板塊（地形＋背面）；開局洗牌後蓋著放進 `TILE_CELLS` */
export const TILE_SET: readonly IslandTileFace[] = (
  Object.entries(TILE_DISTRIBUTION) as [IslandTileKind, Record<IslandTerrain, number>][]
).flatMap(([kind, byTerrain]) =>
  TERRAIN_ORDER.flatMap((terrain) =>
    Array.from({ length: byTerrain[terrain] }, (): IslandTileFace => ({ terrain, kind })),
  ),
);

export type IslandCreature = 'serpent' | 'shark' | 'kaiju';

/** 場上最多的隻數（基本遊戲） */
export const CREATURE_SUPPLY: Readonly<Record<IslandCreature, number>> = {
  serpent: 5,
  shark: 6,
  kaiju: 2,
};

/** 生物骰六面：海蛇（紅）2、鯊魚（綠）2、怪獸 Kaiju（藍）2 */
export const DIE_FACES: readonly IslandCreature[] = [
  'serpent',
  'serpent',
  'shark',
  'shark',
  'kaiju',
  'kaiju',
];

/** 每色 10 個冒險者的寶藏值：1～5 各 2 個（合計 30） */
export const ADVENTURER_VALUES: readonly number[] = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
