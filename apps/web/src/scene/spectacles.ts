/** 翻出板塊時的大場面：大漩渦把東西捲走、火山從海中隆起噴發。 */
import * as THREE from 'three';
import {
  VOLCANO_HEIGHT,
  foamRing,
  lavaPlume,
  lavaRock,
  plank,
  smokePuff,
  starBurst,
  volcano,
  whirlpoolRings,
} from '../paper/spectacle';
import { PALETTE } from '../paper/palette';
import { DOLPHIN_LEAN } from './layout';
import {
  SERPENT_REST_CURL,
  SERPENT_SIZE,
  SHARK_REST,
  WHALE_REST,
  serpent,
  shark,
  sharkFin,
  whale,
  whaleCruise,
} from '../paper/seaBodies';
import { SQUID_RING, SQUID_STYLE, squid } from '../paper/squidBody';
import {
  along,
  arc,
  clashPose,
  easeInOut,
  ejecta,
  swirl,
  travelPose,
  type TravelTimes,
  volcanoPose,
  whirlpoolPose,
  type ClashTimes,
  type VolcanoTimes,
  type WhirlpoolTimes,
} from './motions';

/** 盤面重排前拍下來的東西，演出時由這裡接手 */
export interface Ghost {
  /** explorer:3、boat:1、creature:shark:0、tile:格子 */
  readonly key: string;
  readonly geometry: THREE.BufferGeometry;
  readonly base: THREE.Matrix4;
  readonly isTile: boolean;
}

interface Center {
  readonly x: number;
  readonly z: number;
}

interface Act {
  readonly group: THREE.Group;
  /** 回傳 false 表示演完了，可以整組收掉 */
  update(elapsed: number): boolean;
}

export type SeaCreature = 'serpent' | 'shark' | 'whale';
/** 攻擊與被擊退的演出主角：三種海中生物，或巨型烏賊 */
export type Hunter = SeaCreature | 'squid';

/** 一個棋子走一趟：人跳、船航行、生物潛行 */
export interface TravelPlan {
  readonly key: string;
  readonly role: 'explorer' | 'boat' | 'creature' | 'dolphin';
  readonly creature?: SeaCreature;
  /** 打出潛行板塊：潛下去再浮上來；沒有就是平常在海面游 */
  readonly dive?: boolean;
  /** 途中經過的格子中心 */
  readonly via: readonly Center[];
  readonly from: 'land' | 'sea' | 'boat' | 'safe';
  readonly to: 'land' | 'sea' | 'boat' | 'safe';
  /** 船載著一起走的人物（explorer:3） */
  readonly riders: readonly string[];
  readonly times: TravelTimes;
}

export const travelMillis = (plans: readonly TravelPlan[]) =>
  Math.max(
    0,
    ...plans.map(({ times, via }) => times.lead + times.leg * (via.length + 1) + times.tail),
  );

/** travelPose 用的角色：海豚一躍而過，姿勢按「人一格一跳」算，弧線另外畫 */
const isSquid = (plan: TravelPlan) => plan.role === 'creature' && plan.key.startsWith('squid:');

const poseRole = (plan: TravelPlan) =>
  plan.role === 'creature' && !plan.dive
    ? isSquid(plan)
      ? 'explorer'
      : 'cruiser'
    : plan.role === 'explorer' && plan.to === 'safe'
      ? 'rescue'
      : plan.role === 'dolphin'
        ? plan.dive
          ? 'creature'
          : 'explorer'
        : plan.role;

/** 海豚躍出的高度：跳得越遠弧越高，但不超過這個上限 */
const LEAP = { base: 0.35, perUnit: 0.07, max: 0.9, pitch: 0.7 } as const;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** 讓 t 在 from 到 to 之間從 0 走到 1 */
const span = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));

/** 開局放棋子時，從多高的地方落下 */
const PLACE_HEIGHT = 1.4;

/** 鯊魚躍出後落水，整隻往下沉多深才完全看不見（鯊魚紙偶高約 1.9） */
const SHARK_DEPTH = 2.6;
/** 鯨魚游動時尾鰭上下拍的幅度（描圖座標單位；頻率在 travelAct，慢慢拍） */
const WHALE_FLAP = 1;
/** 鯨魚游動時全身前後晃的角度（15 度） */
const WHALE_ROCK = (15 * Math.PI) / 180;
/** 全身晃動的頻率（rad/s），比尾鰭拍動（4）快一點 */
const WHALE_ROCK_SPEED = 4.8;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** 船頭該朝的方向：取前後一小段的平均，轉角處才不會一下子甩過去 */
function bowHeading(route: readonly Center[], progress: number) {
  const spread = 0.04;
  let sx = 0;
  let sz = 0;
  for (const p of [progress - spread, progress, progress + spread]) {
    const { heading } = along(route, p);
    sx += Math.cos(heading);
    sz += Math.sin(heading);
  }
  return Math.atan2(sz, sx);
}

/** 鯊魚咬人的口數：開闔得快，每個被吃的人至少三口 */
const bitesOf = (eaten: number) => Math.max(1, eaten) * 3;
const BITES = [0, 0.2, 0.45, 0.62, 0.62, 0.45, 0.2, 0];
const SPRAYS = [0.25, 0.6, 1, 1.3, 1.45, 1.35, 0.95, 0.55];
const SERPENT_TONGUE = [0, 0, 0.6, 1, 0.5, 0, 0, 0.8, 1, 0.4, 0, 0];

const TILE_DEPTH = 2.4;
const ROCKS = 18;
const PUFFS = 9;
const VOLCANO_SIZE = 1.2;

export function createSpectacles(material: THREE.Material, waterMaterial: THREE.Material) {
  const group = new THREE.Group();
  const whirl = whirlpoolRings();
  const ripple = foamRing();
  const cone = volcano();
  const plume = lavaPlume();
  const rock = lavaRock();
  const puffs = [smokePuff(PALETTE.smoke), smokePuff(PALETTE.smokeLight)];
  const plankShape = plank();
  const star = starBurst();

  const solid = (geometry: THREE.BufferGeometry, parent: THREE.Group) => {
    // 帶水紋圈的生物：身體用紙、圈用 90% 不透明的水
    const mesh = new THREE.Mesh(
      geometry,
      geometry.groups.length > 0 ? [material, waterMaterial] : material,
    );
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  /** 水紋、漩渦的圈：整片都是水，不遮影子也不收影子 */
  const liquid = (geometry: THREE.BufferGeometry, parent: THREE.Group) => {
    const mesh = new THREE.Mesh(geometry, waterMaterial);
    parent.add(mesh);
    return mesh;
  };

  /** 替身照原本的位置擺好，回傳每一格要怎麼動 */
  function stand(ghosts: readonly Ghost[], parent: THREE.Group) {
    return ghosts.map((ghost) => {
      const mesh = solid(ghost.geometry, parent);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(ghost.base);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.userData.ghostKey = ghost.key;
      return { ...ghost, mesh, start: new THREE.Vector3().setFromMatrixPosition(ghost.base) };
    });
  }

  const matrix = new THREE.Matrix4();
  const step = new THREE.Matrix4();

  /** 繞著自己的位置轉和縮放，再搬到 to */
  function moveGhost(
    ghost: ReturnType<typeof stand>[number],
    to: { x: number; y: number; z: number },
    turn: number,
    tilt: number,
    scale: number,
  ) {
    matrix.makeTranslation(to.x, to.y, to.z);
    matrix.multiply(step.makeRotationY(turn));
    matrix.multiply(step.makeRotationZ(tilt));
    matrix.multiply(step.makeScale(scale, scale, scale));
    matrix.multiply(step.makeTranslation(-ghost.start.x, -ghost.start.y, -ghost.start.z));
    matrix.multiply(ghost.base);
    ghost.mesh.matrix.copy(matrix);
    ghost.mesh.matrixWorldNeedsUpdate = true;
    ghost.mesh.visible = scale > 0;
  }

  /**
   * 海豚紙片原本就朝鏡頭斜靠著（DOLPHIN_LEAN）。轉向、抬頭低頭要在斜靠的座標裡做，
   * 不然轉到別的方向時，斜靠的軸跟著轉，紙片會歪到奇怪的一側。
   */
  const lean = new THREE.Matrix4();
  const unlean = new THREE.Matrix4();
  function moveDolphin(
    ghost: ReturnType<typeof stand>[number],
    to: { x: number; y: number; z: number },
    turn: number,
    pitch: number,
  ) {
    lean.makeRotationX(DOLPHIN_LEAN);
    unlean.makeRotationX(-DOLPHIN_LEAN);
    matrix.makeTranslation(to.x, to.y, to.z);
    matrix.multiply(lean);
    matrix.multiply(step.makeRotationY(turn));
    matrix.multiply(step.makeRotationZ(pitch));
    matrix.multiply(unlean);
    matrix.multiply(step.makeTranslation(-ghost.start.x, -ghost.start.y, -ghost.start.z));
    matrix.multiply(ghost.base);
    ghost.mesh.matrix.copy(matrix);
    ghost.mesh.matrixWorldNeedsUpdate = true;
    ghost.mesh.visible = true;
  }

  /** 海豚原本朝哪個方向（斜靠座標裡的水平角） */
  function dolphinYaw(ghost: ReturnType<typeof stand>[number]) {
    const e = ghost.base.elements;
    const forward = new THREE.Vector3(e[0]!, e[1]!, e[2]!).applyMatrix4(
      lean.makeRotationX(-DOLPHIN_LEAN),
    );
    return Math.atan2(-forward.z, forward.x);
  }

  function sinkTile(ghost: ReturnType<typeof stand>[number], progress: number, elapsed: number) {
    const wobble = Math.sin(elapsed / 45) * 0.05 * (1 - progress);
    const { x, y, z } = ghost.start;
    moveGhost(ghost, { x, y: y - progress * TILE_DEPTH, z }, 0, wobble, progress >= 1 ? 0 : 1);
  }

  /**
   * 掉進海裡的人：板塊還在往下沉的時候，站在上面的人（陸地外形）就先收掉，
   * 換成游泳的樣子從水下浮到水面，比生物先浮出來；沒有游泳替身時照舊跟著板塊沉
   */
  function surfaceSwimmers(
    people: readonly ReturnType<typeof stand>[number][],
    swimmers: readonly ReturnType<typeof stand>[number][],
    elapsed: number,
    sinkMs: number,
  ) {
    const bob = swimmers.length > 0;
    for (const ghost of people) {
      if (bob && elapsed >= sinkMs * 0.25) moveGhost(ghost, ghost.start, 0, 0, 0);
      else sinkTile(ghost, easeInOut(elapsed / sinkMs), elapsed);
    }
    swimmers.forEach((ghost, i) => {
      const up = easeInOut(span(elapsed, sinkMs * 0.2, sinkMs * 0.75));
      const { x, y, z } = ghost.start;
      const sway = Math.sin(elapsed / 260 + i) * 0.1 * up;
      moveGhost(ghost, { x, y: y - 0.55 * (1 - up), z }, 0, sway, up > 0 ? 1 : 0);
    });
  }

  function whirlpoolAct(center: Center, ghosts: readonly Ghost[], times: WhirlpoolTimes): Act {
    const own = new THREE.Group();
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const rings = whirl.rings.map((geometry) => liquid(geometry, sea));
    const waves = [0, 1].map(() => liquid(ripple, sea));
    const cast = stand(ghosts, own);
    // 一個接一個被捲進去
    const lag = cast.filter((g) => !g.isTile).map((_, i, all) => (i / all.length) * 0.3);
    return {
      group: own,
      update(elapsed) {
        const pose = whirlpoolPose(elapsed, times);
        rings.forEach((ring, i) => {
          ring.visible = pose.size > 0;
          ring.scale.set(pose.size, 1, pose.size);
          // 越裡面轉越快
          ring.rotation.y = -pose.spin * (1 + i * 0.75);
        });
        waves.forEach((wave, i) => {
          const t = pose.ripple * 1.35 - i * 0.35;
          wave.visible = t > 0 && t < 1;
          wave.scale.setScalar(0.5 + t * 3);
          wave.position.y = 0.05;
        });
        let next = 0;
        for (const ghost of cast) {
          if (ghost.isTile) {
            sinkTile(ghost, pose.tileDown, elapsed);
            continue;
          }
          const delay = lag[next++]!;
          const t = Math.min(1, Math.max(0, (pose.pull - delay) / (1 - 0.3)));
          const at = swirl(ghost.start, center, pose.phase === 'calm' ? 1 : t);
          moveGhost(ghost, at, -at.turn * 2, Math.sin(at.turn * 2) * 0.35, at.scale);
        }
        return pose.phase !== 'done';
      },
    };
  }

  function volcanoAct(center: Center, ghosts: readonly Ghost[], times: VolcanoTimes): Act {
    const own = new THREE.Group();
    const cast = stand(ghosts, own);
    const mountain = new THREE.Group();
    mountain.position.set(center.x, 0, center.z);
    mountain.scale.setScalar(VOLCANO_SIZE);
    own.add(mountain);
    const body = solid(cone, mountain);
    const fire = solid(plume, mountain);
    const waves = [0, 1, 2].map(() => liquid(ripple, mountain));
    const rocks = Array.from({ length: ROCKS }, () => solid(rock, mountain));
    const smoke = Array.from({ length: PUFFS }, (_, i) => solid(puffs[i % 2]!, mountain));
    return {
      group: own,
      update(elapsed) {
        const pose = volcanoPose(elapsed, times);
        for (const ghost of cast) {
          sinkTile(ghost, pose.tileDown, elapsed);
        }
        const quake = Math.sin(elapsed / 28) * pose.shake;
        body.position.set(quake, -(VOLCANO_HEIGHT + 0.3) * (1 - pose.risen), quake * 0.5);
        body.visible = pose.phase !== 'sink';

        waves.forEach((wave, i) => {
          const t = ((elapsed - times.sink) / 900 - i * 0.33) % 1;
          wave.visible = pose.phase === 'rise' && elapsed - times.sink > i * 300 && t > 0;
          wave.scale.setScalar(1.5 + t * 1.9);
          wave.position.y = 0.06;
        });

        const { burst } = pose;
        const erupting = pose.phase === 'erupt';
        const grow = Math.min(1, Math.max(0, burst / 280));
        const settle = Math.min(
          1,
          Math.max(0, (burst - times.erupt * 0.72) / (times.erupt * 0.28)),
        );
        fire.visible = burst >= 0;
        const flicker = erupting ? 1 + Math.sin(elapsed / 55) * 0.13 : 1;
        // 噴發完留一小簇火舌在火山口
        const tall = grow * (1.9 - settle * 1.4) * flicker;
        const wide = grow * (1.45 - settle * 0.75);
        fire.scale.set(wide, Math.max(0.001, tall), wide);
        fire.rotation.y = elapsed / 400;
        fire.position.set(quake, VOLCANO_HEIGHT + 0.05, quake * 0.5);

        rocks.forEach((mesh, i) => {
          const at = erupting ? ejecta(i, burst, -VOLCANO_HEIGHT) : null;
          mesh.visible = at !== null;
          if (!at) return;
          mesh.position.set(at.x, VOLCANO_HEIGHT + at.y, at.z);
          mesh.scale.setScalar(1.7);
          mesh.rotation.set(burst / 130 + i, burst / 170, i);
        });

        smoke.forEach((mesh, i) => {
          const age = burst / 1000 - 0.15 - i * 0.2;
          mesh.visible = age > 0;
          if (age <= 0) return;
          const lift = Math.min(1, age / 1.9);
          mesh.position.set(
            Math.sin(i * 2.4) * lift * 1.2 + lift * 1.1,
            VOLCANO_HEIGHT + 0.8 + lift * (1.8 + (i % 3) * 0.55),
            Math.cos(i * 2.4) * lift * 0.7 - lift * 0.8,
          );
          // 噴完煙漸漸散掉，只在山頂上方留幾小團
          const left = i % 3 === 0 ? 1 - settle * 0.55 : 1 - settle;
          mesh.scale.setScalar(Math.max(0.001, (0.6 + lift * (1.2 + (i % 2) * 0.45)) * left));
          mesh.rotation.y = i + lift;
        });
        // 火山留在盤面上
        return true;
      },
    };
  }

  // 生物動作用的畫格：身體要跟著動作彎，所以依「姿勢」做，量化後快取重複使用
  const posed = new Map<string, THREE.BufferGeometry>();
  const POSED_MAX = 160;
  const quant = (v: number, step: number) => Math.round(v / step) * step;
  function remember(key: string, make: () => THREE.BufferGeometry) {
    let geometry = posed.get(key);
    if (!geometry) {
      geometry = make();
      posed.set(key, geometry);
      if (posed.size > POSED_MAX) {
        const [oldest] = posed.keys();
        posed.get(oldest!)?.dispose();
        posed.delete(oldest!);
      }
    }
    return geometry;
  }
  /** 幀號：同一組動作裡第幾格（不分正負、超出就繞回） */
  const wrap = (index: number, length: number) => ((Math.floor(index) % length) + length) % length;

  interface Flex {
    readonly arch?: number;
    readonly curl?: number | undefined;
    readonly pitch?: number;
    /** 整隻離開水面：腳下不墊水紋圈 */
    readonly dry?: boolean;
    /** 在海中游動（不是潛行）：鯊魚只露背鰭、鯨魚不噴水；flap 是鯨魚尾鰭上下拍 */
    readonly cruise?: boolean;
    readonly flap?: number;
  }
  /** kind 的第 index 格（咬／噴水／吐舌），再加上身體彎曲 */
  const frame = (kind: SeaCreature, index: number, flex: Flex = {}) => {
    const arch = quant(flex.arch ?? 0, 0.1);
    const pitch = quant(flex.pitch ?? 0, 0.1);
    const dry = flex.dry === true;
    if (flex.cruise && kind === 'shark') return remember('shark:fin', () => sharkFin());
    if (flex.cruise && kind === 'whale') {
      const flap = quant(flex.flap ?? 0, 0.1);
      return remember(`whale:cruise:${flap}`, () => whaleCruise(flap));
    }
    if (kind === 'shark') {
      const i = wrap(index, BITES.length);
      const curl = quant(flex.curl ?? 0, 0.2);
      return remember(`shark:${i}:${arch}:${pitch}:${curl}:${dry}`, () =>
        shark(BITES[i]!, {
          ...SHARK_REST,
          arch: SHARK_REST.arch! + arch,
          pitch: SHARK_REST.pitch! + pitch,
          curl,
          dry,
          pivot: curl ? 0.45 : (SHARK_REST.pivot ?? 0),
        }),
      );
    }
    if (kind === 'whale') {
      const i = wrap(index, SPRAYS.length);
      return remember(`whale:${i}:${arch}:${pitch}:${dry}`, () =>
        whale(SPRAYS[i]!, {
          ...WHALE_REST,
          arch: WHALE_REST.arch! + arch,
          pitch: WHALE_REST.pitch! + pitch,
          dry,
        }),
      );
    }
    const i = wrap(index, SERPENT_TONGUE.length);
    const curl = quant(flex.curl ?? SERPENT_REST_CURL, 0.15);
    // 纏繞時身體已經盤起來，不再蠕動，少做幾種
    const coiled = curl > 0.8;
    const tongue = SERPENT_TONGUE[i]! > 0.5 ? 1 : 0;
    return coiled
      ? remember(`serpent:coil:${curl}:${tongue}:${dry}`, () => serpent({ tongue, curl, dry }))
      : remember(`serpent:${i}:${curl}:${dry}`, () =>
          serpent({
            wave: (i / SERPENT_TONGUE.length) * Math.PI * 2,
            tongue: SERPENT_TONGUE[i]!,
            curl,
            dry,
          }),
        );
  };

  /** 烏賊：腕的開合（−1 收攏、+1 張開）和蠕動相位（弧度），量化後記起來 */
  const SQUID_WRIGGLES = 8;
  const squidFrame = (flare: number, phase: number | undefined, dry = false) => {
    const f = Math.max(-1, Math.min(1, quant(flare, 0.5)));
    const w =
      phase === undefined ? -1 : wrap((phase / (Math.PI * 2)) * SQUID_WRIGGLES, SQUID_WRIGGLES);
    return remember(`squid:${f}:${w}:${dry}`, () =>
      squid(SQUID_STYLE, !dry, SQUID_RING, {
        flare: f,
        ...(w >= 0 ? { wriggle: (w / SQUID_WRIGGLES) * Math.PI * 2 } : {}),
      }),
    );
  };

  type Standing = ReturnType<typeof stand>[number];

  /** squidHunts：烏賊是演出的主角（吃人、被打飛）；否則場上的烏賊是被鯨魚撞走的 thrown */
  function cast(ghosts: readonly Ghost[], parent: THREE.Group, squidHunts = false) {
    const all = stand(ghosts, parent);
    const by = (prefix: string) => all.filter((g) => g.key.startsWith(prefix));
    return {
      hunter: (by('creature:')[0] ?? (squidHunts ? by('squid:')[0] : undefined)) as
        Standing | undefined,
      thrown: squidHunts ? [] : by('squid:'),
      boats: by('boat:'),
      people: by('explorer:'),
      tiles: all.filter((g) => g.isTile),
    };
  }

  /** 圍著受害者擴散的水紋；starts 是各圈在動作進行到哪一刻才開始 */
  function rippleAt(
    waves: readonly THREE.Mesh[],
    t: number,
    starts: readonly number[],
    len = 0.35,
  ) {
    waves.forEach((wave, i) => {
      const u = (t - (starts[i] ?? 1)) / len;
      wave.visible = u > 0 && u < 1;
      wave.scale.setScalar(0.5 + u * 2.2);
      wave.position.y = 0.05;
    });
  }

  const REST = { x: -0.32, z: 0.22 };
  const COIL_CURL = 2.3;
  const WRECK_AT: Readonly<Record<SeaCreature, number>> = { whale: 0.4, serpent: 0.55, shark: 1 };

  /** 生物游過去，咬船、撞船、纏人、吃人 */
  function attackAct(
    kind: SeaCreature,
    route: readonly Center[],
    ghosts: readonly Ghost[],
    fallen: ReadonlySet<string>,
    times: ClashTimes,
    arrivals: ReadonlyMap<string, readonly Center[]>,
  ): Act {
    const own = new THREE.Group();
    const { hunter, boats, people, thrown } = cast(ghosts, own);
    const target = route.at(-1)!;
    const lunge = route.length > 1;
    const sea = new THREE.Group();
    sea.position.set(target.x, 0.01, target.z);
    own.add(sea);
    const waves = [0, 1, 2].map(() => liquid(ripple, sea));
    const planks = Array.from({ length: boats.length > 0 ? 9 : 0 }, () => solid(plankShape, sea));
    const home = hunter?.start ?? new THREE.Vector3(target.x, 0.1, target.z);
    const rest = lunge ? { x: target.x + REST.x, z: target.z + REST.z } : home;
    const trail = lunge ? [...route.slice(0, -1), rest] : [{ x: home.x, z: home.z }];
    const heading = lunge ? along(trail, 1).heading : 0;
    const eaten = people.filter((g) => !fallen.has(g.key));
    const dropped = people.filter((g) => fallen.has(g.key));
    const coil0 = Math.atan2(rest.z - target.z, rest.x - target.x);
    const unit = hunter ? new THREE.Vector3().setFromMatrixScale(hunter.base).x : 1;
    // 自己游進生物那一格的人：先沿路游過去，下口時才在那一格（不然看起來像吃到隔壁格的人）
    const landing = (person: (typeof people)[number], i: number) => {
      const a = i * 2.4 + 0.8;
      return {
        x: target.x + Math.cos(a) * 0.26,
        y: person.start.y,
        z: target.z + Math.sin(a) * 0.26,
      };
    };
    const lands = new Map(people.map((person, i) => [person, landing(person, i)]));

    return {
      group: own,
      update(elapsed) {
        const pose = clashPose(elapsed, times);
        const s = pose.strike;
        /** 這個人此刻的「原位」：游過來的人先沿路走到那一格，其他人原地不動 */
        const spot = (person: (typeof people)[number]) => {
          const land = lands.get(person)!;
          const via = arrivals.get(person.key);
          if (!via) return person.start;
          const u = easeInOut(pose.glide);
          const trail = [{ x: person.start.x, z: person.start.z }, ...via.slice(0, -1), land];
          const here = along(trail, u);
          return { x: here.x, y: person.start.y + arc(u) * 0.3, z: here.z };
        };
        const glide = kind === 'shark' ? pose.glide ** 1.8 : easeInOut(pose.glide);

        // 攻擊的生物
        let at = { x: rest.x, z: rest.z, y: home.y };
        let turn = heading;
        let tilt = 0;
        let lift = 0;
        let size = 1;
        let flex: Flex = {};
        if (hunter && lunge && pose.phase === 'approach') {
          const step = along(trail, glide);
          const fade = 1 - glide;
          // 海蛇一路扭著游，身體跟著左右彎
          const swim = Math.sin(glide * Math.PI * 7);
          const snake = kind === 'serpent' ? swim * 0.2 * fade : 0;
          at = {
            x: step.x + (hunter.start.x - trail[0]!.x) * fade - Math.sin(step.heading) * snake,
            z: step.z + (hunter.start.z - trail[0]!.z) * fade - Math.cos(step.heading) * snake,
            y: home.y,
          };
          turn = step.heading;
          if (kind === 'serpent') flex = { curl: SERPENT_REST_CURL + swim * 0.3 * fade };
          // 鯊魚甩著尾巴游：身體在水平面左右彎
          if (kind === 'shark') flex = { curl: Math.sin(glide * Math.PI * 9) * 0.3 * fade };
        } else if (kind === 'whale') {
          const rear =
            s < 0.3
              ? easeInOut(s / 0.3) * 0.65
              : s < 0.42
                ? 0.65 - ((s - 0.3) / 0.12) * 0.8
                : -0.15 * (1 - span(s, 0.42, 0.7));
          tilt = rear;
          lift = Math.max(0, rear) * 0.4;
          size = 1 + 0.12 * Math.sin(span(s, 0.3, 0.6) * Math.PI);
          // 抬頭時身體往後仰成弧、砸下去時整條往前拱
          flex = { arch: rear > 0 ? -0.5 * (rear / 0.65) : 0.9 * (-rear / 0.15) * 0.4 };
        } else if (kind === 'serpent') {
          // 繞著獵物盤旋、越纏越緊：身體本身彎成圈，圈心就是獵物
          const tighten = easeInOut(span(s, 0, 0.4));
          const curl = SERPENT_REST_CURL + (COIL_CURL - SERPENT_REST_CURL) * tighten;
          const ring = (SERPENT_SIZE / curl) * unit;
          const near = Math.hypot(rest.x - target.x, rest.z - target.z);
          const radius = near + (ring - near) * easeInOut(span(s, 0, 0.3));
          const a = coil0 - s * Math.PI * 5;
          at = {
            x: target.x + Math.cos(a) * radius,
            z: target.z + Math.sin(a) * radius,
            y: home.y,
          };
          // 頭朝繞行的方向；一開始從游過來的方向慢慢轉過去，不要突然轉
          const around = Math.atan2(-Math.cos(a), -Math.sin(a));
          const diff = Math.atan2(Math.sin(around - heading), Math.cos(around - heading));
          turn = heading + diff * easeInOut(span(s, 0, 0.3));
          size = 1 + 0.08 * Math.sin(s * Math.PI);
          flex = { curl };
        } else {
          // 鯊魚啃人：嘴快快地開闔（每個人至少咬三口），整隻用力左右甩、上下點
          const chomp = Math.sin(((s * bitesOf(eaten.length)) % 1) * Math.PI);
          const rage = easeInOut(span(s, 0, 0.12)) * (1 - easeInOut(span(s, 0.9, 1)));
          const thrash = Math.sin(s * Math.PI * 16) * rage;
          tilt = 0.5 * chomp * rage;
          turn = heading + 0.45 * thrash;
          // 咬下去時頭甩一下，身體跟著拱、左右扭
          flex = { arch: 0.25 * chomp * rage, curl: 0.4 * thrash };
        }
        if (hunter) {
          const index =
            kind === 'whale'
              ? s >= 0.28
                ? (elapsed / 90) % SPRAYS.length
                : 0
              : kind === 'shark'
                ? pose.phase === 'strike'
                  ? ((s * bitesOf(eaten.length)) % 1) * BITES.length
                  : 0
                : ((elapsed / 1000) * 12) % SERPENT_TONGUE.length;
          hunter.mesh.geometry = frame(kind, index, { ...flex, dry: lift > 0.05 });
          moveGhost(hunter, { ...at, y: at.y + lift }, turn, tilt, size);
        }

        // 船：撞飛或纏碎，被打碎的木板往四面飛
        const wreckAt = WRECK_AT[kind];
        boats.forEach((boat) => {
          const u = span(s, wreckAt, 1);
          if (kind === 'whale') {
            moveGhost(
              boat,
              { x: boat.start.x, y: boat.start.y + arc(u) * 1.5, z: boat.start.z },
              u * 6,
              u * 2.4,
              1 - easeInOut(span(u, 0.65, 1)),
            );
          } else {
            const shake = Math.sin(s * 70) * 0.15 * span(s, 0.2, 0.55);
            moveGhost(
              boat,
              {
                x: boat.start.x,
                y: boat.start.y - easeInOut(span(s, 0.6, 1)) * 1.2,
                z: boat.start.z,
              },
              0,
              shake,
              1 - easeInOut(span(s, 0.55, 0.8)),
            );
          }
        });
        // 被鯨魚撞走的烏賊：和被撞飛的船一樣拋起、旋轉、縮小消失
        thrown.forEach((squid) => {
          const u = span(s, WRECK_AT.whale, 1);
          moveGhost(
            squid,
            { x: squid.start.x, y: squid.start.y + arc(u) * 1.6, z: squid.start.z },
            u * 7,
            u * 2.6,
            1 - easeInOut(span(u, 0.6, 1)),
          );
        });
        planks.forEach((mesh, i) => {
          const boat = boats[i % boats.length]!;
          const flying = ejecta(i, Math.max(0, (s - wreckAt) * times.strike), -0.15);
          mesh.visible = s > wreckAt && flying !== null;
          if (!flying) return;
          mesh.position.set(
            boat.start.x - target.x + flying.x * 0.5,
            0.2 + flying.y * 0.35,
            boat.start.z - target.z + flying.z * 0.5,
          );
          mesh.rotation.set(elapsed / 120 + i, elapsed / 150, i);
        });

        // 落水但沒死的人：跟著船被拋起，落到海面後等著
        dropped.forEach((person) => {
          const u = span(s, wreckAt, 0.85);
          const down = span(u, 0.85, 1) * (person.start.y - 0.08);
          const at0 = spot(person);
          moveGhost(
            person,
            { x: at0.x, y: at0.y + arc(u) * 1.1 - down, z: at0.z },
            0,
            Math.sin(u * Math.PI * 4) * 0.4 * (1 - u),
            1,
          );
        });

        // 被吃掉或拖下水的人
        eaten.forEach((person, i) => {
          const at0 = spot(person);
          if (kind === 'serpent') {
            const t = span(s, 0.35, 0.95);
            const swirled = swirl(at0, target, t);
            moveGhost(
              person,
              swirled,
              -swirled.turn * 2,
              Math.sin(swirled.turn * 2) * 0.35,
              swirled.scale,
            );
          } else {
            const gone = 0.2 + (0.7 * (i + 1)) / eaten.length;
            const pull = easeInOut(span(s, gone - 0.18, gone));
            const mouth = hunter
              ? { x: at.x, y: home.y + 0.1, z: at.z }
              : { x: target.x, y: home.y, z: target.z };
            moveGhost(
              person,
              {
                x: at0.x + (mouth.x - at0.x) * pull,
                y: at0.y + (mouth.y - at0.y) * pull,
                z: at0.z + (mouth.z - at0.z) * pull,
              },
              pull * 2,
              Math.sin(s * 40 + i) * 0.25 * (1 - pull),
              s >= gone ? 0 : 1 - 0.7 * pull,
            );
          }
        });

        const starts =
          kind === 'whale'
            ? [0.4, 0.52, 0.64]
            : kind === 'serpent'
              ? [0.25, 0.5, 0.75]
              : eaten.slice(0, 3).map((_, i) => 0.2 + (0.7 * (i + 1)) / eaten.length - 0.1);
        rippleAt(waves, s, starts);
        return pose.phase !== 'done';
      },
    };
  }

  /** 一條紙片接成的長觸手：從身下伸出去，捲住人再收回來 */
  const TENTACLE_SEGMENTS = 12;
  function tentacleOf(parent: THREE.Group) {
    // 觸手自己用一般的紙色材質：共用的紙材質要頂點帶 surface 權重，一條素色的紙帶用不到
    const strip = new THREE.MeshLambertMaterial({ color: SQUID_STYLE.armAlt ?? '#ff917c' });
    const geometry = new THREE.BoxGeometry(1, 0.1, 0.12);
    const segments = Array.from({ length: TENTACLE_SEGMENTS }, () => {
      const mesh = new THREE.Mesh(geometry, strip);
      mesh.castShadow = true;
      mesh.rotation.order = 'YZX';
      mesh.visible = false;
      parent.add(mesh);
      return mesh;
    });
    type Point = { x: number; y: number; z: number };
    return {
      hide() {
        for (const mesh of segments) mesh.visible = false;
      },
      /** from 是根（烏賊身下），tip 是伸到的位置；wiggle 是扭動的時間 */
      lay(from: Point, tip: Point, wiggle: number, slack: number) {
        const dx = tip.x - from.x;
        const dz = tip.z - from.z;
        const flat = Math.hypot(dx, dz) || 1;
        const side = { x: -dz / flat, z: dx / flat };
        const at = (u: number): Point => {
          const bend = Math.sin(u * Math.PI) * slack * flat * Math.sin(wiggle * 9 + u * 5);
          return {
            x: from.x + dx * u + side.x * bend,
            y: from.y + (tip.y - from.y) * u + Math.sin(u * Math.PI) * 0.3,
            z: from.z + dz * u + side.z * bend,
          };
        };
        segments.forEach((mesh, i) => {
          const a = at(i / TENTACLE_SEGMENTS);
          const b = at((i + 1) / TENTACLE_SEGMENTS);
          const sx = b.x - a.x;
          const sz = b.z - a.z;
          const length = Math.hypot(sx, sz, b.y - a.y);
          mesh.visible = length > 0.001;
          mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
          mesh.rotation.set(0, -Math.atan2(sz, sx), Math.atan2(b.y - a.y, Math.hypot(sx, sz)));
          const thin = 1 - 0.6 * (i / TENTACLE_SEGMENTS);
          mesh.scale.set(length * 1.08, thin, thin);
        });
      },
    };
  }

  /**
   * 烏賊抓人：腕那一面朝向獵物，噴射游過去，腕猛地張開，把人一個個拉到身下吞掉，
   * 吞一口身體就鼓一下、腕收攏。獵物不一定在烏賊那一格（相鄰的陸地也抓得到）。
   */
  function squidAttackAct(
    route: readonly Center[],
    ghosts: readonly Ghost[],
    times: ClashTimes,
  ): Act {
    const own = new THREE.Group();
    const { hunter, people } = cast(ghosts, own, true);
    const target = route.at(-1)!;
    const lunge = route.length > 1;
    const sea = new THREE.Group();
    sea.position.set(target.x, 0.01, target.z);
    own.add(sea);
    const waves = [0, 1, 2].map(() => liquid(ripple, sea));
    const home = hunter?.start ?? new THREE.Vector3(target.x, 0.1, target.z);
    // 烏賊自己在格子裡的偏移（SEA_SHIFT）一路保留，免得演完跳一下
    const shift = { x: home.x - route[0]!.x, z: home.z - route[0]!.z };
    const trail = route.map((p) => ({ x: p.x + shift.x, z: p.z + shift.z }));
    const end = trail.at(-1)!;
    const prey = people.length
      ? {
          x: people.reduce((sum, g) => sum + g.start.x, 0) / people.length,
          z: people.reduce((sum, g) => sum + g.start.z, 0) / people.length,
        }
      : end;
    const reach = Math.hypot(prey.x - end.x, prey.z - end.z);
    const lean = reach > 0.05 ? { x: (prey.x - end.x) / reach, z: (prey.z - end.z) / reach } : null;
    // 腕在模型的 +x 側：腕朝獵物，沒有獵物方向就維持游來的方向
    const aim = lean ? -Math.atan2(lean.z, lean.x) : null;
    const baseYaw = hunter ? Math.atan2(hunter.base.elements[8]!, hunter.base.elements[0]!) : 0;
    const legs = Math.max(1, trail.length - 1);
    const arrive = lunge ? angleDiff(bowHeading(trail, 1) + Math.PI, baseYaw) : 0;
    const grab = aim === null ? arrive : angleDiff(aim, baseYaw);
    const gone = (i: number) => 0.25 + (0.65 * (i + 1)) / people.length;
    // 每個被抓的人各有一條長觸手：伸過去、捲住、拉回來
    const reachers = people.map(() => tentacleOf(own));
    const REACH_LEAD = 0.38;

    return {
      group: own,
      update(elapsed) {
        const pose = clashPose(elapsed, times);
        const s = pose.strike;
        const seconds = elapsed / 1000;
        let at = { x: end.x, z: end.z };
        let turn = arrive;
        let flare = 0.3;
        let size = 1;

        if (hunter && lunge && pose.phase === 'approach') {
          // 一格一格噴射：先收攏腕猛推，滑行時減速、腕再張開
          const g = pose.glide;
          const leg = Math.min(legs - 1, Math.floor(g * legs));
          const legPhase = clamp01(g * legs - leg);
          const jet = (leg + (1 - (1 - legPhase) ** 2.6)) / legs;
          const spot = along(trail, jet);
          at = { x: spot.x, z: spot.z };
          turn = angleDiff(bowHeading(trail, jet) + Math.PI, baseYaw) * easeInOut(span(g, 0, 0.12));
          flare =
            legPhase < 0.45
              ? -1
              : legPhase < 0.8
                ? -1 + 2 * span(legPhase, 0.45, 0.8)
                : 1 - 2 * span(legPhase, 0.92, 1);
        } else if (hunter) {
          // 轉身讓腕對著獵物，身體往獵物那邊探出去一點
          const swing = easeInOut(span(s, 0, 0.2));
          turn = arrive + angleDiff(grab, arrive) * swing;
          const lungeIn = lean
            ? swing * (1 - easeInOut(span(s, 0.9, 1))) * Math.min(0.3, reach * 0.4)
            : 0;
          at = { x: end.x + (lean?.x ?? 0) * lungeIn, z: end.z + (lean?.z ?? 0) * lungeIn };
          // 腕張到最開、一路抖，最後一個人吞下去才收攏
          const lastGone = gone(people.length - 1);
          flare =
            s < 0.2
              ? 0.3 + 0.7 * easeInOut(span(s, 0, 0.2))
              : s < lastGone
                ? 0.85 + 0.15 * Math.sin(s * 40)
                : -1 + 1.3 * easeInOut(span(s, lastGone + 0.12, 1));
          const gulp = people.reduce((sum, _p, i) => {
            const g = gone(i);
            return sum + Math.sin(Math.PI * span(s, g, g + 0.12));
          }, 0);
          size = 1 + 0.1 * Math.min(1, gulp);
        }
        if (hunter) {
          hunter.mesh.geometry = squidFrame(flare, seconds * (pose.phase === 'strike' ? 14 : 6));
          moveGhost(hunter, { x: at.x, y: home.y, z: at.z }, turn, 0, size);
        }

        // 被抓的人：從原地拋起、被腕拉到烏賊身下，縮小消失
        people.forEach((person, i) => {
          const done = gone(i);
          const pull = easeInOut(span(s, done - 0.2, done));
          const mouth = { x: at.x, y: home.y + 0.1, z: at.z };
          const now = {
            x: person.start.x + (mouth.x - person.start.x) * pull,
            y: person.start.y + (mouth.y - person.start.y) * pull + arc(pull) * 0.5,
            z: person.start.z + (mouth.z - person.start.z) * pull,
          };
          moveGhost(
            person,
            now,
            pull * 2.5,
            Math.sin(s * 40 + i) * 0.3 * (1 - pull),
            s >= done ? 0 : 1 - 0.7 * pull,
          );
          // 觸手：從身下伸向人，抓住後尖端跟著人被拉回來
          const w = span(s, done - REACH_LEAD, done);
          const out = 1 - (1 - span(w, 0, 0.4)) ** 3;
          if (hunter && s > done - REACH_LEAD && s < done) {
            const tip = {
              x: mouth.x + (now.x - mouth.x) * out,
              y: mouth.y + (now.y - mouth.y) * out,
              z: mouth.z + (now.z - mouth.z) * out,
            };
            // 觸手從腕的根部（朝獵物那一側）長出來，才不會被腕蓋住
            const root = {
              x: mouth.x + (lean?.x ?? 0) * 0.25,
              y: mouth.y + 0.05,
              z: mouth.z + (lean?.z ?? 0) * 0.25,
            };
            reachers[i]!.lay(root, tip, seconds + i, 0.16 * (1 - 0.7 * span(w, 0.35, 0.6)));
          } else reachers[i]!.hide();
        });

        rippleAt(
          waves,
          s,
          people.slice(0, 3).map((_p, i) => gone(i) - 0.1),
        );
        return pose.phase !== 'done';
      },
    };
  }

  /** 防禦成功：爆開一顆紙星星，生物被打飛出去，掉進遠處的海裡 */
  function repelAct(
    kind: Hunter,
    center: Center,
    ghosts: readonly Ghost[],
    times: Omit<ClashTimes, 'approach'> & { readonly lead?: number },
  ): Act {
    const own = new THREE.Group();
    const { hunter, people } = cast(ghosts, own, true);
    // 出牌防禦的人先出擊（lead 毫秒）：朝生物跳過去揮一下，才輪到星星和打飛
    const lead = people.length > 0 ? (times.lead ?? 0) : 0;
    const defender = people[0];
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const burst = solid(star, sea);
    const length = Math.hypot(center.x, center.z);
    const dir = length > 0.5 ? { x: -center.x / length, z: -center.z / length } : { x: 0, z: 1 };
    const DISTANCE = 2.6;
    const splash = [0, 1].map(() => liquid(ripple, own));

    return {
      group: own,
      update(clock) {
        if (defender && lead > 0) {
          const u = Math.min(1, clock / lead);
          const away = Math.hypot(center.x - defender.start.x, center.z - defender.start.z);
          const reach = Math.min(0.8, away * 0.6) * Math.sin(u * Math.PI) ** 0.7;
          const ux = away > 0 ? (center.x - defender.start.x) / away : 0;
          const uz = away > 0 ? (center.z - defender.start.z) / away : 1;
          moveGhost(
            defender,
            {
              x: defender.start.x + ux * reach,
              y: defender.start.y + 0.35 * Math.sin(u * Math.PI * 2) ** 2 * (u < 1 ? 1 : 0),
              z: defender.start.z + uz * reach,
            },
            0,
            // 出擊時身體朝生物前傾，揮出去之後回正
            -0.45 * Math.sin(u * Math.PI),
            1,
          );
        }
        const waiting = clock < lead;
        const elapsed = Math.max(0, clock - lead);
        const pose = clashPose(elapsed, { approach: 0, ...times });
        const s = pose.strike;
        // 星星先在生物身上爆開，縮掉之後生物才被打飛：不然星星蓋住生物，只看到一顆星
        const pop = span(s, 0, 0.18);
        burst.visible = !waiting && s < 0.34;
        burst.position.y = 0.45;
        burst.scale.setScalar(
          Math.max(0.001, (0.3 + 1.3 * (1 - (1 - pop) ** 3)) * (1 - span(s, 0.2, 0.34))),
        );
        burst.rotation.y = pop * 1.5;

        if (hunter) {
          const u = span(s, 0.22, 1);
          const from = hunter.start;
          const reel = u === 0 && !waiting ? Math.sin(s * 90) * 0.25 : 0;
          const index =
            kind === 'serpent'
              ? (elapsed / 1000) * 12
              : kind === 'shark'
                ? 3
                : (elapsed / 90) % SPRAYS.length;
          const flailing = Math.sin(u * Math.PI * 7);
          // 被打飛的身體順著飛行的弧線：先頭朝上、飛到最高點拱起、落下時頭朝下
          const climb = Math.atan(((2.2 * 4 * (1 - 2 * u)) / (DISTANCE * 1.2)) * 0.9);
          const flying = u > 0 && u < 1;
          hunter.mesh.geometry =
            kind === 'squid'
              ? // 烏賊被打飛：腕張開又收攏地亂揮
                squidFrame(flying ? flailing * 0.9 : 1, (elapsed / 1000) * 12, flying)
              : frame(kind, index, {
                  dry: flying,
                  arch: flying ? 0.3 * Math.sin(u * Math.PI) : 0,
                  curl:
                    kind === 'serpent' && flying
                      ? SERPENT_REST_CURL + 0.5 * Math.sin(u * Math.PI * 3)
                      : undefined,
                });
          moveGhost(
            hunter,
            {
              x: from.x + dir.x * DISTANCE * easeInOut(u),
              y: from.y + arc(u) * 1.7,
              z: from.z + dir.z * DISTANCE * easeInOut(u),
            },
            -Math.atan2(dir.z, dir.x) + reel,
            flying ? climb * 0.8 : 0,
            // 飛起來時放大一點，從遠處也看得到被打飛；快落水才縮回去
            (1 + 0.45 * arc(u)) * (1 - span(u, 0.8, 1)),
          );
          const landing = { x: from.x + dir.x * DISTANCE, z: from.z + dir.z * DISTANCE };
          splash.forEach((wave, i) => {
            const t = (elapsed - (times.strike * 0.92 + i * 120)) / (times.after + 300);
            wave.visible = t > 0 && t < 1;
            wave.position.set(landing.x, 0.06, landing.z);
            wave.scale.setScalar(0.4 + t * 1.8);
          });
        }
        return waiting || pose.phase !== 'done';
      },
    };
  }

  /** 板塊單純沉下去：板塊和上面的人一起沉進海裡，水面散開幾圈水紋 */
  function sinkAct(
    center: Center,
    ghosts: readonly Ghost[],
    swimmerGhosts: readonly Ghost[],
    times: { sink: number; after: number },
  ): Act {
    const own = new THREE.Group();
    const { tiles, people } = cast(ghosts, own);
    const swimmers = stand(swimmerGhosts, own);
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const waves = [0, 1].map(() => liquid(ripple, sea));
    for (const wave of waves) wave.visible = false;
    const length = times.sink + times.after;
    return {
      group: own,
      update(elapsed) {
        const down = easeInOut(elapsed / times.sink);
        for (const ghost of tiles) sinkTile(ghost, down, elapsed);
        surfaceSwimmers(people, swimmers, elapsed, times.sink);
        rippleAt(waves, span(elapsed, times.sink * 0.5, length), [0, 0.25], 0.4);
        return elapsed < length;
      },
    };
  }

  /** 開局放棋子：從上方落下，輕輕彈一下；船落在水面會有水紋 */
  function placeAct(
    center: Center,
    ghosts: readonly Ghost[],
    onWater: boolean,
    times: { drop: number; after: number },
  ): Act {
    const own = new THREE.Group();
    const pieces = stand(ghosts, own);
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const waves = [0, 1].map(() => liquid(ripple, sea));
    for (const wave of waves) wave.visible = false;
    const length = times.drop + times.after;
    return {
      group: own,
      update(elapsed) {
        const fall = span(elapsed, 0, times.drop);
        const settle = span(elapsed, times.drop, length);
        // 越落越快，落地後彈一小下
        const lift =
          PLACE_HEIGHT * (1 - fall * fall) + Math.sin(settle * Math.PI) * 0.1 * (1 - settle);
        for (const piece of pieces) {
          const { x, y, z } = piece.start;
          moveGhost(piece, { x, y: y + lift, z }, 0, 0, 1);
        }
        if (onWater) rippleAt(waves, span(elapsed, times.drop, length), [0, 0.3], 0.6);
        return elapsed < length;
      },
    };
  }

  /** 板塊沉下去，鯊魚或鯨魚從水裡冒出來 */
  function surfaceAct(
    kind: 'shark' | 'whale' | 'boat',
    center: Center,
    ghosts: readonly Ghost[],
    swimmerGhosts: readonly Ghost[],
    times: { sink: number; rise: number; after: number },
  ): Act {
    const own = new THREE.Group();
    const found = cast(ghosts, own);
    const { tiles, people } = found;
    const hunter = kind === 'boat' ? found.boats[0] : found.hunter;
    const swimmers = stand(swimmerGhosts, own);
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const waves = [0, 1, 2].map(() => liquid(ripple, sea));
    for (const wave of waves) wave.visible = false;
    const length = times.sink + times.rise + times.after;
    // 鯊魚躍出後從這個時刻起落水
    // 有人掉進海裡時，生物等人浮上來之後才出現
    const go = swimmers.length > 0 ? 0.8 : 0.6;
    const fallFrom = times.sink * go + 0.8 * (times.sink + times.rise - times.sink * go);

    return {
      group: own,
      update(elapsed) {
        const down = easeInOut(elapsed / times.sink);
        for (const ghost of tiles) sinkTile(ghost, down, elapsed);
        surfaceSwimmers(people, swimmers, elapsed, times.sink);
        const u = span(elapsed, times.sink * go, times.sink + times.rise);
        if (hunter) {
          const { start } = hunter;
          if (kind === 'boat') {
            // 船從水下浮上來，在水面上輕輕搖晃
            const up = easeInOut(span(u, 0, 0.7));
            const sway = Math.sin(elapsed / 300) * 0.07 * up;
            moveGhost(
              hunter,
              { x: start.x, y: start.y - 0.9 * (1 - up), z: start.z },
              0,
              sway,
              u > 0 ? 1 : 0,
            );
          } else if (kind === 'whale') {
            // 鯨魚頂出水面：身體在水面上拱成一道弧，頭先上來再沉回去
            const rise = easeInOut(span(u, 0, 0.6));
            hunter.mesh.geometry = frame('whale', u > 0.3 ? (u * 16) % SPRAYS.length : 0, {
              arch: 0.35 * Math.sin(span(u, 0, 0.8) * Math.PI),
            });
            moveGhost(
              hunter,
              { x: start.x, y: start.y - 1.5 * (1 - rise), z: start.z },
              0,
              0.5 * Math.sin(u * Math.PI),
              u > 0 ? 0.5 + 0.5 * rise : 0,
            );
          } else {
            // 鯊魚躍出水面：整條身體離水，尾鰭在最下面；弧線上頭朝上→拱起→頭朝下入水
            const leap = span(u, 0.2, 0.8);
            const slope = Math.atan(4 * (1 - 2 * leap));
            // 碰到水面不停：沿著原本的方向繼續往下掉，一直掉到整隻沉進水裡才結束
            const plunge = span(elapsed, fallFrom, length);
            hunter.mesh.geometry = frame('shark', span(u, 0.3, 0.7) * BITES.length, {
              // 鯊魚躍出整段都不墊水紋圈，落水時也不出現
              dry: true,
              arch: 0.05 + 0.25 * Math.sin(leap * Math.PI) * (1 - plunge),
            });
            moveGhost(
              hunter,
              {
                x: start.x + (leap - 0.5) * 1.4 + plunge * 0.5,
                y:
                  start.y -
                  0.5 +
                  (u > 0.2 ? 0.5 : 0) +
                  arc(leap) * 1.4 -
                  SHARK_DEPTH * plunge ** 1.6,
                z: start.z,
              },
              0,
              slope * 0.85 - 0.25 * plunge,
              u > 0.2 ? 1 : 0,
            );
          }
        }
        if (kind === 'whale' || kind === 'boat') {
          rippleAt(waves, u, [0.45, 0.6, 0.75], 0.4);
        } else if (hunter) {
          // 躍出的整段沒有水紋圈；落進海裡的那一下才濺出水紋，和被打飛落水一樣
          const { start } = hunter;
          waves.forEach((wave, i) => {
            const t = (elapsed - (fallFrom + i * 120)) / 700;
            wave.visible = t > 0 && t < 1;
            wave.position.set(start.x + 0.7 - center.x, 0.05, start.z - center.z);
            wave.scale.setScalar(0.4 + t * 1.8);
          });
        }
        return elapsed < length;
      },
    };
  }

  /**
   * 人跳、船航行、生物潛行。olds 是出發前拍下的（含載的人），news 是到達後的樣子：
   * 人換了形態（上岸、下水、上船）時中途換成新的紙偶；船和生物維持原樣，到了才換成真的。
   */
  function travelAct(
    plans: readonly TravelPlan[],
    olds: readonly Ghost[],
    news: readonly Ghost[],
  ): Act {
    const own = new THREE.Group();
    const before = stand(olds, own);
    const after = stand(news, own);
    for (const g of after) g.mesh.visible = false;
    const sea = new THREE.Group();
    sea.position.y = 0.05;
    own.add(sea);
    const ring = () => {
      const mesh = liquid(ripple, sea);
      mesh.visible = false;
      return mesh;
    };
    const length = travelMillis(plans);
    const runs = plans.map((plan) => {
      const first = before.find((g) => g.key === plan.key);
      const last = after.find((g) => g.key === plan.key);
      const start = first?.start ?? new THREE.Vector3();
      const end = last?.start ?? start;
      const route = [{ x: start.x, z: start.z }, ...plan.via, { x: end.x, z: end.z }];
      const riders = before.filter((g) => plan.riders.includes(g.key));
      // 游到安全島：游泳 → 站起來爬上岸 → 坐在營地。爬上岸時換成站著的紙偶
      const climb = after.find((g) => g.key === `${plan.key}#climb`);
      // 海面上移動的都拖水紋：游動的生物、航行的船、在海裡游的人
      const trails =
        plan.role === 'boat' ||
        (plan.role === 'creature' && !plan.dive) ||
        (plan.role === 'explorer' && plan.from === 'sea' && plan.to !== 'land');
      const wake = Array.from({ length: trails ? 5 : 0 }, ring);
      return {
        plan,
        first,
        last,
        climb,
        start,
        end,
        route,
        riders,
        out: ring(),
        land: ring(),
        wake,
      };
    });
    const pulse = (mesh: THREE.Mesh, at: Center, u: number, size = 1) => {
      mesh.visible = u > 0 && u < 1;
      mesh.position.set(at.x, 0, at.z);
      mesh.scale.setScalar((0.5 + u * 2.2) * size);
    };

    return {
      group: own,
      update(elapsed) {
        for (const run of runs) {
          const { plan, first, last, climb, start, end, route, riders, out, land } = run;
          const role = poseRole(plan);
          if (!first) continue;
          const { times } = plan;
          const legs = plan.via.length + 1;
          const swimming = plan.from === 'sea' && plan.to === 'sea';
          const pose = travelPose(role, legs, elapsed, times, swimming);
          const spot = along(route, pose.progress);
          const base = start.y + (end.y - start.y) * easeInOut(pose.progress);
          const move = times.lead + times.leg * legs;
          const at = { x: spot.x, y: base + pose.lift, z: spot.z };

          if (isSquid(plan) && !plan.dive) {
            // 烏賊在海面上：尾鰭在前、腕在後，噴射一格一格前進。每一格先收攏腕猛推一把，
            // 滑行時慢慢減速、腕再張開，到下一格又收攏
            const seconds = elapsed / 1000;
            const moving = pose.phase === 'move';
            const at2 = (elapsed - times.lead) / (times.leg * legs);
            const leg = Math.min(legs - 1, Math.max(0, Math.floor(at2 * legs)));
            const legPhase = moving ? clamp01(at2 * legs - leg) : 0;
            const jet = moving ? (leg + (1 - (1 - legPhase) ** 2.6)) / legs : pose.progress;
            const jetSpot = along(route, jet);
            const baseYaw = Math.atan2(first.base.elements[8]!, first.base.elements[0]!);
            const swing =
              easeInOut(span(elapsed, 0, times.leg * 0.3)) *
              (1 - easeInOut(span(elapsed, move, move + times.tail)));
            const turn = angleDiff(bowHeading(route, jet) + Math.PI, baseYaw) * swing;
            const flare = moving
              ? legPhase < 0.45
                ? -1
                : legPhase < 0.8
                  ? -1 + 2 * span(legPhase, 0.45, 0.8)
                  : 1 - 2 * span(legPhase, 0.92, 1)
              : 0.5 * (1 - span(elapsed, move, move + times.tail));
            first.mesh.geometry = squidFrame(flare, seconds * 6);
            moveGhost(first, { x: jetSpot.x, y: base, z: jetSpot.z }, turn, 0, 1);
          } else if (plan.role === 'creature' && plan.creature && !plan.dive) {
            // 平常的移動：鯊魚只露背鰭、鯨魚不噴水露出背和尾鰭、海蛇照常蠕動
            const kind = plan.creature;
            const seconds = elapsed / 1000;
            const tail = pose.phase === 'tail' ? span(elapsed, move, move + times.tail) : 0;
            first.mesh.geometry =
              kind === 'serpent'
                ? frame('serpent', seconds * 12, {})
                : frame(kind, 0, { cruise: true, flap: Math.sin(seconds * 4) * WHALE_FLAP });
            // 鯨魚游動時全身前後晃（抬頭低頭），跟尾鰭拍動同步但慢半拍
            const rock =
              kind === 'whale' ? Math.sin(seconds * WHALE_ROCK_SPEED - 0.8) * WHALE_ROCK : 0;
            moveGhost(first, at, spot.heading * (1 - easeInOut(tail)), rock, 1);
          } else if (isSquid(plan) && plan.dive) {
            // 潛行（潛水骰 D 或板塊）：和其他生物一樣潛下去、水下游過去再浮出；腕一路開合
            const flare = Math.sin(pose.progress * legs * Math.PI * 2) * 0.8;
            first.mesh.geometry = squidFrame(flare, (elapsed / 1000) * 6, true);
            const swing =
              pose.phase === 'lead'
                ? easeInOut(span(elapsed, 0, times.lead))
                : pose.phase === 'tail'
                  ? 1 - easeInOut(span(elapsed, move, move + times.tail))
                  : 1;
            moveGhost(first, at, angleDiff(spot.heading + Math.PI, 0) * swing, pose.tilt, 1);
            pulse(out, { x: start.x, z: start.z }, span(elapsed, 0, times.lead), 0.9);
            pulse(land, { x: end.x, z: end.z }, span(elapsed, move, move + times.tail), 0.9);
          } else if (plan.role === 'creature' && plan.creature) {
            const kind = plan.creature;
            const wiggle = pose.phase === 'move' ? Math.sin(pose.progress * Math.PI * 6) * 0.3 : 0;
            first.mesh.geometry = frame(kind, 0, {
              dry: true,
              ...(kind === 'serpent' ? { curl: SERPENT_REST_CURL + wiggle } : {}),
              ...(kind === 'shark' ? { curl: wiggle } : {}),
            });
            const swing =
              pose.phase === 'lead'
                ? easeInOut(span(elapsed, 0, times.lead))
                : pose.phase === 'tail'
                  ? 1 - easeInOut(span(elapsed, move, move + times.tail))
                  : 1;
            moveGhost(first, at, spot.heading * swing, pose.tilt, 1);
            pulse(out, { x: start.x, z: start.z }, span(elapsed, 0, times.lead), 0.9);
            pulse(land, { x: end.x, z: end.z }, span(elapsed, move, move + times.tail), 0.9);
          } else if (plan.role === 'dolphin') {
            // 海豚：朝移動方向轉過去，躍出水面劃一道弧（出水抬頭、入水低頭），落水後轉回原本的姿勢
            const baseYaw = dolphinYaw(first);
            const swing =
              easeInOut(span(elapsed, 0, times.leg * 0.3)) *
              (1 - easeInOut(span(elapsed, move, move + times.tail)));
            const turn = angleDiff(bowHeading(route, pose.progress), baseYaw) * swing;
            const length = route.reduce(
              (sum, p, i) =>
                i === 0 ? 0 : sum + Math.hypot(p.x - route[i - 1]!.x, p.z - route[i - 1]!.z),
              0,
            );
            const height = Math.min(LEAP.max, LEAP.base + (LEAP.perUnit * length) / legs);
            // 潛水骰 D：不躍出，潛入海中（低頭下沉）、水下游過去、再浮出
            const flying = !plan.dive && pose.phase === 'move';
            const arc = flying ? Math.sin(pose.legPhase * Math.PI) : 0;
            const pitch = plan.dive
              ? pose.tilt
              : flying
                ? Math.cos(pose.legPhase * Math.PI) * LEAP.pitch * swing
                : 0;
            const lift = plan.dive ? pose.lift : arc * height;
            moveDolphin(first, { x: at.x, y: base + lift, z: at.z }, turn, pitch);
            pulse(out, { x: start.x, z: start.z }, span(elapsed, 0, times.leg * 0.5), 0.7);
            pulse(
              land,
              { x: end.x, z: end.z },
              span(elapsed, move - times.leg * 0.2, move + times.tail),
              0.7,
            );
          } else if (plan.role === 'boat') {
            // 船頭朝著前進的方向：出發時從原本的角度轉過去，到了再轉回來
            const baseYaw = Math.atan2(first.base.elements[8]!, first.base.elements[0]!);
            const swing =
              easeInOut(span(elapsed, 0, times.leg * 0.35)) *
              (1 - easeInOut(span(elapsed, move, move + times.tail)));
            const turn = angleDiff(bowHeading(route, pose.progress), baseYaw) * swing;
            moveGhost(first, at, turn, pose.tilt, 1);
            const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
            for (const rider of riders) {
              // 載的人跟著船一起轉：相對船心的位置繞著船轉
              const dx = rider.start.x - start.x;
              const dz = rider.start.z - start.z;
              moveGhost(
                rider,
                {
                  x: at.x + dx * cos + dz * sin,
                  y: rider.start.y + pose.lift,
                  z: at.z - dx * sin + dz * cos,
                },
                turn,
                pose.tilt,
                1,
              );
            }
          } else if (plan.to === 'safe' && last) {
            // 人游向安全島：游泳 → 站起來爬上岸 → 歡呼 → 坐在營地
            const lastLeg = pose.phase !== 'lead' && pose.progress >= (legs - 1) / legs - 1e-9;
            const climbing = lastLeg && (pose.phase !== 'move' || pose.legPhase >= 0.4);
            const cheer = pose.phase === 'tail' ? span(elapsed, move, move + times.tail) : 0;
            const seated = pose.phase === 'done' || cheer >= 0.75;
            const standing = climb ?? last;
            for (const g of [first, standing, last]) g.mesh.visible = false;
            if (seated) {
              moveGhost(last, { ...at, y: base }, 0, 0, 1);
            } else if (climbing) {
              moveGhost(standing, at, 0, 0, 1);
            } else {
              moveGhost(first, at, 0, 0, 1);
            }
            // 下水時水花、爬上岸時水花
            pulse(out, { x: start.x, z: start.z }, span(elapsed, 0, times.leg * 0.8), 0.5);
            pulse(
              land,
              { x: end.x, z: end.z },
              span(elapsed, times.lead + times.leg * (legs - 0.6), times.lead + times.leg * legs),
              0.5,
            );
          } else {
            // 人：中途換成新的紙偶（跳上岸、下水、上船時形態不一樣）
            const swap = !!last && last !== first && pose.progress >= 0.5;
            moveGhost(first, at, 0, 0, 1);
            first.mesh.visible = !swap;
            if (last) {
              moveGhost(last, at, 0, 0, 1);
              last.mesh.visible = swap;
            }
            const splashes = plan.to === 'sea' && plan.from !== 'sea';
            pulse(
              land,
              { x: end.x, z: end.z },
              splashes ? span(elapsed, move, move + times.tail) : 0,
              0.5,
            );
            const leaves = plan.from === 'sea' && plan.to !== 'sea';
            pulse(
              out,
              { x: start.x, z: start.z },
              leaves ? span(elapsed, 0, times.leg * 0.8) : 0,
              0.5,
            );
          }
        }
        // 身後拖出一道道水紋
        for (const { plan, first, route, wake } of runs) {
          if (!first) continue;
          const role = poseRole(plan);
          const legs = plan.via.length + 1;
          const swimming = plan.from === 'sea' && plan.to === 'sea';
          const { times } = plan;
          const move = times.lead + times.leg * legs;
          const size = plan.role === 'explorer' ? 0.3 : plan.role === 'boat' ? 0.55 : 0.45;
          wake.forEach((mesh, k) => {
            const bornAt = times.lead + (move - times.lead) * (k / wake.length);
            const born = travelPose(role, legs, bornAt, times, swimming).progress;
            pulse(mesh, along(route, born), span(elapsed, bornAt, bornAt + times.leg * 1.2), size);
          });
        }
        // 演完要收掉，真的棋子才會露面；不然替身會一直留在終點
        return elapsed < length;
      },
    };
  }

  let running: {
    act: Act;
    length: number;
    started: number | null;
    ended: boolean;
    onEnd: (() => void) | undefined;
  } | null = null;

  function clear() {
    if (!running) return;
    const { act, onEnd } = running;
    running = null;
    group.remove(act.group);
    onEnd?.();
  }

  function start(act: Act, length: number, onEnd?: () => void) {
    clear();
    group.add(act.group);
    act.update(0);
    running = { act, length, started: null, ended: false, onEnd };
  }

  return {
    group,
    whirlpool(center: Center, ghosts: readonly Ghost[], times: WhirlpoolTimes) {
      start(whirlpoolAct(center, ghosts, times), times.open + times.swallow + times.calm);
    },
    volcano(center: Center, ghosts: readonly Ghost[], times: VolcanoTimes) {
      start(volcanoAct(center, ghosts, times), times.sink + times.rise + times.erupt);
    },
    attack(
      kind: Hunter,
      route: readonly Center[],
      ghosts: readonly Ghost[],
      fallen: ReadonlySet<string>,
      times: ClashTimes,
      onEnd: () => void,
      arrivals: ReadonlyMap<string, readonly Center[]> = new Map(),
      prelude?: { plans: readonly TravelPlan[]; olds: readonly Ghost[]; news: readonly Ghost[] },
      driven: readonly {
        kind: Hunter;
        center: Center;
        ghosts: readonly Ghost[];
        times: Omit<ClashTimes, 'approach'>;
      }[] = [],
      /** 開場演完前先藏起來的替身（開進生物格子才被毀的船和船上的人：開場那段是他們在航行） */
      hold: ReadonlySet<string> = new Set(),
    ) {
      const act =
        kind === 'squid'
          ? squidAttackAct(route, ghosts, times)
          : attackAct(kind, route, ghosts, fallen, times, arrivals);
      const length = times.approach + times.strike + times.after;
      // 攻擊前先發生的事：海豚游走、烏賊把鯨魚趕走（一起演，都演完才演攻擊）
      const openers: { act: Act; length: number }[] = [];
      if (prelude && prelude.plans.length > 0) {
        openers.push({
          act: travelAct(prelude.plans, prelude.olds, prelude.news),
          length: travelMillis(prelude.plans),
        });
      }
      for (const d of driven) {
        openers.push({
          act: repelAct(d.kind, d.center, d.ghosts, d.times),
          length: d.times.strike + d.times.after,
        });
      }
      if (openers.length === 0) return start(act, length, onEnd);
      // 等的時候攻擊那一組停在起始的樣子
      const wait = Math.max(...openers.map((o) => o.length));
      const held: THREE.Object3D[] = [];
      act.group.traverse((o) => {
        if (hold.has(o.userData.ghostKey as string)) held.push(o);
      });
      const both = new THREE.Group();
      both.add(...openers.map((o) => o.act.group), act.group);
      start(
        {
          group: both,
          update(elapsed) {
            const after = elapsed >= wait;
            for (const o of openers) {
              o.act.group.visible = elapsed < o.length;
              if (elapsed < o.length) o.act.update(elapsed);
            }
            if (after) return act.update(elapsed - wait);
            const running = act.update(0);
            for (const o of held) o.visible = false;
            return running;
          },
        },
        wait + length,
        onEnd,
      );
    },
    repel(
      kind: Hunter,
      center: Center,
      ghosts: readonly Ghost[],
      times: Omit<ClashTimes, 'approach'> & { readonly lead?: number },
      onEnd: () => void,
    ) {
      const lead = times.lead ?? 0;
      start(repelAct(kind, center, ghosts, times), lead + times.strike + times.after, onEnd);
    },
    place(
      center: Center,
      ghosts: readonly Ghost[],
      onWater: boolean,
      times: { drop: number; after: number },
      onEnd: () => void,
    ) {
      start(placeAct(center, ghosts, onWater, times), times.drop + times.after, onEnd);
    },
    sink(
      center: Center,
      ghosts: readonly Ghost[],
      swimmers: readonly Ghost[],
      times: { sink: number; after: number },
      onEnd: () => void,
    ) {
      start(sinkAct(center, ghosts, swimmers, times), times.sink + times.after, onEnd);
    },
    surface(
      kind: 'shark' | 'whale' | 'boat',
      center: Center,
      ghosts: readonly Ghost[],
      swimmers: readonly Ghost[],
      times: { sink: number; rise: number; after: number },
      onEnd: () => void,
    ) {
      start(
        surfaceAct(kind, center, ghosts, swimmers, times),
        times.sink + times.rise + times.after,
        onEnd,
      );
    },
    travel(
      plans: readonly TravelPlan[],
      olds: readonly Ghost[],
      news: readonly Ghost[],
      onEnd: () => void,
    ) {
      start(travelAct(plans, olds, news), travelMillis(plans), onEnd);
    },
    clear,
    /** 有一場演出正在演（或剛演完、還沒收掉） */
    active: () => running !== null,
    /** motion 關掉時直接跳到最後的樣子；演完之後不再更新 */
    update(seconds: number, motion: boolean) {
      if (!running || running.ended) return;
      running.started ??= seconds;
      const elapsed = motion ? (seconds - running.started) * 1000 : running.length;
      const finished = elapsed >= running.length;
      if (!running.act.update(Math.min(elapsed, running.length))) {
        clear();
        return;
      }
      running.ended = finished;
    },
    dispose() {
      clear();
      for (const geometry of [
        ...whirl.rings,
        ripple,
        cone,
        plume,
        rock,
        ...puffs,
        plankShape,
        star,
        ...posed.values(),
      ]) {
        geometry.dispose();
      }
    },
  };
}
