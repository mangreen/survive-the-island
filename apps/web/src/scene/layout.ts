/**
 * 盤面內容換成每個棋子在 3D 裡的位置。純計算，不碰畫面。
 * 位置和轉向只由「格子＋種類＋同格第幾個」決定，別格有變動時這格不會跳動。
 */
import {
  CAMPS,
  CAMP_RADIUS,
  CELLS,
  HEX_RADIUS,
  hexKey,
  toWorld,
  type Hex,
  type Terrain,
} from '../board/atlantis';
import {
  DOLPHIN_JOINT,
  DOLPHIN_RIPPLE,
  DOLPHIN_SIZE,
  EXPLORER_ON_TILE as ON_TILE,
} from '../paper/pieces';

export type Creature = 'serpent' | 'shark' | 'whale';

export interface LayoutExplorer {
  readonly hex: Hex;
  /** 紙色編號 */
  readonly player: number;
  /** 站在板塊上；否則在海裡或船上 */
  readonly onTile: boolean;
  /** 坐在第幾艘船（boats 的索引） */
  readonly boat?: number;
  /** 引擎的人物編號；要讓這個棋子做動作時才需要 */
  readonly id?: number;
}

export interface BoardLayout {
  readonly tiles: readonly { hex: Hex; terrain: Terrain }[];
  readonly explorers: readonly LayoutExplorer[];
  readonly boats: readonly Hex[];
  readonly serpents: readonly Hex[];
  readonly sharks: readonly Hex[];
  readonly whales: readonly Hex[];
  /** 巨型烏賊（M8 擴充）；沒有就是沒開 */
  readonly squids?: readonly Hex[];
  /** 海豚；protects 是正受保護的泳者（人物編號），他會騎在這隻海豚背上 */
  readonly dolphins?: readonly { hex: Hex; id?: number; protects?: number }[];
  /** 船和生物的引擎編號，順序和上面的清單相同 */
  readonly ids?: {
    readonly boats: readonly number[];
    readonly serpents: readonly number[];
    readonly sharks: readonly number[];
    readonly whales: readonly number[];
    readonly squids?: readonly number[];
  };
  /** 獲救者的紙色和上的是哪座島 */
  readonly rescued?: readonly { player: number; isle: number; id?: number }[];
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  /** 往後仰（繞 x 軸）、抬頭（繞自己的 z 軸）、轉動的中心（模型座標）；沒有就是平放 */
  readonly lean?: number;
  readonly tilt?: number;
  readonly pivot?: { readonly x: number; readonly y: number };
}

export type PlacedPiece = Spot &
  (
    | {
        readonly kind: 'explorer';
        readonly player: number;
        readonly habitat: 'land' | 'sea' | 'camp';
      }
    | { readonly kind: 'boat' | 'flame' | 'dolphin' | 'ripple' | 'squid' | Creature }
  ) & {
    /** 有值表示漂在海上；同一個值的棋子一起起伏 */
    readonly bob?: number;
    /** 這個棋子是誰：explorer:3、boat:1、creature:shark:0 */
    readonly key?: string | undefined;
    /** 站在哪塊板塊（tile:格子）或坐在哪艘船（boat:編號） */
    readonly on?: string | undefined;
  };

/** 海豚腳下水紋圈的鍵：跟著海豚一起被演出藏起來 */
export const rippleKey = (key: string) => `ripple:${key}`;

const explorerKey = (id: number | undefined) => (id === undefined ? undefined : `explorer:${id}`);

export interface Heights {
  readonly tileTop: Readonly<Record<Terrain, number>>;
  readonly isleTop: number;
}

/** 漂在海上的棋子離海面的高度 */
export const SEA_PIECE_Y = 0.1;
export const BOAT_SEATS = [-0.42, 0.02, 0.46];
export const BOAT_DECK = 0.12;
const BOAT_YAW_RANGE = 0.3;
export const SEA_SIZE: Readonly<Record<Creature | 'squid', number>> = {
  serpent: 1.02,
  shark: 1.15,
  whale: 0.86,
  squid: 0.98,
};
/** 生物連同水紋圈的整體中心不在棋子原點：整隻平移（世界座標，乘上和人共用一格時的縮放），讓圈和身體都留在格子內 */
export const SEA_SHIFT: Readonly<
  Record<Creature | 'squid', { readonly x: number; readonly z: number }>
> = {
  serpent: { x: 0.12, z: 0 },
  shark: { x: 0.14, z: 0 },
  whale: { x: -0.12, z: 0 },
  squid: { x: 0.1, z: 0 },
};
const SEA_SPIN: Readonly<Record<Creature | 'squid', number>> = {
  serpent: 0.7,
  shark: 0.7,
  whale: 0.7,
  squid: 0.7,
};
/** 海豚擺在海裡的倍率；背上的泳者站在背鰭前面（和騎海豚演出的位置一致） */
const DOLPHIN_YAW = { min: -0.45, range: 0.3 };
export const RIDER_AT = { along: 0.16, up: 0.34, scale: 1.1 };
/** 和海上其他生物一樣往後仰，俯視鏡頭才看得到側面（同探頭、騎海豚演出） */
export const DOLPHIN_LEAN = -0.42;
/** 沒載人：和「海豚移動」選人時探頭的姿勢一樣——抬著頭、露出背，尾巴在水下 */
const IDLE_POSE = { tilt: 0.4, lift: 0.04, size: 0.7 };
/** 載人：繞著胸鰭接點抬頭，尾巴再沉進水裡一點 */
export const CARRY_TILT = 0.5;
/** 載人時整隻再往下沉一點（乘上大小） */
export const CARRY_SINK = 0.1;

/** 模型座標的點，經縮放、抬頭、轉向、後仰之後，離中心點多遠 */
export function posed(
  point: readonly [number, number],
  pose: { scale: number; tilt: number; yaw: number; lean: number },
  pivot: { x: number; y: number },
) {
  const x0 = (point[0] - pivot.x) * pose.scale;
  const y0 = (point[1] - pivot.y) * pose.scale;
  const x1 = x0 * Math.cos(pose.tilt) - y0 * Math.sin(pose.tilt);
  const y1 = x0 * Math.sin(pose.tilt) + y0 * Math.cos(pose.tilt);
  const x2 = x1 * Math.cos(pose.yaw);
  const z2 = -x1 * Math.sin(pose.yaw);
  return {
    x: x2,
    y: y1 * Math.cos(pose.lean),
    z: z2 + y1 * Math.sin(pose.lean),
  };
}

/** 地面上一點落在哪座島的營地；不在任何營地回傳 null */
export function isleAtPoint(x: number, z: number): number | null {
  const isle = CAMPS.findIndex((camp) => Math.hypot(camp.x - x, camp.z - z) <= CAMP_RADIUS + 0.3);
  return isle < 0 ? null : isle;
}

/** 地面上一點落在哪一格；棋盤外回傳 null */
export function cellAtPoint(x: number, z: number): string | null {
  let nearest: string | null = null;
  // 六角格內任一點離自己中心最多一個外接圓半徑
  let best = HEX_RADIUS;
  for (const hex of CELLS) {
    const center = toWorld(hex);
    const distance = Math.hypot(center.x - x, center.z - z);
    if (distance < best) {
      best = distance;
      nearest = hexKey(hex);
    }
  }
  return nearest;
}

/** 0 到 1 之間、由文字決定的固定值 */
export function jitter(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

const swing = (seed: string, range: number): number => (jitter(seed) - 0.5) * range;

interface Offset {
  readonly dx: number;
  readonly dz: number;
  readonly size: number;
}

/** 同一格有 count 個東西時，第 index 個放哪裡。一個就放正中間 */
export function shareCell(index: number, count: number): Offset {
  if (count <= 1) return { dx: 0, dz: 0, size: 1 };
  if (count === 2)
    return { dx: index === 0 ? -0.4 : 0.4, dz: index === 0 ? -0.18 : 0.22, size: 0.74 };
  const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
  const size = count === 3 ? 0.64 : Math.max(0.4, 0.62 - (count - 3) * 0.07);
  return { dx: Math.cos(angle) * 0.52, dz: Math.sin(angle) * 0.46, size };
}

/** 板塊上的人：橫向排開，超過三個分前後兩排 */
export function shareTile(index: number, count: number): Offset {
  const perRow = count <= 3 ? count : Math.ceil(count / 2);
  const row = Math.floor(index / perRow);
  const inRow = row === 0 ? perRow : count - perRow;
  const gap = Math.min(0.56, 1.3 / Math.max(1, inRow - 1));
  return {
    dx: ((index % perRow) - (inRow - 1) / 2) * gap,
    dz: count <= 3 ? 0 : row * 0.34 - 0.2,
    size: count <= 2 ? 1 : count === 3 ? 0.85 : 0.68,
  };
}

function group<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const list = groups.get(name);
    if (list) list.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

/** 圍著營火的座位：一圈坐滿換外圈 */
const CAMP_RINGS = [
  { radius: 0.78, seats: 10 },
  { radius: 1.2, seats: 16 },
  { radius: 1.6, seats: 22 },
];
export const SITTER_SCALE = 0.72;

/**
 * 草地在營地的哪個方向（單位向量，世界座標）：四座島都在棋盤外側，草地在營地再往外一點。
 * 獲救的人優先坐在這一側，面向營火時就是望著海中央、棋盤的方向。
 */
export function campOutward(center: { x: number; z: number }): { x: number; z: number } {
  const [x, z] = [Math.sign(center.x) * 2.25, Math.sign(center.z) * 1.75];
  const length = Math.hypot(x, z);
  return { x: x / length, z: z / length };
}

/**
 * 圍著營火的 count 個座位（相對營火中心的位移）。一圈坐滿換外圈；
 * 每圈挑最靠近草地那一側的座位，再依角度排好，所以同色（依序入座）會坐在一起。
 */
export function campSeats(
  count: number,
  outward: { x: number; z: number },
): { dx: number; dz: number }[] {
  const seats: { dx: number; dz: number }[] = [];
  let first = 0;
  for (const [ring, { radius, seats: capacity }] of CAMP_RINGS.entries()) {
    const here = ring === CAMP_RINGS.length - 1 ? count - first : Math.min(capacity, count - first);
    if (here <= 0) break;
    const around = Math.max(capacity, here);
    const all = Array.from({ length: around }, (_, i) => {
      const angle = (i / around) * Math.PI * 2 + ring * 0.2;
      return { angle, dx: Math.sin(angle) * radius, dz: Math.cos(angle) * radius * 0.85 };
    });
    // 越靠近草地的方向（和 outward 的夾角越小）越先坐
    const nearness = (seat: { dx: number; dz: number }) =>
      (seat.dx * outward.x + seat.dz * outward.z) / radius;
    const chosen = [...all].sort((a, b) => nearness(b) - nearness(a)).slice(0, here);
    // 選好座位後順著圓周排序，入座的人依序坐，同色就會連在一起
    chosen.sort((a, b) => a.angle - b.angle);
    seats.push(...chosen.map(({ dx, dz }) => ({ dx, dz })));
    first += here;
  }
  return seats;
}

/**
 * 坐在營火旁的人面向營火：棋子的「前面」是 +z（腿伸的方向），轉到對準火堆。
 * 坐姿的身體與頭都是十字紙片，轉到任何角度都不會只剩一條線。
 */
export function faceFire(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/** 獲救的人在自己上岸的那座島圍著營火坐，同色坐在一起 */
function camp(rescued: NonNullable<BoardLayout['rescued']>, y: number): PlacedPiece[] {
  const placed: PlacedPiece[] = [];
  for (const [isle, center] of CAMPS.entries()) {
    const people = rescued
      .filter((person) => person.isle === isle)
      .sort((a, b) => a.player - b.player);
    if (people.length === 0) continue;
    placed.push({ kind: 'flame', x: center.x, y, z: center.z, yaw: 0, scale: 1 });
    const seats = campSeats(people.length, campOutward(center));
    people.forEach(({ player, id }, i) => {
      const { dx, dz } = seats[i]!;
      placed.push({
        kind: 'explorer',
        player,
        habitat: 'camp',
        key: explorerKey(id),
        x: center.x + dx,
        y,
        z: center.z + dz,
        // 稍微轉向營火；紙片轉太多會只剩一條線
        yaw: faceFire(dx, dz),
        scale: SITTER_SCALE,
      });
    });
  }
  return placed;
}

export function arrange(layout: BoardLayout, heights: Heights): PlacedPiece[] {
  const placed: PlacedPiece[] = [];
  const terrain = new Map(layout.tiles.map((tile) => [hexKey(tile.hex), tile.terrain]));

  const standing = group(
    layout.explorers.filter((e) => e.onTile),
    (e) => hexKey(e.hex),
  );
  for (const [cell, people] of standing) {
    const y = heights.tileTop[terrain.get(cell) ?? 'beach'];
    people.forEach((person, i) => {
      const { x, z } = toWorld(person.hex);
      const { dx, dz, size } = shareTile(i, people.length);
      placed.push({
        kind: 'explorer',
        player: person.player,
        habitat: 'land',
        x: x + dx,
        y,
        z: z + ON_TILE.offsetZ + dz,
        yaw: swing(`land ${cell} ${i}`, ON_TILE.yawRange * 2),
        scale: ON_TILE.scale * size,
        key: explorerKey(person.id),
        on: `tile:${cell}`,
      });
    });
  }

  // 海上：船、生物、泳者共用一格的空間
  type Afloat =
    | { type: 'boat'; hex: Hex; index: number }
    | { type: Creature | 'squid'; hex: Hex; id: number | undefined }
    | { type: 'dolphin'; hex: Hex; id: number | undefined; rider: LayoutExplorer | undefined }
    | { type: 'swimmer'; hex: Hex; player: number; id: number | undefined };
  const boatKey = (index: number) => {
    const id = layout.ids?.boats[index];
    return id === undefined ? undefined : `boat:${id}`;
  };
  const swimmers = layout.explorers.filter((e) => !e.onTile && e.boat === undefined);
  const dolphins = (layout.dolphins ?? []).map((d): Afloat => {
    const rider =
      d.protects === undefined
        ? undefined
        : swimmers.find((e) => e.id === d.protects && hexKey(e.hex) === hexKey(d.hex));
    return { type: 'dolphin', hex: d.hex, id: d.id, rider };
  });
  const riding = new Set(
    dolphins.flatMap((d) => (d.type === 'dolphin' && d.rider ? [d.rider] : [])),
  );
  const afloat: Afloat[] = [
    ...dolphins,
    ...layout.boats.map((hex, index): Afloat => ({ type: 'boat', hex, index })),
    ...(['serpent', 'whale', 'shark'] as const).flatMap((type) =>
      layout[`${type}s`].map((hex, i): Afloat => ({ type, hex, id: layout.ids?.[`${type}s`][i] })),
    ),
    ...(layout.squids ?? []).map((hex, i): Afloat => ({
      type: 'squid',
      hex,
      id: layout.ids?.squids?.[i],
    })),
    ...swimmers
      .filter((e) => !riding.has(e))
      .map((e): Afloat => ({ type: 'swimmer', hex: e.hex, player: e.player, id: e.id })),
  ];
  const boatSpots = new Map<number, Spot & { bob: number }>();
  for (const [cell, items] of group(afloat, (item) => hexKey(item.hex))) {
    items.forEach((item, i) => {
      const { x, z } = toWorld(item.hex);
      const { dx, dz, size } = shareCell(i, items.length);
      const seed = `${item.type} ${cell} ${i}`;
      const spot = {
        x: x + dx,
        y: SEA_PIECE_Y,
        z: z + dz,
        bob: jitter(seed) * Math.PI * 2,
      };
      if (item.type === 'boat') {
        // 船身大致橫向，船上的人才不會前後擋住
        const boat = { ...spot, yaw: swing(seed, BOAT_YAW_RANGE * 2), scale: size };
        boatSpots.set(item.index, boat);
        placed.push({ kind: 'boat', ...boat, key: boatKey(item.index) });
      } else if (item.type === 'dolphin') {
        // 尾巴一律朝畫面裡側偏：往後仰時尾巴才會沉進水裡，不會有時露出尾鰭
        const yaw = DOLPHIN_YAW.min + swing(seed, DOLPHIN_YAW.range) + DOLPHIN_YAW.range / 2;
        const key = item.id === undefined ? undefined : `dolphin:${item.id}`;
        if (!item.rider) {
          const scale = IDLE_POSE.size * size;
          const lifted = { ...spot, y: spot.y + IDLE_POSE.lift };
          placed.push({
            kind: 'dolphin',
            ...lifted,
            yaw,
            scale,
            lean: DOLPHIN_LEAN,
            tilt: IDLE_POSE.tilt,
            key,
          });
        } else {
          const scale = DOLPHIN_SIZE * size;
          const pivot = DOLPHIN_JOINT;
          const sunk = { ...spot, y: spot.y - CARRY_SINK * scale };
          placed.push({
            kind: 'dolphin',
            ...sunk,
            yaw,
            scale,
            lean: DOLPHIN_LEAN,
            tilt: CARRY_TILT,
            pivot,
            key,
          });
          const at = posed(
            [RIDER_AT.along, RIDER_AT.up],
            { scale, tilt: CARRY_TILT, yaw, lean: DOLPHIN_LEAN },
            pivot,
          );
          placed.push({
            kind: 'explorer',
            player: item.rider.player,
            habitat: 'land',
            x: spot.x + at.x,
            y: sunk.y + at.y,
            z: spot.z + at.z,
            yaw: swing(seed, ON_TILE.yawRange * 2),
            scale: RIDER_AT.scale * size,
            bob: spot.bob,
            key: explorerKey(item.rider.id),
            on: key,
          });
        }

        // 腳下的水紋圈（不論載不載人）：平放在水面，中心在身體中段，和海豚同一個起伏
        {
          // 圈的中心（沿著身體、橫向）換成世界座標：身體朝 yaw 轉
          const along = DOLPHIN_RIPPLE.centerX * size;
          const side = DOLPHIN_RIPPLE.centerZ * size;
          placed.push({
            kind: 'ripple',
            ...spot,
            x: spot.x + Math.cos(yaw) * along + Math.sin(yaw) * side,
            z: spot.z - Math.sin(yaw) * along + Math.cos(yaw) * side,
            yaw,
            scale: size,
            key: key === undefined ? undefined : rippleKey(key),
          });
        }
      } else if (item.type === 'swimmer') {
        placed.push({
          kind: 'explorer',
          player: item.player,
          habitat: 'sea',
          ...spot,
          yaw: swing(seed, ON_TILE.yawRange * 2),
          scale: ON_TILE.scale * size,
          key: explorerKey(item.id),
        });
      } else {
        const shift = SEA_SHIFT[item.type];
        placed.push({
          kind: item.type,
          ...spot,
          x: spot.x + shift.x * size,
          z: spot.z + shift.z * size,
          yaw: swing(seed, SEA_SPIN[item.type]),
          scale: SEA_SIZE[item.type] * size,
          key:
            item.id === undefined
              ? undefined
              : item.type === 'squid'
                ? `squid:${item.id}`
                : `creature:${item.type}:${item.id}`,
        });
      }
    });
  }

  const seated = new Map<number, number>();
  for (const { player, boat, id } of layout.explorers) {
    if (boat === undefined) continue;
    const spot = boatSpots.get(boat);
    if (!spot) throw new Error(`沒有這艘船：${boat}`);
    const seat = seated.get(boat) ?? 0;
    seated.set(boat, seat + 1);
    const along = BOAT_SEATS[seat % BOAT_SEATS.length]! * spot.scale;
    placed.push({
      kind: 'explorer',
      player,
      habitat: 'land',
      x: spot.x + Math.cos(spot.yaw) * along,
      y: spot.y + BOAT_DECK * spot.scale,
      z: spot.z - Math.sin(spot.yaw) * along,
      yaw: spot.yaw,
      scale: 0.9 * spot.scale,
      bob: spot.bob,
      key: explorerKey(id),
      on: boatKey(boat),
    });
  }

  placed.push(...camp(layout.rescued ?? [], heights.isleTop));

  return placed;
}
