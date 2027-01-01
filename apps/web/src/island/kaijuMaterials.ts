/**
 * 怪獸的身體（殼、下顎、四肢）與腹帶用的材質。
 * - 紙厚反光：只有側面（紙的厚度）、而且朝向棋盤光源的那一邊才亮；背光那邊反而暗一點。
 *   亮的顏色用該片紙原本的顏色算（原色 × 光），不是塗一個固定的淡紫。
 * - 膚色：保留每片紙的明暗，把色相換成選定的膚色。
 * - 皮膚紋理：貼圖乘在顏色上，同時當凹凸貼圖。
 * 這些都是材質設定，切換時不用重建幾何。
 */
import * as THREE from 'three';
import { createPaperMaterial, type SurfaceDetail } from '../paper/material';
import { applySkin, createSkinTextures, type SkinPattern, type SkinTextures } from '../paper/skins';
import { COLOR } from './kaijuPaper';
import { RIM_LEVELS, TONE_COLORS, type KaijuLook } from './kaijuLook';
import { SKIN_TILE } from '../paper/skins';

export interface KaijuUniforms {
  uRimDir: THREE.IUniform<THREE.Vector3>;
  uRim: THREE.IUniform<number>;
  uToneColor: THREE.IUniform<THREE.Color>;
  uToneRef: THREE.IUniform<number>;
  uToneContrast: THREE.IUniform<number>;
  uToneMix: THREE.IUniform<number>;
  /** 紋理的縫（貼圖最暗的地方）提亮成 uLineColor：深色皮膚上縫是淡淡的亮線，像 v4 的細格 */
  uLineColor: THREE.IUniform<THREE.Color>;
  uLine: THREE.IUniform<number>;
}

/** 深色皮膚上細格的縫（淡紫） */
const LINE_COLOR = '#7a5a99';

const luma = (hex: string): number => {
  const { r, g, b } = new THREE.Color(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** 在現有的紙材質上加：換膚色（color_fragment 之後）與紙厚反光（輸出之前） */
export function patchKaijuMaterial(material: THREE.Material, uniforms: KaijuUniforms): void {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRimN;
varying float vRimSide;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
vRimN = normalize(mat3(modelMatrix) * objectNormal);
// 紙的正反面法線沿著紙厚方向（z）；側面（厚度）的法線與它垂直
vRimSide = 1.0 - smoothstep(0.55, 0.8, abs(objectNormal.z));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimDir;
uniform float uRim;
uniform vec3 uToneColor;
uniform float uToneRef;
uniform float uToneContrast;
uniform float uToneMix;
uniform vec3 uLineColor;
uniform float uLine;
varying vec3 vRimN;
varying float vRimSide;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float k = mix(1.0, l / uToneRef, uToneContrast);
  diffuseColor.rgb = mix(diffuseColor.rgb, uToneColor * k, uToneMix);
#ifdef USE_MAP
  float cell = texture2D(map, vMapUv).r;
  diffuseColor.rgb = mix(diffuseColor.rgb, uLineColor, uLine * (1.0 - smoothstep(0.5, 0.75, cell)));
#endif
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  float lit = dot(normalize(vRimN), uRimDir);
  float edge = vRimSide * uRim;
  outgoingLight *= 1.0 - edge * 0.4 * smoothstep(0.0, 0.7, -lit);
  // 亮的顏色由紙的原色算：原色提亮（開根號）再乘朝光程度，所以深紫的邊是亮紫、淺色的邊是更白
  outgoingLight += sqrt(diffuseColor.rgb) * edge * 1.5 * smoothstep(0.05, 0.9, lit);
}
#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|kaiju-rim-tone`;
}

export interface KaijuMaterials {
  readonly body: THREE.MeshLambertMaterial;
  readonly belly: THREE.MeshLambertMaterial;
  /** 套用外觀選項（只改材質設定） */
  apply(look: KaijuLook): void;
  dispose(): void;
}

/**
 * grain：紙紋貼圖；detail：和其他紙一樣的表面細節；
 * sun：光源「從哪裡來」的方向（世界座標，從場景指向光源），反光用它算。
 */
export function createKaijuMaterials(
  grain: THREE.Texture,
  detail: SurfaceDetail,
  sun: THREE.Vector3,
): KaijuMaterials {
  const make = (reference: string) => {
    const material = createPaperMaterial({ vertexColors: true, map: grain, bumpScale: 3 }, detail);
    const uniforms: KaijuUniforms = {
      uRimDir: { value: sun.clone().normalize() },
      uRim: { value: 0 },
      uToneColor: { value: new THREE.Color() },
      uToneRef: { value: luma(reference) },
      uToneContrast: { value: 1 },
      uToneMix: { value: 0 },
      uLineColor: { value: new THREE.Color(LINE_COLOR) },
      uLine: { value: 0 },
    };
    patchKaijuMaterial(material, uniforms);
    return { material, uniforms };
  };
  const body = make(COLOR.body);
  const belly = make(COLOR.belly);
  const textures = new Map<SkinPattern, SkinTextures>();
  const texturesOf = (pattern: SkinPattern) => {
    let set = textures.get(pattern);
    if (!set) {
      set = createSkinTextures(pattern);
      textures.set(pattern, set);
    }
    return set;
  };

  return {
    body: body.material,
    belly: belly.material,
    apply(look) {
      body.uniforms.uRim.value = RIM_LEVELS[look.rim];
      const tone = TONE_COLORS[look.tone];
      for (const [part, key] of [
        [body, 'body'],
        [belly, 'belly'],
      ] as const) {
        part.uniforms.uToneMix.value = tone ? 1 : 0;
        if (tone) {
          part.uniforms.uToneColor.value.set(tone[key]);
          part.uniforms.uToneContrast.value = tone.contrast;
        }
      }
      // 只有細格的縫提亮，而且只在沒換膚色（深）時；換了膚色就用原本的「縫比較暗」
      body.uniforms.uLine.value = look.pattern === 'mosaic' && !tone ? 0.55 : 0;
      if (look.pattern) {
        const textures = texturesOf(look.pattern);
        applySkin(body.material, look.pattern, textures);
        // 紋理粗細：1 是預設，越大格子越粗
        const repeat = 1 / (SKIN_TILE[look.pattern] * look.scale);
        textures.color.repeat.set(repeat, repeat);
        textures.bump.repeat.set(repeat, repeat);
      } else {
        body.material.map = grain;
        body.material.bumpMap = null;
        body.material.needsUpdate = true;
      }
    },
    dispose() {
      body.material.dispose();
      belly.material.dispose();
      for (const set of textures.values()) {
        set.color.dispose();
        set.bump.dispose();
      }
    },
  };
}
