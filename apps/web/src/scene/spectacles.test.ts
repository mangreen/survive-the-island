/** 每種演出演完都要收掉替身並通知放回真的棋子（殘影不能留在盤面上） */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSpectacles, travelMillis, type Ghost, type TravelPlan } from './spectacles';

const ghost = (key: string, x: number): Ghost => ({
  key,
  geometry: new THREE.BoxGeometry(),
  base: new THREE.Matrix4().makeTranslation(x, 0, 0),
  isTile: false,
});

const plan = (patch: Partial<TravelPlan>): TravelPlan => ({
  key: 'creature:whale:1',
  role: 'creature',
  creature: 'whale',
  via: [],
  from: 'sea',
  to: 'sea',
  riders: [],
  times: { lead: 100, leg: 200, tail: 100 },
  ...patch,
});

function run(plans: readonly TravelPlan[], keys: readonly string[]) {
  const paper = new THREE.MeshBasicMaterial();
  const spectacles = createSpectacles(paper, paper);
  let ended = 0;
  spectacles.travel(
    plans,
    keys.map((key) => ghost(key, 0)),
    keys.map((key) => ghost(key, 4)),
    () => ended++,
  );
  const at = (ms: number) => spectacles.update(100 + ms / 1000, true);
  spectacles.update(100, true);
  return { spectacles, at, ended: () => ended };
}

describe('移動演出演完要收乾淨', () => {
  for (const [name, patch, key] of [
    ['海面游動的生物', { dive: false }, 'creature:whale:1'],
    ['潛行的生物', { dive: true }, 'creature:whale:1'],
    ['船', { role: 'boat', creature: undefined, key: 'boat:1' }, 'boat:1'],
    ['人', { role: 'explorer', creature: undefined, key: 'explorer:0' }, 'explorer:0'],
  ] as const) {
    it(`${name}：演到一半替身還在，演完收掉並放回真的`, () => {
      const plans = [plan(patch as Partial<TravelPlan>)];
      const { spectacles, at, ended } = run(plans, [key]);
      const length = travelMillis(plans);
      at(length / 2);
      expect(spectacles.group.children.length).toBe(1);
      expect(ended()).toBe(0);
      at(length + 50);
      expect(spectacles.group.children.length).toBe(0);
      expect(ended()).toBe(1);
    });
  }
});
