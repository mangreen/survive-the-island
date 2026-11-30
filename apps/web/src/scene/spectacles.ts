/** 翻出板塊時的大場面：大漩渦把東西捲走、火山從海中隆起噴發。 */
import * as THREE from 'three';
import {
  VOLCANO_HEIGHT,
  foamRing,
  lavaPlume,
  lavaRock,
  smokePuff,
  volcano,
  whirlpoolRings,
} from '../paper/spectacle';
import { PALETTE } from '../paper/palette';
import {
  ejecta,
  swirl,
  volcanoPose,
  whirlpoolPose,
  type VolcanoTimes,
  type WhirlpoolTimes,
} from './motions';

/** 盤面重排前拍下來的東西，演出時由這裡接手 */
export interface Ghost {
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

const TILE_DEPTH = 2.4;
const ROCKS = 18;
const PUFFS = 9;
const VOLCANO_SIZE = 1.2;

export function createSpectacles(material: THREE.Material) {
  const group = new THREE.Group();
  const whirl = whirlpoolRings();
  const ripple = foamRing();
  const cone = volcano();
  const plume = lavaPlume();
  const rock = lavaRock();
  const puffs = [smokePuff(PALETTE.smoke), smokePuff(PALETTE.smokeLight)];

  const solid = (geometry: THREE.BufferGeometry, parent: THREE.Group) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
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

  function sinkTile(ghost: ReturnType<typeof stand>[number], progress: number, elapsed: number) {
    const wobble = Math.sin(elapsed / 45) * 0.05 * (1 - progress);
    const { x, y, z } = ghost.start;
    moveGhost(ghost, { x, y: y - progress * TILE_DEPTH, z }, 0, wobble, progress >= 1 ? 0 : 1);
  }

  function whirlpoolAct(center: Center, ghosts: readonly Ghost[], times: WhirlpoolTimes): Act {
    const own = new THREE.Group();
    const sea = new THREE.Group();
    sea.position.set(center.x, 0.01, center.z);
    own.add(sea);
    const rings = whirl.rings.map((geometry) => solid(geometry, sea));
    const waves = [0, 1].map(() => solid(ripple, sea));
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
    const waves = [0, 1, 2].map(() => solid(ripple, mountain));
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

  let running: { act: Act; length: number; started: number | null; ended: boolean } | null = null;

  function clear() {
    if (running) group.remove(running.act.group);
    running = null;
  }

  function start(act: Act, length: number) {
    clear();
    group.add(act.group);
    act.update(0);
    running = { act, length, started: null, ended: false };
  }

  return {
    group,
    whirlpool(center: Center, ghosts: readonly Ghost[], times: WhirlpoolTimes) {
      start(whirlpoolAct(center, ghosts, times), times.open + times.swallow + times.calm);
    },
    volcano(center: Center, ghosts: readonly Ghost[], times: VolcanoTimes) {
      start(volcanoAct(center, ghosts, times), times.sink + times.rise + times.erupt);
    },
    clear,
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
      for (const geometry of [...whirl.rings, ripple, cone, plume, rock, ...puffs]) {
        geometry.dispose();
      }
    },
  };
}
