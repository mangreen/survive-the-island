/**
 * 烏賊樣張：紙偶本身已整合進遊戲（apps/web/src/paper/squidBody.ts，M8-7b），
 * 這裡只是讓 art-sheet 能用遊戲的鏡頭與燈光把它畫出來看。
 */
import type * as THREE from 'three';
import { squid } from '../../apps/web/src/paper/squidBody';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

export const SQUID_VARIANTS: readonly Variant[] = [
  { name: '烏賊（單色珊瑚紅，遊戲裡的樣子）', build: () => squid() },
];
