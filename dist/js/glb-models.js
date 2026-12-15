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

const MODEL_DIR = new URL('../vendor/models/', import.meta.url).href;

// ---------- 材质统一 ----------
// GLB 自带的是 PBR（Standard）材质，和场景里自建的 Lambert 道具是两套光照语言。
// 统一转成带一点环境反光的 Standard（低粗糙度 + 低 env 强度）：保留 PBR 的细微高光/体积感，
// 又乘一层暖色 tint 压掉贴图里的高饱和与金属感，让精细模型落进同一套色板里。
// ★ 同一份源材质只转一次（WeakMap 缓存）：原来每个 mesh 各建一份材质，场景里会多出上百个重复材质。
const TINT = new THREE.Color(0xf6efe2);
const convCache = new WeakMap();
function unifyMaterials(root) {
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
        roughness: Math.max(0.42, Math.min(1, (m.roughness ?? 0.85) * 0.8)),
        metalness: m.metalness || 0,
        envMapIntensity: 0.55,
      });
      next.userData.__unified = true;
      // 极轻的程序化表面颗粒（object-space 三线性噪声 ±8%）：低模纯顶点色不再像塑料块，
      // 近看有手绘/微缩模型那种细微色差；不依赖贴图，也不改变轮廓。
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
          unifyMaterials(scene);   // 统一成 Standard + 暖色 tint + 颗粒 shader，和自建道具同一套光照语言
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
