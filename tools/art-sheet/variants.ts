import type * as THREE from 'three';
import {
  SERPENT_RING,
  SHARK_REST,
  SHARK_RING,
  WHALE_REST,
  WHALE_RING,
  serpent,
  shark,
  whale,
  type RingFit,
} from '../../apps/web/src/paper/seaBodies';

import { PLAYER_VARIANTS } from './players';
import { FIGURES } from './figures';
import { SQUID_VARIANTS } from './squid';
import {
  SQUID_RING,
  squid,
  type SquidPose,
  type SquidRing,
} from '../../apps/web/src/paper/squidBody';
import { SQUID_LINEUP } from './squidLineup';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

/** 每種生物的版本；sheet 會各出一張有水、一張去掉水的 */
/** 水紋圈位置比較：在現況上挪圈心（+x 往游的方向、+z 往鏡頭），也可以改大小 */
const nudge = (
  from: RingFit,
  d: Partial<RingFit>,
  name: string,
  tag?: string,
): RingFit & { name: string } => ({
  ...from,
  ...Object.fromEntries(
    Object.entries(d).map(([k, v]) => [
      k,
      Math.round((from[k as keyof RingFit] + v) * 1000) / 1000,
    ]),
  ),
  name: tag === undefined ? name : `${tag} ${name}`,
});
const RINGS = {
  shark: [
    nudge(SHARK_RING, {}, '現況'),
    nudge(SHARK_RING, { dx: 0.1 }, '圈往前 +0.10'),
    nudge(SHARK_RING, { dx: 0.16, dz: 0.1 }, '前 +0.16／鏡頭 +0.10'),
    nudge(SHARK_RING, { dx: 0.22, dz: 0.14 }, '前 +0.22／鏡頭 +0.14'),
    nudge(SHARK_RING, { dx: 0.28, dz: 0.18 }, '前 +0.28／鏡頭 +0.18'),
    nudge(SHARK_RING, { dx: 0.22, dz: 0.14, rx: 0.04, rz: 0.04 }, '前 +0.22／鏡頭 +0.14／加大'),
  ],
  whale: [
    nudge(WHALE_RING, {}, '現況'),
    nudge(WHALE_RING, { dz: 0.08 }, '圈往鏡頭 +0.08'),
    nudge(WHALE_RING, { dx: 0.08, dz: 0.1, rx: -0.04 }, '前 +0.08／鏡頭 +0.10'),
    nudge(WHALE_RING, { dx: 0.12, dz: 0.14, rx: -0.08 }, '前 +0.12／鏡頭 +0.14'),
    nudge(WHALE_RING, { dx: 0.16, dz: 0.18, rx: -0.12 }, '前 +0.16／鏡頭 +0.18'),
    nudge(WHALE_RING, { dx: 0.12, dz: 0.14, rx: -0.08, rz: 0.04 }, '前 +0.12／鏡頭 +0.14／加寬'),
  ],
  serpent: [
    nudge(SERPENT_RING, {}, '現況'),
    nudge(SERPENT_RING, { dz: 0.06 }, '圈往鏡頭 +0.06'),
    nudge(SERPENT_RING, { dz: 0.1 }, '圈往鏡頭 +0.10'),
    nudge(SERPENT_RING, { dz: 0.14 }, '圈往鏡頭 +0.14'),
    nudge(SERPENT_RING, { dz: 0.1, rz: 0.04 }, '鏡頭 +0.10／加寬'),
    nudge(SERPENT_RING, { dx: 0.04, dz: 0.12, rz: 0.03 }, '前 +0.04／鏡頭 +0.12／加寬'),
  ],
} as const;
const ringList = (
  rings: readonly (RingFit & { name: string })[],
  build: (r: RingFit) => THREE.BufferGeometry,
): Variant[] =>
  rings.map((r) => ({
    name: `${r.name}（dx ${r.dx}、dz ${r.dz}、rx ${r.rx}、rz ${r.rz}）`,
    build: () => build(r),
  }));

export const VARIANTS: Record<string, readonly Variant[]> = {
  players: PLAYER_VARIANTS,
  ...FIGURES,
  squid: SQUID_VARIANTS,
  'ring-pick': [
    { name: '鯊魚 現況', build: () => shark() },
    { name: '鯨魚 現況', build: () => whale() },
    { name: '海蛇 現況', build: () => serpent() },
    {
      name: '鯊魚 前+0.10／鏡頭+0.10',
      build: () =>
        shark(0, SHARK_REST, { ...SHARK_RING, dx: SHARK_RING.dx + 0.1, dz: SHARK_RING.dz + 0.1 }),
    },
    {
      name: '鯨魚 前+0.20／鏡頭+0.14',
      build: () =>
        whale(1, WHALE_REST, { ...WHALE_RING, dx: WHALE_RING.dx + 0.2, dz: WHALE_RING.dz + 0.14 }),
    },
    {
      name: '海蛇 後-0.10／鏡頭+0.14',
      build: () =>
        serpent({
          ring: { ...SERPENT_RING, dx: SERPENT_RING.dx - 0.1, dz: SERPENT_RING.dz + 0.14 },
        }),
    },
  ],
  'ring-squid': (
    [
      ['現況', {}],
      ['圈往後 −0.12', { dx: -0.12 }],
      ['圈往鏡頭 +0.08', { dz: 0.08 }],
      ['後 −0.10／鏡頭 +0.04', { dx: -0.1, dz: 0.04 }],
      ['後 −0.16／鏡頭 +0.08', { dx: -0.16, dz: 0.08 }],
      ['後 −0.22／鏡頭 +0.12', { dx: -0.22, dz: 0.12 }],
    ] as const satisfies readonly (readonly [string, Partial<SquidRing>])[]
  ).map(([name, d]): Variant => {
    const ring: SquidRing = {
      rx: SQUID_RING.rx,
      rz: SQUID_RING.rz,
      dx: Math.round((SQUID_RING.dx + (('dx' in d && d.dx) || 0)) * 1000) / 1000,
      dz: Math.round((SQUID_RING.dz + (('dz' in d && d.dz) || 0)) * 1000) / 1000,
    };
    return {
      name: `${name}（dx ${ring.dx}、dz ${ring.dz}）`,
      build: () => squid(undefined, true, ring),
    };
  }),
  'squid-poses': (
    [
      ['腕張開 +1', { flare: 1 }],
      ['平常', {}],
      ['收攏 −0.5', { flare: -0.5 }],
      ['收攏 −1（噴射）', { flare: -1 }],
      ['蠕動 0', { wriggle: 0 }],
      ['蠕動 π', { wriggle: Math.PI }],
    ] as const satisfies readonly (readonly [string, SquidPose])[]
  ).map(([name, pose]): Variant => ({
    name,
    build: () => squid(undefined, true, SQUID_RING, pose),
  })),
  'ring-shark': ringList(RINGS.shark, (r) => shark(0, SHARK_REST, r)),
  'ring-whale': ringList(RINGS.whale, (r) => whale(1, WHALE_REST, r)),
  'ring-serpent': ringList(RINGS.serpent, (r) => serpent({ ring: r })),
  'squid-lineup': SQUID_LINEUP,
  shark: [
    { name: '新版（水面比例同現況）', build: () => shark() },
    { name: '新版・浮出一點', build: () => shark(0, { ...SHARK_REST, sink: -0.35 }) },
    { name: '新版・閉嘴', build: () => shark(0.62) },
  ],
  whale: [
    { name: '新版（水面比例同現況）', build: () => whale() },
    { name: '新版・浮出一點', build: () => whale(1, { ...WHALE_REST, sink: -0.4 }) },
    { name: '新版・不噴水', build: () => whale(0) },
  ],
  serpent: [
    { name: '新版（水面比例同現況）', build: () => serpent() },
    { name: '新版・吐信', build: () => serpent({ tongue: 1 }) },
  ],
};
