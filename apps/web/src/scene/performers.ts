/**
 * 盤面上「正在做事」的棋子：被選到的做提示動作，海豚牌讓海豚浮出來載人。
 * 平常棋子用 instancing 畫；只有做動作的那幾個每格更新，沒選到的完全不動。
 */
import * as THREE from 'three';
import { CELLS, toWorld } from '../board/atlantis';
import { PLAYER_COLORS } from '../paper/palette';
import { DOLPHIN_SIZE, dolphin, explorer, splash, withMark, type Habitat } from '../paper/pieces';
import { CARRY_TILT, rippleKey } from './layout';
import { serpent, shark, whale } from '../paper/seaBodies';
import { SQUID_RING, SQUID_STYLE, squid } from '../paper/squidBody';
import { nearestCenter, peekSpot } from './peekSpot';
import {
  PEEK_RISE_MS,
  SEA_BOB,
  dolphinPose,
  frameAt,
  peekPose,
  sway,
  type DolphinTimes,
  type SwayKind,
} from './motions';

/** 畫面上的一個棋子或板塊，記得自己是誰 */
export interface Actor {
  readonly mesh: THREE.InstancedMesh;
  readonly index: number;
  readonly base: THREE.Matrix4;
  /** 有值表示漂在海上 */
  readonly bob: number | undefined;
  readonly key: string | undefined;
  /** 站在哪塊板塊或坐在哪艘船上 */
  readonly on: string | undefined;
  readonly kind:
    | 'tile'
    | 'boat'
    | 'land'
    | 'sea'
    | 'serpent'
    | 'shark'
    | 'whale'
    | 'squid'
    | 'dolphin'
    | 'still';
  /** 人物的紙色 */
  readonly color: number | undefined;
}

export interface Ride {
  readonly explorer: number;
  readonly color: number;
  /** 帶著自己的海豚一起游時，那隻海豚的編號：演出期間盤面上的那隻先不畫 */
  readonly token?: number | undefined;
  /** 起點加每一步的地面座標 */
  readonly path: readonly { x: number; z: number }[];
  readonly times: DolphinTimes;
}

interface Frames {
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly perSecond: number;
}

const TONGUE = [0, 0, 0.6, 1, 0.5, 0, 0, 0.8, 1, 0.4, 0, 0];

function buildFrames(kind: string, color: number | undefined): Frames | null {
  const loop = (count: number, make: (i: number) => THREE.BufferGeometry) =>
    Array.from({ length: count }, (_, i) => make(i));
  const turn = (i: number, count: number) => (i / count) * Math.PI * 2;
  switch (kind) {
    case 'land':
      return {
        perSecond: 12,
        geometries: loop(8, (i) =>
          withMark(explorer(PLAYER_COLORS[color!]!, 0.65 + Math.sin(turn(i, 8)) * 0.55), color!),
        ),
      };
    case 'serpent':
      return {
        perSecond: 12,
        geometries: loop(12, (i) => serpent({ wave: turn(i, 12), tongue: TONGUE[i]! })),
      };
    case 'shark':
      return {
        perSecond: 14,
        geometries: [0, 0.2, 0.45, 0.62, 0.62, 0.45, 0.2, 0].map((bite) => shark(bite)),
      };
    case 'whale':
      return {
        perSecond: 9,
        geometries: [0.25, 0.6, 1, 1.3, 1.45, 1.35, 0.95, 0.55].map((spray) => whale(spray)),
      };
    case 'squid':
      // 被選到：腕和長觸腕一路蠕動，身子保持不動
      return {
        perSecond: 10,
        geometries: loop(12, (i) =>
          squid(SQUID_STYLE, true, SQUID_RING, { wriggle: turn(i, 12), flare: 0.3 }),
        ),
      };
    default:
      return null;
  }
}

const SWAY: Readonly<Record<Actor['kind'], SwayKind>> = {
  tile: 'tile',
  boat: 'boat',
  land: 'hop',
  sea: 'float',
  serpent: 'still',
  // 鯊魚、鯨魚被選到時在水面上輕輕搖；不往上抬，腳下的水紋要一直留在框線下面
  shark: 'rock',
  whale: 'rock',
  squid: 'rock',
  dolphin: 'rock',
  still: 'still',
};

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
/** 海豚腳下的水紋圈跟著海豚一起藏、一起放回 */
const withRipples = (keys: readonly string[]) =>
  keys.flatMap((key) => (key.startsWith('dolphin:') ? [key, rippleKey(key)] : [key]));
/** 探頭的海豚比游動的再小一點，才放得進一格的後方 */
const PEEK_SIZE = 0.7;
const CELL_CENTERS = CELLS.map(toWorld);
/** 探頭時抬起頭（弧度）、身體中心離海面多高：露出頭、背和背鰭，尾巴留在水下 */
const PEEK_TILT = 0.4;
const PEEK_LIFT = 0.04;
const CLOSE_UP = 1.18;
/** 和其他海上生物一樣往後仰，俯視鏡頭才看得到側面 */
const LEAN = -0.42;

export function createPerformers(
  material: THREE.Material,
  waterMaterial: THREE.Material,
  explorerShapes: readonly Readonly<Record<Habitat, THREE.BufferGeometry>>[],
) {
  const group = new THREE.Group();
  const cache = new Map<string, Frames | null>();
  const framesOf = ({ kind, color }: Actor) => {
    const name = `${kind} ${color ?? ''}`;
    if (!cache.has(name)) cache.set(name, buildFrames(kind, color));
    return cache.get(name)!;
  };

  const solid = (geometry: THREE.BufferGeometry) => {
    // 帶水紋圈的生物：身體用紙、圈用 90% 不透明的水
    const mesh = new THREE.Mesh(
      geometry,
      geometry.groups.length > 0 ? [material, waterMaterial] : material,
    );
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  /** 水花、水紋：整片都是水 */
  const liquid = (geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry, waterMaterial);
    mesh.receiveShadow = true;
    return mesh;
  };

  let actors: readonly Actor[] = [];
  let acting: ReadonlySet<string> = new Set();
  interface Role {
    readonly actor: Actor;
    /** 跟著晃動的中心：自己，或腳下的板塊、船 */
    readonly pivot: THREE.Vector3;
    readonly motion: SwayKind;
    readonly stand: { frames: Frames; mesh: THREE.Mesh } | null;
  }
  let roles: Role[] = [];

  const positionOf = (actor: Actor) => new THREE.Vector3().setFromMatrixPosition(actor.base);

  function restore() {
    for (const { actor, stand } of roles) {
      actor.mesh.setMatrixAt(actor.index, actor.base);
      actor.mesh.instanceMatrix.needsUpdate = true;
      if (stand) group.remove(stand.mesh);
    }
    roles = [];
  }

  function cast() {
    restore();
    const carriers = new Map(
      actors.filter((a) => a.key !== undefined && acting.has(a.key)).map((a) => [a.key!, a]),
    );
    for (const actor of actors) {
      const self = actor.key !== undefined && acting.has(actor.key);
      const carrier = actor.on === undefined ? undefined : carriers.get(actor.on);
      if (!self && !carrier) continue;
      const frames = self ? framesOf(actor) : null;
      let stand: Role['stand'] = null;
      if (frames) {
        const mesh = solid(frames.geometries[0]!);
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        stand = { frames, mesh };
      }
      roles.push({
        actor,
        pivot: positionOf(carrier ?? actor),
        motion: SWAY[(carrier ?? actor).kind],
        stand,
      });
    }
  }

  const matrix = new THREE.Matrix4();
  const step = new THREE.Matrix4();
  /** 這一格畫面裡晃動中的板塊，鍵是格子 */
  const tileMoves = new Map<string, THREE.Matrix4>();
  const euler = new THREE.Euler();

  interface Riding extends Ride {
    readonly dolphin: THREE.Group;
    readonly rider: THREE.Mesh;
    readonly water: THREE.Mesh;
    started: number | null;
  }
  let riding: Riding | null = null;
  /** 這些棋子不畫（被火山蓋掉的人） */
  let concealed: ReadonlySet<string> = new Set();
  /** 演出期間先藏起來的棋子（演出裡用替身演）。同一個棋子可能被兩段演出各藏一次，所以記次數 */
  const veiled = new Map<string, number>();
  const unseen = (key: string | undefined) =>
    key !== undefined && (concealed.has(key) || veiled.has(key));

  function hide(more: readonly string[]) {
    const extra = withRipples(more);
    if (concealed.size === 0 && veiled.size === 0 && extra.length === 0) return;
    for (const actor of actors) {
      if (actor.key === undefined) continue;
      if (!extra.includes(actor.key) && !unseen(actor.key)) continue;
      actor.mesh.setMatrixAt(actor.index, HIDDEN);
      actor.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const dolphinShape = dolphin();
  const splashShape = splash();
  // 打招呼的和載人的是同一個紙偶，看起來才是同一隻
  const greeter = solid(dolphinShape);
  const greeterWater = liquid(splashShape);
  greeter.visible = greeterWater.visible = false;
  group.add(greeter, greeterWater);
  /** 海豚正在向誰探頭 */
  let peeking: { readonly key: string; started: number | null } | null = null;

  function animatePeek(seconds: number, motion: boolean) {
    const friend = peeking && actors.find((actor) => actor.key === peeking!.key);
    greeter.visible = greeterWater.visible = Boolean(friend);
    if (!peeking || !friend) return;
    peeking.started ??= seconds;
    // 關掉動態時直接停在浮出來的樣子：它是「選到誰了」的提示
    const elapsed = motion ? (seconds - peeking.started) * 1000 : PEEK_RISE_MS;
    const { y, sway: lean } = peekPose(elapsed);
    const person = positionOf(friend);
    const surface = person.y;
    const spot = peekSpot(person, nearestCenter(person, CELL_CENTERS));
    greeter.position.set(spot.x, surface + PEEK_LIFT + y, spot.z);
    // 朝右（+x）抬頭是正的角度；左右鏡射後，抬頭的轉向要反過來
    greeter.rotation.set(LEAN, 0, spot.face > 0 ? lean + PEEK_TILT : lean - PEEK_TILT);
    greeter.scale.set(spot.face * PEEK_SIZE, PEEK_SIZE, PEEK_SIZE);
    greeterWater.position.set(greeter.position.x, surface + 0.01, greeter.position.z);
    greeterWater.scale.setScalar(0.9 + (motion ? Math.sin(seconds * 3) * 0.05 : 0));
  }

  function endRide() {
    if (!riding) return;
    group.remove(riding.dolphin, riding.rider, riding.water);
    riding = null;
    // 被藏起來的棋子放回原位
    for (const actor of actors) {
      actor.mesh.setMatrixAt(actor.index, actor.base);
      actor.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 回傳這一格要藏起來的人物：他現在騎在海豚上 */
  function animateRide(seconds: number): readonly string[] {
    if (!riding) return [];
    riding.started ??= seconds;
    const elapsed = (seconds - riding.started) * 1000;
    const pose = dolphinPose(riding.path, elapsed, riding.times);
    if (pose.phase === 'done') {
      endRide();
      return [];
    }
    // 帶著自己的海豚游：每一格的起落點是平常載人的姿勢，半途才抬頭翻躍，接上盤面不跳動
    const carry = riding.token !== undefined;
    const hop = Math.max(0, elapsed - riding.times.surface) / riding.times.step;
    const arc = carry && pose.phase === 'swim' ? Math.sin((hop % 1) * Math.PI) : 1;
    const tilt = carry ? CARRY_TILT + (pose.tilt - CARRY_TILT) * arc : pose.tilt;
    riding.dolphin.position.set(pose.x, pose.y, pose.z);
    riding.dolphin.rotation.set(LEAN, 0, tilt * pose.facing);
    riding.dolphin.scale.set(DOLPHIN_SIZE * pose.facing, DOLPHIN_SIZE, DOLPHIN_SIZE);

    const mounted = pose.phase !== 'surface' || elapsed > riding.times.surface * 0.65;
    const leaving = pose.phase === 'dive' && riding.token === undefined;
    riding.rider.visible = !leaving;
    if (mounted) {
      // 坐在背鰭前面，跟著海豚的角度
      riding.rider.geometry = explorerShapes[riding.color]!.land;
      riding.dolphin.updateMatrix();
      riding.rider.position.set(0.16, 0.34, 0).applyMatrix4(riding.dolphin.matrix);
      riding.rider.rotation.set(0, 0, tilt * pose.facing * 0.5);
      riding.rider.scale.setScalar(1.3);
    } else {
      riding.rider.geometry = explorerShapes[riding.color]!.sea;
      riding.rider.position.set(pose.x, 0.1, pose.z);
      riding.rider.rotation.set(0, 0, 0);
      riding.rider.scale.setScalar(1.3);
    }

    const edge = pose.phase === 'surface' || pose.phase === 'dive';
    riding.water.visible = edge;
    if (edge) {
      riding.water.position.set(pose.x, 0.08, pose.z);
      riding.water.scale.setScalar(1.1 + Math.sin(elapsed / 70) * 0.18);
    }
    if (leaving) return [];
    const { explorer, token } = riding;
    return token === undefined
      ? [`explorer:${explorer}`]
      : [`explorer:${explorer}`, `dolphin:${token}`];
  }

  return {
    group,
    /** 盤面重排後重新指定演員 */
    place(next: readonly Actor[]) {
      for (const { stand } of roles) if (stand) group.remove(stand.mesh);
      roles = [];
      actors = next;
      cast();
    },
    perform(keys: readonly string[]) {
      const next = new Set(keys);
      if (next.size === acting.size && keys.every((key) => acting.has(key))) return;
      acting = next;
      cast();
    },
    /** 海豚在這個人物旁邊探頭；null 是收起來。同一個人不重新冒出來 */
    peek(key: string | null) {
      if (key === (peeking?.key ?? null)) return;
      peeking = key === null ? null : { key, started: null };
    },
    conceal(keys: readonly string[]) {
      concealed = new Set(withRipples(keys));
    },
    /** 有棋子正被演出藏著 */
    hasVeil: () => veiled.size > 0,
    /**
     * 全部放回去。演出都收場了還藏著的棋子（演出被打斷、沒人來放回去）用這個救回來，
     * 不然那隻會一直消失，直到下一次剛好重排。
     */
    unveilAll() {
      if (veiled.size === 0) return;
      const keys = new Set(veiled.keys());
      veiled.clear();
      for (const actor of actors) {
        if (actor.key === undefined || !keys.has(actor.key) || concealed.has(actor.key)) continue;
        actor.mesh.setMatrixAt(actor.index, actor.base);
        actor.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    /**
     * 暫時藏起這些棋子（連被選到時的替身也藏），回傳「放回去」的函式。
     * 每段演出只放回自己藏的；兩段演出重疊時，不會把對方還在演的棋子提早放出來。
     */
    veil(keys: readonly string[]) {
      const mine = [...new Set(withRipples(keys))];
      for (const key of mine) veiled.set(key, (veiled.get(key) ?? 0) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        for (const key of mine) {
          const left = (veiled.get(key) ?? 1) - 1;
          if (left > 0) {
            veiled.set(key, left);
            continue;
          }
          veiled.delete(key);
          if (concealed.has(key)) continue;
          for (const actor of actors) {
            if (actor.key !== key) continue;
            actor.mesh.setMatrixAt(actor.index, actor.base);
            actor.mesh.instanceMatrix.needsUpdate = true;
          }
        }
      };
    },
    ride(next: Ride) {
      endRide();
      const body = new THREE.Group();
      body.add(solid(dolphinShape));
      const rider = solid(explorerShapes[next.color]!.sea);
      const water = liquid(splashShape);
      group.add(body, rider, water);
      riding = { ...next, dolphin: body, rider, water, started: null };
    },
    /**
     * 在海浪起伏算完之後呼叫；motion 關掉時全部停在原位。
     * 回傳晃動中板塊的位移，鋪在上面的框線要跟著動。
     */
    update(seconds: number, motion: boolean): ReadonlyMap<string, THREE.Matrix4> {
      tileMoves.clear();
      if (!motion) {
        endRide();
        for (const { actor, stand } of roles) {
          if (stand) stand.mesh.visible = false;
          actor.mesh.setMatrixAt(actor.index, actor.base);
          actor.mesh.instanceMatrix.needsUpdate = true;
        }
        hide([]);
        animatePeek(seconds, false);
        return tileMoves;
      }
      for (const { actor, pivot, motion: kind, stand } of roles) {
        // 演出裡用替身演的棋子：真的那份和被選到時的替身都不畫
        if (unseen(actor.key)) {
          if (stand) stand.mesh.visible = false;
          continue;
        }
        const { roll, pitch, lift } = sway(kind, seconds);
        const wave = actor.bob === undefined ? 0 : Math.sin(seconds * 1.6 + actor.bob) * SEA_BOB;
        // 繞著中心傾斜，再抬高
        matrix.makeTranslation(pivot.x, pivot.y + lift + wave, pivot.z);
        matrix.multiply(step.makeRotationFromEuler(euler.set(pitch, 0, roll)));
        // 被選到的生物稍微放大，嘴巴、舌頭、水柱才看得清楚
        if (stand && actor.kind !== 'land')
          matrix.multiply(step.makeScale(CLOSE_UP, CLOSE_UP, CLOSE_UP));
        matrix.multiply(step.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
        if (actor.kind === 'tile' && actor.key !== undefined) {
          tileMoves.set(actor.key.slice('tile:'.length), matrix.clone());
        }
        matrix.multiply(actor.base);
        if (stand) {
          stand.mesh.visible = true;
          stand.mesh.geometry =
            stand.frames.geometries[
              frameAt(seconds, stand.frames.perSecond, stand.frames.geometries.length)
            ]!;
          stand.mesh.matrix.copy(matrix);
          stand.mesh.matrixWorldNeedsUpdate = true;
          actor.mesh.setMatrixAt(actor.index, HIDDEN);
        } else {
          actor.mesh.setMatrixAt(actor.index, matrix);
        }
        actor.mesh.instanceMatrix.needsUpdate = true;
      }
      hide(animateRide(seconds));
      animatePeek(seconds, true);
      return tileMoves;
    },
    /** 頭頂形狀開關變了：揮手的人物要重新建 */
    rebuildFrames() {
      for (const [name, frames] of cache) {
        if (!name.startsWith('land ')) continue;
        for (const geometry of frames?.geometries ?? []) geometry.dispose();
        cache.delete(name);
      }
    },
    dispose() {
      for (const frames of cache.values()) {
        for (const geometry of frames?.geometries ?? []) geometry.dispose();
      }
      dolphinShape.dispose();
      splashShape.dispose();
    },
  };
}
