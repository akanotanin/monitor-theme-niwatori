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
// GLB 自带的是 PBR（Standard）材质，和场景里自建的 Lambert 道具是两套光照语言：
// 一个偏写实、一个偏平面，同框就会"两种画风"。这里在模型缓存前统一转成 Lambert，
// 并乘一层暖色 tint（压掉贴图里的高饱和与金属感），让精细模型落进同一套色板里。
const TINT = new THREE.Color(0xf6efe2);
function unifyMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const conv = (m) => {
      if (m.isMeshLambertMaterial && m.userData.__unified) return m;
      const next = new THREE.MeshLambertMaterial({
        map: m.map || null,
        color: (m.color || new THREE.Color(0xffffff)).clone().multiply(TINT),
        vertexColors: !!m.vertexColors,
        transparent: !!m.transparent,
        opacity: m.opacity === undefined ? 1 : m.opacity,
        alphaTest: m.alphaTest || 0,
        side: m.side,
        depthWrite: m.depthWrite,
      });
      next.userData.__unified = true;
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      if (m.map && 'anisotropy' in m.map) m.map.anisotropy = Math.max(m.map.anisotropy, 4);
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
          unifyMaterials(scene);   // 统一成 Lambert + 暖色 tint，和自建道具同一套光照语言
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
