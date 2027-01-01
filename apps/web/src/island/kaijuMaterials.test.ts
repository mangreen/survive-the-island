import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createStrengthTexture, createSurfaceTexture, surfaceDetail } from '../paper/material';
import { PLAIN_LOOK, RIM_LEVELS, TONES, TONE_COLORS, type KaijuLook } from './kaijuLook';
import { createKaijuMaterials, type KaijuMaterials } from './kaijuMaterials';

const luma = (hex: string) => {
  const { r, g, b } = new THREE.Color(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

function materials(): KaijuMaterials {
  const grain = new THREE.Texture();
  const detail = surfaceDetail(createSurfaceTexture(), createStrengthTexture(new Uint8Array(4)), 5);
  return createKaijuMaterials(grain, detail, new THREE.Vector3(-16, 22, 9));
}

/** 假的 shader 原始碼：只放會被取代的 include */
function compile(material: THREE.Material) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader:
      '#include <common>\n#include <beginnormal_vertex>\n#include <project_vertex>\nvoid main(){}',
    fragmentShader:
      '#include <common>\n#include <color_fragment>\n#include <opaque_fragment>\nvoid main(){}',
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as never,
  );
  return shader;
}

const uniform = (material: THREE.Material, name: string) => {
  const shader = compile(material);
  return shader.uniforms[name]!.value as never;
};

describe('怪獸材質：紙厚反光（跟著光源方向）與膚色', () => {
  it('shader 補丁：側面才反光、反光用原色乘光、背光那邊變暗；換膚色保留原本的明暗', () => {
    const { body } = materials();
    const shader = compile(body);
    expect(shader.vertexShader).toContain(
      'vRimSide = 1.0 - smoothstep(0.55, 0.8, abs(objectNormal.z))',
    );
    expect(shader.vertexShader).toContain('mat3(modelMatrix) * objectNormal');
    // 亮的部分是 diffuseColor（紙原本的顏色）× 朝光程度，不是固定顏色
    expect(shader.fragmentShader).toContain('sqrt(diffuseColor.rgb) * edge');
    expect(shader.fragmentShader).toContain('dot(normalize(vRimN), uRimDir)');
    // 背光（lit < 0）時輸出變暗
    expect(shader.fragmentShader).toMatch(
      /outgoingLight \*= 1\.0 - edge \* [\d.]+ \* smoothstep\(0\.0, 0\.7, -lit\)/,
    );
    // 膚色：按原本的亮度比例換色相
    expect(shader.fragmentShader).toContain('l / uToneRef');
    for (const name of [
      'uRimDir',
      'uRim',
      'uToneColor',
      'uToneRef',
      'uToneContrast',
      'uToneMix',
      'uLine',
    ])
      expect(shader.uniforms[name]).toBeDefined();
  });

  it('光源方向用傳進來的方向（正規化），不是寫死的', () => {
    const dir = uniform(materials().body, 'uRimDir') as THREE.Vector3;
    expect(dir.length()).toBeCloseTo(1, 5);
    expect(dir.x).toBeLessThan(0); // 光從左邊來
    expect(dir.y).toBeGreaterThan(0.5); // 從上面來
  });

  it('預設外觀：沒有反光、不換膚色、貼紙紋', () => {
    const kit = materials();
    kit.apply(PLAIN_LOOK);
    expect(uniform(kit.body, 'uRim')).toBe(0);
    expect(uniform(kit.body, 'uToneMix')).toBe(0);
    expect(uniform(kit.belly, 'uToneMix')).toBe(0);
    expect(kit.body.bumpMap).toBeNull();
  });

  it('紙厚反光三檔：關 < 淡 < 亮，腹帶不反光', () => {
    const kit = materials();
    const strengths = ([0, 1, 2] as const).map((rim) => {
      kit.apply({ ...PLAIN_LOOK, rim });
      return uniform(kit.body, 'uRim') as number;
    });
    expect(strengths).toEqual([...RIM_LEVELS]);
    expect(strengths[0]!).toBeLessThan(strengths[1]!);
    expect(strengths[1]!).toBeLessThan(strengths[2]!);
    expect(uniform(kit.belly, 'uRim')).toBe(0);
  });

  it('膚色變白時腹部也一起換：身體與腹帶都套上膚色，而且身體越來越淺', () => {
    const kit = materials();
    const bodyLuma: number[] = [];
    for (const tone of TONES) {
      const look: KaijuLook = { ...PLAIN_LOOK, tone };
      kit.apply(look);
      const mix = [uniform(kit.body, 'uToneMix'), uniform(kit.belly, 'uToneMix')];
      expect(mix).toEqual(TONE_COLORS[tone] ? [1, 1] : [0, 0]);
      const colors = TONE_COLORS[tone];
      if (colors) {
        const [body, belly] = [
          uniform(kit.body, 'uToneColor'),
          uniform(kit.belly, 'uToneColor'),
        ] as THREE.Color[];
        expect(body!.getHexString()).toBe(new THREE.Color(colors.body).getHexString());
        expect(belly!.getHexString()).toBe(new THREE.Color(colors.belly).getHexString());
        // 腹部顏色和身體不同；白色時腹部是淡粉、和白的身體亮度接近，其他膚色腹部比身體淺
        expect(colors.belly).not.toBe(colors.body);
        if (tone !== 'white') expect(luma(colors.belly)).toBeGreaterThan(luma(colors.body));
        else expect(luma(colors.belly)).toBeGreaterThan(0.75);
        bodyLuma.push(luma(colors.body));
      }
    }
    for (let i = 1; i < bodyLuma.length; i++)
      expect(bodyLuma[i]!).toBeGreaterThan(bodyLuma[i - 1]!);
    // 白色的身體幾乎是白的
    expect(luma(TONE_COLORS.white!.body)).toBeGreaterThan(0.75);
  });

  it('越淺的膚色，斜紋對比越小（淺底上不會黑一條）', () => {
    const contrasts = TONES.flatMap((tone) =>
      TONE_COLORS[tone] ? [TONE_COLORS[tone]!.contrast] : [],
    );
    for (let i = 1; i < contrasts.length; i++)
      expect(contrasts[i]!).toBeLessThan(contrasts[i - 1]!);
  });

  it('細格的縫只在深色皮膚提亮；換了膚色就不提亮', () => {
    const kit = materials();
    kit.apply({ ...PLAIN_LOOK, pattern: 'mosaic' });
    expect(uniform(kit.body, 'uLine')).toBeGreaterThan(0);
    kit.apply({ ...PLAIN_LOOK, pattern: 'mosaic', tone: 'mid' });
    expect(uniform(kit.body, 'uLine')).toBe(0);
    kit.apply({ ...PLAIN_LOOK, pattern: 'lizard' });
    expect(uniform(kit.body, 'uLine')).toBe(0);
  });

  it('紋理粗細：scale 越大，貼圖重複越少（格子越粗）', () => {
    const kit = materials();
    kit.apply({ ...PLAIN_LOOK, pattern: 'mosaic', scale: 1 });
    const fine = kit.body.map!.repeat.x;
    kit.apply({ ...PLAIN_LOOK, pattern: 'mosaic', scale: 2 });
    expect(kit.body.map!.repeat.x).toBeCloseTo(fine / 2, 5);
  });

  it('皮膚紋理：套上貼圖與凹凸，關掉再回到紙紋', () => {
    const kit = materials();
    kit.apply({ ...PLAIN_LOOK, pattern: 'mosaic' });
    expect(kit.body.bumpMap).not.toBeNull();
    const skinMap = kit.body.map;
    kit.apply({ ...PLAIN_LOOK, pattern: null });
    expect(kit.body.bumpMap).toBeNull();
    expect(kit.body.map).not.toBe(skinMap);
  });
});
