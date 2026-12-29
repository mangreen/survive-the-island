/**
 * Island 2024 棋盤幾何（尖頂六角格；座標與 Atlantis 的 `../board` 相同：倍寬座標，同列相鄰差 c±2，鄰列差 c±1、r±1）。
 *
 * 依使用者提供的棋盤截圖擬合（第三方素材，不收進 repo）：
 * - 13 列（r = -6…6）：偶數列 |c| ≤ 10（11 格）、奇數列 |c| ≤ 11（12 格），共 149 格；
 * - 40 片島嶼板塊的形狀與 Atlantis 相同（見 `TILE_CELLS`），中央 (0,0) 是水格；
 * - 四個角落各有 1 座救援島，島本身在棋盤格外；島旁各有 2 格「登陸格」，跟 Atlantis 的上岸格一樣是水格，
 *   從登陸格再花 1 步才能上島（12-29 使用者裁定，取代 12-28 Q9 的「緊鄰 3 格都能進島」）；
 * - 5 隻海蛇起點與 Atlantis 相同（四角各 1、中央 1）。
 */
import { hexKey, type CellKey, type Hex } from '../board';

export { hexKey, type CellKey, type Hex };

const rowLimit = (r: number): number => (Math.abs(r) % 2 === 0 ? 10 : 11);

/** 棋盤全部 149 格（含八個登陸格；救援島本身不是格子） */
export const ALL_CELLS: readonly Hex[] = (() => {
  const cells: Hex[] = [];
  for (let r = -6; r <= 6; r += 1) {
    const limit = rowLimit(r);
    for (let c = -limit; c <= limit; c += 2) cells.push({ c, r });
  }
  return cells;
})();

const NEIGHBOR_OFFSETS = [
  [-2, 0],
  [2, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

const ALL_KEYS: ReadonlySet<CellKey> = new Set(ALL_CELLS.map(hexKey));

/**
 * 四座救援島的登陸格：依序左上、右上、左下、右下，每座 2 格。
 * 登陸格是普通水格（生物、筏、泳者都能到）；救援島在棋盤格外，從登陸格花 1 步上島。
 */
export const LANDING_CELLS: readonly (readonly [Hex, Hex])[] = [
  [
    { c: -10, r: -6 },
    { c: -11, r: -5 },
  ],
  [
    { c: 10, r: -6 },
    { c: 11, r: -5 },
  ],
  [
    { c: -10, r: 6 },
    { c: -11, r: 5 },
  ],
  [
    { c: 10, r: 6 },
    { c: 11, r: 5 },
  ],
];

/** 救援島的座數 */
export const RESCUE_ISLAND_COUNT = LANDING_CELLS.length;

/** 可下棋的格子：全部 149 格（板塊格＋水格，含登陸格） */
export const SPACES: readonly Hex[] = ALL_CELLS;

const SPACE_KEYS: ReadonlySet<CellKey> = new Set(SPACES.map(hexKey));

export const isSpace = (key: CellKey): boolean => SPACE_KEYS.has(key);

/** 鄰格（棋盤上相鄰的格子；救援島另用 `rescueIslandsNextTo`） */
export const neighbors = (key: CellKey): readonly CellKey[] => {
  const [c, r] = key.split(',').map(Number) as [number, number];
  return NEIGHBOR_OFFSETS.map(([dc, dr]) => hexKey({ c: c + dc, r: r + dr })).filter((k) =>
    SPACE_KEYS.has(k),
  );
};

/** 每列（以 |r| 索引）島嶼板塊的 |c|；與 Atlantis 的島形相同 */
const TILE_COLUMNS: Readonly<Record<number, readonly number[]>> = {
  0: [2, 4, 6],
  1: [1, 3, 5, 7],
  2: [0, 2, 4],
  3: [1, 3],
};

/** 開局把 40 片板塊（背面朝下）放進去的 40 格 */
export const TILE_CELLS: readonly Hex[] = ALL_CELLS.filter(({ c, r }) =>
  TILE_COLUMNS[Math.abs(r)]?.includes(Math.abs(c)),
);

const TILE_KEYS: ReadonlySet<CellKey> = new Set(TILE_CELLS.map(hexKey));

/** 這格開局有沒有板塊（板塊沉沒後那格變水格，但仍是這個座標） */
export const isTileCell = (key: CellKey): boolean => TILE_KEYS.has(key);

/** 中央水格（開局放 1 隻海蛇） */
export const CENTER: Hex = { c: 0, r: 0 };

/** 開局的 5 隻海蛇位置：四角各 1、中央 1 */
export const SERPENT_STARTS: readonly Hex[] = [
  { c: -9, r: -5 },
  { c: 10, r: -4 },
  { c: -10, r: 4 },
  { c: 9, r: 5 },
  CENTER,
];

/** 這座救援島的登陸格（可以花 1 步上島的水格） */
export const rescueAccess = (island: number): readonly CellKey[] =>
  (LANDING_CELLS[island] ?? []).map(hexKey).sort();

/** 這格是哪座救援島的登陸格（不是登陸格回傳空陣列） */
export const rescueIslandsNextTo = (key: CellKey): readonly number[] =>
  LANDING_CELLS.map((_, island) => island).filter((island) => rescueAccess(island).includes(key));

/** 開局放筏的合法水格：緊鄰島嶼板塊的水格（中央水格雖然也緊鄰，但開局有海蛇，不算空） */
export const RAFT_SETUP_CELLS: readonly Hex[] = SPACES.filter((hex) => {
  const key = hexKey(hex);
  return !isTileCell(key) && neighbors(key).some(isTileCell);
});

export const isAdjacent = (a: CellKey, b: CellKey): boolean => neighbors(a).includes(b);

export const isOnBoard = (key: CellKey): boolean => ALL_KEYS.has(key);
