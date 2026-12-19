// 精细低模（GLB，CC BY 4.0）的加载器。
//
// 原版 cyber-probe 读的是 .mjs 模块（那部分许可不允许再分发）；
// 这个主题改为直接读 .glb 网格 —— .glb 采用 CC BY 4.0，允许随作品再分发；
// 每件文件的 asset.copyright / asset.extras 里保留了完整署名与来源，不要剥离。
//
// 同一份 GLB 会被多处复用（草垛 ×5、橡树 ×2…），所以这里缓存**原始 scene**，
// 调用方每次 clone 一份再摆位；几何体与材质由 clone 共享，不会重复吃显存。

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { LITE } from './prefs.js?v=1.10.3';

const MODEL_DIR = new URL('../vendor/models/', import.meta.url).href;

// ---------- 材质统一 ----------
// GLB 自带的是 PBR（Standard）材质，和场景里自建的 Lambert 道具是两套光照语言。
// 统一转成带环境反光的 Standard；再按模型类别注入程序化 PBR 细节：
//   · 3D 对象空间噪声生成的木纹 / 瓦片 / 石斑 / 干草 / 叶簇 / 金属拉丝锈迹 / 布料编织 / 毛发 / 泥土 / 雪粒
//   · 粗糙度随纹理变化，金属件单独给 metalness / envMapIntensity
//   · 桌面端再用屏幕导数做 bump 法线扰动（无需 UV / 贴图文件）；手机端只用纹理与粗糙度，省流量档退回最轻的颗粒
// 同一份源材质只转一次（WeakMap 缓存）：原来每个 mesh 各建一份材质，场景里会多出上百个重复材质。
const TINT = new THREE.Color(0xf6efe2);
const convCache = new WeakMap();

const KINDS = ['wood', 'shinglewood', 'stone', 'hay', 'foliage', 'metal', 'cloth', 'fur', 'dirt', 'snow'];
const PROFILE = {
  wood:        { kind: 0, rough: 0.78, metal: 0.02, env: 0.55, bump: 0.045 },
  shinglewood: { kind: 1, rough: 0.82, metal: 0.00, env: 0.50, bump: 0.060 },
  stone:       { kind: 2, rough: 0.94, metal: 0.00, env: 0.40, bump: 0.035 },
  hay:         { kind: 3, rough: 0.96, metal: 0.00, env: 0.35, bump: 0.050 },
  foliage:     { kind: 4, rough: 0.90, metal: 0.00, env: 0.45, bump: 0.030 },
  metal:       { kind: 5, rough: 0.42, metal: 0.55, env: 1.10, bump: 0.012 },
  cloth:       { kind: 6, rough: 0.95, metal: 0.00, env: 0.35, bump: 0.030 },
  fur:         { kind: 7, rough: 0.92, metal: 0.00, env: 0.45, bump: 0.025 },
  dirt:        { kind: 8, rough: 0.97, metal: 0.00, env: 0.35, bump: 0.040 },
  snow:        { kind: 9, rough: 0.82, metal: 0.00, env: 0.60, bump: 0.020 },
};
const MODEL_KIND = {
  'chicken-coop-371f97': 'shinglewood', 'open-stable-dbf2d5': 'shinglewood',
  'fire-lookout-tower-75a129': 'shinglewood', 'gabled-farmhouse-c7534f': 'shinglewood',
  'wheelbarrow-0f8406': 'wood', 'wooden-crate-e46521': 'wood', 'water-trough-df3ced': 'wood',
  'beehive-2e70bf': 'wood', 'split-log-bench-289780': 'wood', 'heavy-timber-picnic-table-1ac060': 'wood',
  'firewood-stack-810f49': 'wood', 'stream-water-wheel-ea2d68': 'wood', 'wooden-rowboat-916981': 'wood',
  'signpost-0bf523': 'wood', 'log-stump-1d65a5': 'wood', 'snow-capped-log-pile-8719e7': 'wood',
  'stone-well-b2dfcd': 'stone', 'lake-pebbles-6c0359': 'stone',
  'hay-bale-079e8c': 'hay', 'scarecrow-334079': 'cloth',
  'compost-heap-dfec38': 'dirt',
  'burro-with-marigold-panniers-1f04ab': 'fur', 'farm-dog-723730': 'fur',
  'oak-tree-50ee7c': 'foliage', 'broadleaf-oak-997c22': 'foliage', 'apple-tree-ef0ba0': 'foliage',
  'plum-tree-565179': 'foliage', 'reed-bed-bbbefb': 'foliage', 'lily-pads-b0c5d0': 'foliage',
  'mushroom-cluster-f2e3ba': 'foliage', 'sunflower-80ce15': 'foliage', 'pumpkin-crop-7de137': 'foliage',
  'snow-laden-spruce-36716e': 'foliage', 'dwarf-pine-mat-faee77': 'foliage',
  'compact-tractor-35b84b': 'metal', 'hand-water-pump-448037': 'metal', 'cauldron-on-coals-ddbab6': 'metal',
  'grain-silo-58ca67': 'metal', 'watering-can-b22758': 'metal',
  'feed-sack-c84641': 'cloth', 'snowman-18c02d': 'snow',
};
// 桌面端：纹理 + bump 法线；手机端：纹理 + 粗糙度（不做屏幕导数 bump）；省流量档：最轻颗粒
const pfDetail = LITE ? 0 : (typeof innerWidth === 'number' && innerWidth >= 760 ? 2 : 1);

const PF_VERT = `
varying vec3 vPfLocal;
varying vec3 vPfNLocal;`;
const PF_FRAG_COMMON = `
varying vec3 vPfLocal;
varying vec3 vPfNLocal;
uniform float uPfBump;
float pfHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float pfNoise3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pfHash31(i), pfHash31(i + vec3(1,0,0)), f.x), mix(pfHash31(i + vec3(0,1,0)), pfHash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pfHash31(i + vec3(0,0,1)), pfHash31(i + vec3(1,0,1)), f.x), mix(pfHash31(i + vec3(0,1,1)), pfHash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float pfFbm(vec3 p) {
  float s = pfNoise3(p) * 0.58 + pfNoise3(p * 2.03 + 17.1) * 0.28;
#if PF_DETAIL >= 2
  s += pfNoise3(p * 4.11 + 43.7) * 0.14;
#else
  s *= 1.08;
#endif
  return s;
}
float pfHeight = 0.0;
float pfRoughMul = 1.0;`;
const PF_COLOR_BLOCK = `
{
  vec3 p = vPfLocal;
  vec3 nl = normalize(vPfNLocal);
  float pat = 1.0;
  float h = 0.0;
  float rm = 1.0;
#if PF_KIND == 0
  float w = pfFbm(vec3(p.x * 6.5, p.y * 0.9, p.z * 6.5));
  float gr = pfNoise3(vec3(p.x * 42.0, p.y * 2.4, p.z * 42.0));
  float lines = smoothstep(0.42, 0.68, gr);
  pat = 0.88 + (w - 0.5) * 0.26;
  pat *= mix(1.0, 0.84, lines * 0.62);
  rm = 0.94 + w * 0.16;
  h = w * 0.55 + lines * 0.45;
  diffuseColor.rgb *= pat;
#elif PF_KIND == 1
  float w = pfFbm(vec3(p.x * 6.5, p.y * 0.9, p.z * 6.5));
  float gr = pfNoise3(vec3(p.x * 42.0, p.y * 2.4, p.z * 42.0));
  float woodPat = (0.88 + (w - 0.5) * 0.26) * mix(1.0, 0.84, smoothstep(0.42, 0.68, gr) * 0.6);
  vec2 suv = p.xz + vec2(p.y * 0.35, -p.y * 0.22);
  vec2 cell = vec2(0.46, 0.28);
  float row = floor(suv.y / cell.y);
  vec2 f = vec2(fract(suv.x / cell.x + mod(row, 2.0) * 0.5), fract(suv.y / cell.y));
  float edge = smoothstep(0.0, 0.10, f.x) * smoothstep(1.0, 0.91, f.x) * smoothstep(0.0, 0.13, f.y) * smoothstep(1.0, 0.89, f.y);
  float sh = pfHash31(vec3(floor(suv.x / cell.x), row, 3.7));
  float shPat = (0.76 + edge * 0.28) * (0.9 + sh * 0.18);
  float top = smoothstep(0.32, 0.62, abs(nl.y));
  pat = mix(woodPat, shPat, top);
  rm = mix(0.96 + w * 0.14, 0.88 + sh * 0.2, top);
  h = mix(w * 0.5 + gr * 0.3, f.y * (1.0 - edge) * 0.8 + edge * 0.25 + sh * 0.2, top);
  diffuseColor.rgb *= pat;
#elif PF_KIND == 2
  float a = pfFbm(p * 3.6);
  float b = pfNoise3(p * 18.0);
  float sp = smoothstep(0.8, 0.93, pfNoise3(p * 9.0 + 5.0));
  pat = 0.82 + a * 0.34 + (b - 0.5) * 0.1;
  diffuseColor.rgb += vec3(0.016, 0.015, 0.013) * sp;
  diffuseColor.rgb *= pat;
  rm = 1.02 - a * 0.1;
  h = a * 0.75 + b * 0.25;
#elif PF_KIND == 3
  float s1 = pfNoise3(vec3(p.x * 4.0, p.y * 28.0, p.z * 12.0));
  float s2 = pfNoise3(vec3(p.x * 18.0, p.y * 70.0, p.z * 40.0));
  pat = 0.84 + s1 * 0.3 + (s2 - 0.5) * 0.12;
  diffuseColor.rgb *= vec3(pat, pat * 0.98, pat * 0.94);
  rm = 1.04;
  h = s1 * 0.6 + s2 * 0.4;
#elif PF_KIND == 4
  float f = pfFbm(p * 5.2);
  float dots = smoothstep(0.55, 0.72, pfNoise3(p * 11.0 + 5.0));
  float fine = pfNoise3(p * 26.0);
  pat = 0.84 + f * 0.32 + (fine - 0.5) * 0.1;
  pat *= mix(1.0, 0.93, dots * 0.55);
  diffuseColor.rgb *= mix(vec3(pat), vec3(pat * 0.94, pat * 1.05, pat * 0.88), dots * 0.55);
  rm = 0.98 + f * 0.06;
  h = f * 0.55 + dots * 0.45;
#elif PF_KIND == 5
  float br = pfNoise3(vec3(p.x * 26.0, p.y * 5.0, p.z * 26.0));
  float n = pfFbm(p * 3.0);
  float rust = smoothstep(0.62, 0.8, pfNoise3(p * 3.3 + 7.0));
  pat = 0.92 + (n - 0.5) * 0.16;
  diffuseColor.rgb *= pat * (0.96 + br * 0.08);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.74, 0.5) * 0.9, rust * 0.3);
  rm = 0.8 + rust * 0.5 + br * 0.15;
  h = br * 0.5 + n * 0.2;
#elif PF_KIND == 6
  float weave = 0.5 + 0.5 * sin(p.x * 85.0 + p.y * 30.0) * sin(p.z * 85.0 - p.y * 30.0);
  float fuzz = pfNoise3(p * 30.0);
  pat = 0.9 + (weave - 0.5) * 0.14 + (fuzz - 0.5) * 0.1;
  rm = 1.05;
  h = weave * 0.55 + fuzz * 0.45;
  diffuseColor.rgb *= pat;
#elif PF_KIND == 7
  float st = pfNoise3(vec3(p.x * 34.0, p.y * 10.0, p.z * 34.0));
  float f = pfFbm(p * 4.0);
  pat = 0.86 + f * 0.3 + (st - 0.5) * 0.18;
  rm = 1.02;
  h = st * 0.55 + f * 0.3;
  diffuseColor.rgb *= pat;
#elif PF_KIND == 8
  float a = pfFbm(p * 5.0);
  float b = pfNoise3(p * 22.0);
  pat = 0.82 + a * 0.34 + (b - 0.5) * 0.14;
  rm = 1.05;
  h = a * 0.7 + b * 0.3;
  diffuseColor.rgb *= pat;
#elif PF_KIND == 9
  float f = pfFbm(p * 4.5);
  float sp = smoothstep(0.86, 0.95, pfNoise3(p * 38.0));
  pat = 0.94 + f * 0.1;
  diffuseColor.rgb *= pat;
  diffuseColor.rgb += vec3(0.035, 0.045, 0.055) * sp;
  rm = 0.92 - f * 0.1;
  h = f * 0.5 + sp * 0.2;
#endif
  pfHeight = h;
  pfRoughMul = rm;
}`;
const PF_BUMP_BLOCK = `
{
  vec3 dpx = dFdx(-vViewPosition);
  vec3 dpy = dFdy(-vViewPosition);
  float hx = dFdx(pfHeight) * uPfBump;
  float hy = dFdy(pfHeight) * uPfBump;
  vec3 r1 = cross(dpy, normal);
  vec3 r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  normal = normalize(abs(det) * normal - grad);
}`;

function unifyMaterials(root, id) {
  const kindName = MODEL_KIND[id] || 'wood';
  const prof = PROFILE[kindName] || PROFILE.wood;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const conv = (m) => {
      if (m.isMeshStandardMaterial && m.userData.__unified) return m;
      if (convCache.has(m)) return convCache.get(m);
      const next = new THREE.MeshStandardMaterial({
        map: m.map || null,
        color: (m.color || new THREE.Color(0xffffff)).clone().multiply(TINT),
        vertexColors: !!m.vertexColors,
        transparent: !!m.transparent,
        opacity: m.opacity === undefined ? 1 : m.opacity,
        alphaTest: m.alphaTest || 0,
        side: m.side,
        depthWrite: m.depthWrite,
        roughness: pfDetail > 0 ? prof.rough : Math.max(0.42, Math.min(1, (m.roughness ?? 0.85) * 0.8)),
        metalness: pfDetail > 0 ? prof.metal : (m.metalness || 0),
        envMapIntensity: pfDetail > 0 ? prof.env : 0.55,
      });
      next.userData.__unified = true;
      if (pfDetail > 0) {
        next.onBeforeCompile = (shader) => {
          shader.uniforms.uPfBump = { value: prof.bump };
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>${PF_VERT}`)
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPfLocal = position;\nvPfNLocal = normal;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n#define PF_KIND ${prof.kind}\n#define PF_DETAIL ${pfDetail}${PF_FRAG_COMMON}`)
            .replace('#include <color_fragment>', `#include <color_fragment>${PF_COLOR_BLOCK}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * pfRoughMul, 0.08, 1.0);`)
            .replace('#include <normal_fragment_maps>', pfDetail >= 2 ? `#include <normal_fragment_maps>${PF_BUMP_BLOCK}` : '#include <normal_fragment_maps>');
        };
        next.customProgramCacheKey = () => `pf-pbr-${kindName}-${pfDetail}`;
      } else {
        // 省流量档：只保留最轻的程序化颗粒，省 GPU
        next.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vPfLocal;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPfLocal = position;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
              varying vec3 vPfLocal;
              float pfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
              float pfNoise(vec3 x) {
                vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
                return mix(mix(mix(pfHash(i), pfHash(i + vec3(1,0,0)), f.x), mix(pfHash(i + vec3(0,1,0)), pfHash(i + vec3(1,1,0)), f.x), f.y),
                           mix(mix(pfHash(i + vec3(0,0,1)), pfHash(i + vec3(1,0,1)), f.x), mix(pfHash(i + vec3(0,1,1)), pfHash(i + vec3(1,1,1)), f.x), f.y), f.z);
              }`)
            .replace('#include <color_fragment>', `#include <color_fragment>
              { float n = pfNoise(vPfLocal * 5.5) * 0.65 + pfNoise(vPfLocal * 13.0) * 0.35;
                diffuseColor.rgb *= 0.92 + n * 0.16; }`);
        };
        next.customProgramCacheKey = () => 'pf-grain';
      }
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      if (m.map && 'anisotropy' in m.map) m.map.anisotropy = Math.max(m.map.anisotropy, 4);
      convCache.set(m, next);
      return next;
    };
    const wasArray = Array.isArray(o.material);
    const list = wasArray ? o.material : [o.material];
    const out = list.map(conv);
    o.material = wasArray ? out : out[0];
  });
}

const loader = new GLTFLoader();
const cache = new Map();

/** 加载一件模型；同一 id 只下载一次。返回原始 scene（**不要直接 add 到场景**，先 clone）。 */
export function loadModel(id, timeout = 8000) {
  let p = cache.get(id);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout: ${id}`)), timeout);
      loader.load(
        MODEL_DIR + id + '.glb',
        (gltf) => {
          clearTimeout(timer);
          const scene = gltf.scene || gltf.scenes?.[0];
          if (!scene) { reject(new Error(`empty glb: ${id}`)); return; }
          scene.traverse((m) => {
            if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
          });
          unifyMaterials(scene, id);   // 统一成 Standard + 暖色 tint + 按类别程序化 PBR 细节
          resolve(scene);
        },
        undefined,
        (e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(`load failed: ${id}`)); },
      );
    });
    p.catch(() => cache.delete(id));    // 失败了下次还能重试
    cache.set(id, p);
  }
  return p;
}

/** 摆位用：克隆一份（共享几何体/材质）。
 *  ⚠ 必须用 SkeletonUtils.clone：驴/狗是带骨骼的 SkinnedMesh，普通 clone 不会
 *  重新绑定骨架 —— 克隆出来的模型会按**原始骨骼**（原点）渲染，看起来像被摆到了场地中央。 */
export async function cloneModel(id, timeout) {
  const scene = await loadModel(id, timeout);
  const g = cloneSkinned(scene);
  // 整棵子树都标上：几何体/材质是**与缓存共享**的，任何一处 dispose 都会连累
  // 别的实体和下一次重建。dispose 侧（dog.js）按这个标记跳过。（只标根节点不够 ——
  // 遍历会走到子网格，那里 userData 是空的。）
  g.traverse((o) => { o.userData.pf = o.userData.pf || id; });
  return g;
}
