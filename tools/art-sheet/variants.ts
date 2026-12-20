import type * as THREE from 'three';
import { SHARK_REST, WHALE_REST, serpent, shark, whale } from '../../apps/web/src/paper/seaBodies';

import { PLAYER_VARIANTS } from './players';
import { FIGURES } from './figures';
import { SQUID_VARIANTS } from './squid';
import { SQUID_LINEUP } from './squidLineup';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

/** 每種生物的版本；sheet 會各出一張有水、一張去掉水的 */
export const VARIANTS: Record<string, readonly Variant[]> = {
  players: PLAYER_VARIANTS,
  ...FIGURES,
  squid: SQUID_VARIANTS,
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
