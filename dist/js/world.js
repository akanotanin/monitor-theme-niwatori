// cyber-probe 世界：地形高度场、地面、光照、天空、低模道具（围栏/鸡舍/饲料槽/草垛/树/石/水井/菜园/稻草人/风车）、远景、草丛与野花。
// 几何比例、配色、光照强度与阴影参数对齐参考站观感（代码为本项目自有实现，不含任何隐私数据）。
//
// ⚠ 静态零件全部按材质合进少量 BufferGeometry（mergeGeos）：道具变多但 draw call 反而比原来少，
//   手机上不会因为“场景更丰富”而掉帧。改这里不用管 draw call 数量，只要别把每件道具做成独立 Mesh。

import * as THREE from 'three';
import { resolveSeason, resolveXmas } from './season.js?v=1.10.2';
import { createWeather } from './weather.js?v=1.10.2';

export const WORLD_HALF = 26;      // 场地半宽（正方形 -26..26）
export const BOUNDS = WORLD_HALF;

// 小山坡：高斯高度场（渲染、本地预测、联机服三处必须一致）
const HILL = { x: 14, z: 13, h: 2.4, sigma2: 30 };
export function groundHeight(x, z) {
  const dx = x - HILL.x, dz = z - HILL.z;
  return HILL.h * Math.exp(-(dx * dx + dz * dz) / HILL.sigma2);
}

// 菜园三畦（渲染、障碍表、作物摆放共用同一组数）
const GARDEN = { x: 17.5, zs: [5.6, 8.2, 10.8], w: 7, d: 1.6 };

// ⚠ 菜园正好压在小山包的坡上：一整条 7m 的平畦必然「下坡侧悬空、上坡侧埋进土里」（用户报过两次）
//   → 按 ~1.75m 一段做成梯田，每段各自拿「四角最高地面」当畦面、最低地面当土体底面。
const GARDEN_SEG = 1.75;
const GARDEN_BEDS = (() => {
  const out = [];
  const n = Math.max(1, Math.round(GARDEN.w / GARDEN_SEG));
  const seg = GARDEN.w / n;
  for (const z of GARDEN.zs) {
    for (let i = 0; i < n; i++) {
      const x0 = GARDEN.x - GARDEN.w / 2 + i * seg, x1 = x0 + seg;
      let gmin = 1e9, gmax = -1e9;
      for (const [px, pz] of [[x0, z - GARDEN.d / 2], [x1, z - GARDEN.d / 2],
        [x0, z + GARDEN.d / 2], [x1, z + GARDEN.d / 2], [(x0 + x1) / 2, z]]) {
        const g = groundHeight(px, pz);
        gmin = Math.min(gmin, g);
        gmax = Math.max(gmax, g);
      }
      out.push({ x0, x1, cx: (x0 + x1) / 2, z, top: gmax + 0.2, bot: gmin - 0.1 });
    }
  }
  return out;
})();
/** 畦面高度：作物要坐在畦面上（直接用裸地形高度会穿出土面 / 悬在土面上） */
function gardenSurface(x, z) {
  for (const b of GARDEN_BEDS) {
    if (Math.abs(z - b.z) <= GARDEN.d / 2 + 0.1 && x >= b.x0 - 0.2 && x <= b.x1 + 0.2) return b.top;
  }
  return groundHeight(x, z) + 0.2;
}

// 土路折线（主路：鸡舍门口 → 场地中央 → 饲料槽；支线：主路 → 菜园）
const PATH_MAIN = [[-11, -6.2], [-9.2, -3.8], [-6.0, -1.0], [-1.4, 2.4], [3.2, 6.2], [7.4, 9.4], [9, 10.7]];
const PATH_BRANCH = [[3.2, 6.2], [6.6, 5.6], [10.2, 5.1], [13.6, 4.9], [15.2, 4.7]];
const PATH_WELL = [[-1.4, 2.4], [-2.1, -4.0], [-2.4, -9.5], [-2.1, -14.5], [-2, -16.4]];
// 大门 → 中央岔路口：让右栅栏的门有路可走，场地形成一条环线
const PATH_GATE = [[24.4, -2], [19.2, -1.2], [13.6, 0.8], [8.2, 3.4], [3.2, 6.2]];
// 菜园西侧绕回饲料槽：和主路接上，形成一条环线
const PATH_LOOP = [[15.2, 4.7], [12.8, 6.6], [12.0, 9.2], [9, 10.7]];
// 大门 → 围栏外的邻居家（门前小路，让那栋房子不再是"孤零零一个盒子"）
const PATH_NEIGHBOR = [[25.9, -2.2], [27.3, -4.5], [28.5, -6.5], [29.5, -7.9]];
const PATH_ALL = [PATH_MAIN, PATH_BRANCH, PATH_WELL, PATH_GATE, PATH_LOOP, PATH_NEIGHBOR];

// 岔路口那片碎石场院的范围（草/花/落叶要避开，否则草从场院里钻出来）
function inYard(x, z) {
  const dx = (x - 6.4) / 4.4, dz = (z - 8.6) / 3.2;
  return dx * dx + dz * dz < 1;
}

// 点到折线的最近距离（草和花要避开路面，不然草会从土路里长出来）
function distToPath(x, z) {
  let best = 1e9;
  for (const pts of PATH_ALL) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2));
      best = Math.min(best, Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t)));
    }
  }
  return best;
}

// 固定种子伪随机：装饰物每次刷新位置一致，画面稳定
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 草地贴图：基色 + 柔边色斑 + 细颗粒。
// 两条硬要求：
//   1) **必须无缝**：贴图按 6×6 平铺，任何画到边上的色斑都要在对边补一份，否则俯视就是一张棋盘
//      （用户截图里最明显的就是拼接线）；
//   2) 别太花：第一版 700 个硬边椭圆、alpha 0.3，俯视像迷彩 —— 改成柔边贴片 + 低透明度，
//      数量降下来，整体读成"草地有深浅"，而不是"地上画了一堆圈"。
const GROUND_BASE = { spring: '#9ac06c', summer: '#7aa152', autumn: '#8fa862', winter: '#e2e9f0' };
const GROUND_PATCH = {
  spring: ['#88ae5c', '#b7d086'],
  summer: ['#527a40', '#7ba45f'],
  autumn: ['#7f9b57', '#a9be78'],
  winter: ['#c9d5e2', '#f8fbff'],
};
// 各向异性过滤档位：buildScene 里按 GPU 能力设一次。默认 1 时，地面/土路这类掠射角上的
// 大贴图会被 mipmap 糊成一片（近处草纹全丢），这是最便宜的一档清晰度提升。
let MAX_ANISO = 1;
const aniso = (tex) => { tex.anisotropy = MAX_ANISO; return tex; };

/** 柔边圆斑（径向渐变的 alpha 遮罩 + 纯色填充），给地面色斑用 */
function softBlob(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 128);
  return c;
}

// 草叶配色：贴图里直接画上万根短笔触 —— 只靠色斑的话，近看就是一块块绿色，
// 只有"草叶"才读得出是草地。四色按季节走。
const GROUND_BLADE = {
  spring: ['rgba(104,148,66,0.5)', 'rgba(140,180,88,0.45)', 'rgba(86,124,54,0.45)', 'rgba(164,200,110,0.35)'],
  summer: ['rgba(86,124,58,0.5)', 'rgba(112,152,74,0.45)', 'rgba(70,104,48,0.45)', 'rgba(138,176,92,0.35)'],
  autumn: ['rgba(118,146,74,0.45)', 'rgba(154,176,96,0.4)', 'rgba(96,124,60,0.42)', 'rgba(184,196,116,0.32)'],
  winter: ['rgba(172,189,210,0.42)', 'rgba(255,255,255,0.4)', 'rgba(146,165,190,0.38)', 'rgba(208,222,238,0.35)'],
};

function groundTexture(season) {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = GROUND_BASE[season] || GROUND_BASE.summer;
  g.fillRect(0, 0, S, S);
  const rand = mulberry32(7);
  const blobs = (GROUND_PATCH[season] || GROUND_PATCH.summer).map(softBlob);

  // 大块色斑：数量与透明度再压一点，只负责"这块地和那块地深浅不同"，别把草地弄得脏兮兮
  for (let i = 0; i < 120; i++) {
    const b = blobs[i % 2];
    const w = 90 + rand() * 260, h = w * (0.55 + rand() * 0.6);
    const x = rand() * S, y = rand() * S;
    g.globalAlpha = 0.05 + rand() * 0.07;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        const px = x + dx, py = y + dy;
        if (px + w < 0 || px - w > S || py + h < 0 || py - h > S) continue;
        g.drawImage(b, px - w / 2, py - h / 2, w, h);
      }
    }
  }
  g.globalAlpha = 1;

  // 草叶：上万根短笔触，略带同一方向的倾斜（像被风吹过）；靠边的在对边补一份，平铺无缝
  const bladeCols = GROUND_BLADE[season] || GROUND_BLADE.summer;
  const stroke = (x, y, len, ang, color, w) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(ang) * len * 0.45, y + Math.sin(ang) * len);
    g.stroke();
  };
  const wrapDraw = (x, y, fn) => {
    const xs = x < 14 ? [x, x + S] : x > S - 14 ? [x, x - S] : [x];
    const ys = y < 14 ? [y, y + S] : y > S - 14 ? [y, y - S] : [y];
    for (const px of xs) for (const py of ys) fn(px, py);
  };
  for (let i = 0; i < 10500; i++) {
    const x = rand() * S, y = rand() * S;
    const len = 3 + rand() * 7.5;
    const ang = -Math.PI / 2 + (rand() - 0.5) * 1.1;
    const color = bladeCols[Math.floor(rand() * bladeCols.length)];
    const w = 0.7 + rand() * 1.3;
    wrapDraw(x, y, (px, py) => stroke(px, py, len, ang, color, w));
  }
  // 小点 / 土粒：把草叶之间的缝打散
  for (let i = 0; i < 1500; i++) {
    const x = rand() * S, y = rand() * S, r = 0.6 + rand() * 2;
    const col = rand() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(26,36,16,0.05)';
    wrapDraw(x, y, (px, py) => { g.fillStyle = col; g.beginPath(); g.arc(px, py, r, 0, 6.29); g.fill(); });
  }
  if (season === 'winter') {   // 霜点：让灰绿底有一点雪的反光，别整片发死
    const frost = softBlob('#f5faff');
    for (let i = 0; i < 200; i++) {
      const w = 10 + rand() * 40, h = w * (0.5 + rand() * 0.5);
      const x = rand() * S, y = rand() * S;
      g.globalAlpha = 0.05 + rand() * 0.1;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        const px = x + dx, py = y + dy;
        if (px + w < 0 || px - w > S || py + h < 0 || py - h > S) continue;
        g.drawImage(frost, px - w / 2, py - h / 2, w, h);
      }
    }
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

// 土路贴图：土黄底 + 细碎砂石，两侧压深一点（踩实的车辙）
function dirtTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ab8859';
  g.fillRect(0, 0, 256, 256);
  const rand = mulberry32(23);
  for (let i = 0; i < 700; i++) {
    const x = rand() * 256, y = rand() * 256, r = 0.8 + rand() * 5;
    g.fillStyle = rand() < 0.5 ? 'rgba(138,106,68,0.28)' : 'rgba(200,172,126,0.26)';
    g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill();
  }
  // 两侧压深一点，再把最外缘擦成透明（羽化边，避免路是一条硬边色块）
  const grdL = g.createLinearGradient(0, 0, 30, 0);
  grdL.addColorStop(0, 'rgba(112,92,52,0.5)'); grdL.addColorStop(1, 'rgba(112,92,52,0)');
  g.fillStyle = grdL; g.fillRect(0, 0, 30, 256);
  const grdR = g.createLinearGradient(256, 0, 226, 0);
  grdR.addColorStop(0, 'rgba(112,92,52,0.5)'); grdR.addColorStop(1, 'rgba(112,92,52,0)');
  g.fillStyle = grdR; g.fillRect(226, 0, 30, 256);
  g.globalCompositeOperation = 'destination-out';
  const fadeL = g.createLinearGradient(0, 0, 34, 0);
  fadeL.addColorStop(0, 'rgba(0,0,0,1)'); fadeL.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fadeL; g.fillRect(0, 0, 34, 256);
  const fadeR = g.createLinearGradient(256, 0, 222, 0);
  fadeR.addColorStop(0, 'rgba(0,0,0,1)'); fadeR.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fadeR; g.fillRect(222, 0, 34, 256);
  // 边缘再啃一些随机缺口，路沿就不会是一条干净的直线
  for (let i = 0; i < 90; i++) {
    const side = i % 2 ? 0 : 256;
    const y = (i * 37.7) % 256;
    const r = 3 + ((i * 13) % 9);
    g.beginPath();
    g.arc(side + (side === 0 ? 1 : -1) * (4 + ((i * 7) % 26)), y, r, 0, 6.29);
    g.fillStyle = 'rgba(0,0,0,0.85)';
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

// 农田贴图：麦垄条纹 + 颗粒（围栏外的田块用）
function fieldTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c6ad5c';
  g.fillRect(0, 0, 256, 256);
  const rand = mulberry32(31);
  for (let i = 0; i < 256; i += 10) {
    g.fillStyle = (i / 10) % 2 ? 'rgba(166,140,64,0.55)' : 'rgba(226,205,126,0.45)';
    g.fillRect(i, 0, 5, 256);
  }
  for (let i = 0; i < 260; i++) {
    g.fillStyle = 'rgba(150,130,60,0.22)';
    g.fillRect(rand() * 256, rand() * 256, 2 + rand() * 6, 1 + rand() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

// 碎石场院贴图（岔路口那片踩实的院子）
function yardTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b09a72';
  g.fillRect(0, 0, 256, 256);
  const rand = mulberry32(57);
  for (let i = 0; i < 420; i++) {
    const x = rand() * 256, y = rand() * 256, r = 1.5 + rand() * 6;
    g.fillStyle = rand() < 0.5 ? 'rgba(150,132,98,0.32)' : 'rgba(206,190,158,0.3)';
    g.beginPath(); g.ellipse(x, y, r, r * 0.7, rand() * 3.14, 0, 6.29); g.fill();
  }
  // 径向羽化：外缘擦成透明，和草地自然过渡（硬边矩形一眼假）
  g.globalCompositeOperation = 'destination-out';
  const fade = g.createRadialGradient(128, 128, 60, 128, 128, 128);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.6, 'rgba(0,0,0,0.45)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade; g.fillRect(0, 0, 256, 256);
  // 沿边缘啃出不规则缺口（不然还是一圈干净的椭圆）
  for (let i = 0; i < 110; i++) {
    const a = (i * 2.399) % 6.283;
    const rr = 100 + ((i * 29) % 34);
    g.beginPath();
    g.arc(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr * 0.72, 6 + ((i * 11) % 12), 0, 6.29);
    g.fillStyle = 'rgba(0,0,0,0.9)';
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

// 软边土斑：鸡舍门口、水井边、饲料槽前那种被踩秃的地面
function patchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  grd.addColorStop(0, 'rgba(126,98,58,0.62)');
  grd.addColorStop(0.55, 'rgba(126,98,58,0.34)');
  grd.addColorStop(1, 'rgba(126,98,58,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(64, 64, 63, 0, 6.29); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

const MAT = {
  fence: new THREE.MeshLambertMaterial({ color: 0x9a6a3a }),
  fenceTop: new THREE.MeshLambertMaterial({ color: 0x7a5230 }),
  coopWall: new THREE.MeshLambertMaterial({ color: 0xb5553d }),
  coopRoof: new THREE.MeshLambertMaterial({ color: 0x6b4a3a }),
  coopDoor: new THREE.MeshLambertMaterial({ color: 0x3a2a20 }),
  coopTrim: new THREE.MeshLambertMaterial({ color: 0xf0e6d0 }),
  trough: new THREE.MeshLambertMaterial({ color: 0x8a7a5a }),
  water: new THREE.MeshStandardMaterial({ color: 0x5aa7d6, roughness: 0.2, metalness: 0, envMapIntensity: 0.95 }),
  waterDeep: new THREE.MeshStandardMaterial({ color: 0x2d6f97, roughness: 0.28, metalness: 0, envMapIntensity: 0.8 }),
  waterLight: new THREE.MeshStandardMaterial({ color: 0x93d6ef, roughness: 0.14, metalness: 0, envMapIntensity: 1.1 }),
  hay: new THREE.MeshLambertMaterial({ color: 0xd8b95a }),
  hayDark: new THREE.MeshLambertMaterial({ color: 0xb08f3c }),
  trunk: new THREE.MeshLambertMaterial({ color: 0x7a5230 }),
  leaf: new THREE.MeshLambertMaterial({ color: 0x5f7f4a }),
  leaf2: new THREE.MeshLambertMaterial({ color: 0x6f8c56 }),
  pine: new THREE.MeshLambertMaterial({ color: 0x4f6a44 }),
  rock: new THREE.MeshLambertMaterial({ color: 0x9a9a92, flatShading: true }),
  hill: new THREE.MeshLambertMaterial({ color: 0x7f9a62 }),
  grass: new THREE.MeshLambertMaterial({ color: 0x7c9b56 }),
  // ---- 农场道具 ----
  plank: new THREE.MeshLambertMaterial({ color: 0xa9834f }),
  plankDark: new THREE.MeshLambertMaterial({ color: 0x7d5c36 }),
  stone: new THREE.MeshLambertMaterial({ color: 0x8f8b80, flatShading: true }),
  soil: new THREE.MeshLambertMaterial({ color: 0x6b4a30 }),
  soilDark: new THREE.MeshLambertMaterial({ color: 0x553a24 }),
  crop: new THREE.MeshLambertMaterial({ color: 0x5fa83c, flatShading: true }),
  corn: new THREE.MeshLambertMaterial({ color: 0x86a84a, flatShading: true }),
  cloth: new THREE.MeshLambertMaterial({ color: 0xc0503f }),
  cloth2: new THREE.MeshLambertMaterial({ color: 0x4a6fa8 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.34, metalness: 0.55, envMapIntensity: 0.85 }),
  white: new THREE.MeshLambertMaterial({ color: 0xf2efe6 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2f4a5a, roughness: 0.12, metalness: 0.1, envMapIntensity: 1.0 }),
  petal: new THREE.MeshLambertMaterial({ color: 0xf2c33a }),
  blossom: new THREE.MeshLambertMaterial({ color: 0xf4a9c0 }),
  petalCore: new THREE.MeshLambertMaterial({ color: 0x5a3a1e }),
  cloud: new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8899aa, emissiveIntensity: 0.12, fog: false }),
  apple: new THREE.MeshLambertMaterial({ color: 0xc23b2e }),
  wheat: new THREE.MeshLambertMaterial({ color: 0xd9bf6a }),
  pumpkin: new THREE.MeshLambertMaterial({ color: 0xd97a2a, flatShading: true }),
  lamp: new THREE.MeshLambertMaterial({ color: 0xffd27a, emissive: 0xffb347, emissiveIntensity: 0.85 }),
  duckBrown: new THREE.MeshLambertMaterial({ color: 0x9a7a52 }),
  duckGreen: new THREE.MeshLambertMaterial({ color: 0x2f6b4a }),
  // ---- 圣诞档（冬季 · 12/1–1/6 或 ?xmas=1）----
  xmasGreen: new THREE.MeshLambertMaterial({ color: 0x2c6a3c, flatShading: true }),
  xmasGreen2: new THREE.MeshLambertMaterial({ color: 0x38804b, flatShading: true }),
  xmasRed: new THREE.MeshLambertMaterial({ color: 0xc93a2e, emissive: 0x6a120c, emissiveIntensity: 0.45 }),
  xmasGold: new THREE.MeshLambertMaterial({ color: 0xe8b53c, emissive: 0x7a5210, emissiveIntensity: 0.35 }),
  xmasBlue: new THREE.MeshLambertMaterial({ color: 0x2f6fb4, emissive: 0x123a66, emissiveIntensity: 0.3 }),
  xmasGiftR: new THREE.MeshLambertMaterial({ color: 0xc23b2e }),
  xmasGiftG: new THREE.MeshLambertMaterial({ color: 0x2f7d4f }),
  xmasGiftB: new THREE.MeshLambertMaterial({ color: 0x3a66a8 }),
  xmasRibbon: new THREE.MeshLambertMaterial({ color: 0xf2d27a, emissive: 0x5a4310, emissiveIntensity: 0.25 }),
  xmasWire: new THREE.MeshLambertMaterial({ color: 0x2b2b2b }),
  // 树顶星：unlit HDR 暖金（交给 bloom 晕开；post 关闭时 ACES 直出也还是亮金色）
  xmasStar: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.65, 0.5), toneMapped: false, side: THREE.DoubleSide }),
};

// 共用单位几何（用缩放拼尺寸，省内存也省 GC）
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 8),
  cyl10: new THREE.CylinderGeometry(1, 1, 1, 10),
  cyl12: new THREE.CylinderGeometry(1, 1, 1, 12),
  cone6: new THREE.ConeGeometry(1, 1, 6),
  cone8: new THREE.ConeGeometry(1, 1, 8),
  ico: new THREE.IcosahedronGeometry(1, 0),
  planeFlat: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};

// ---------- 几何合并 ----------
// 把同材质的静态零件合进一个 BufferGeometry：几百个小方块只占一次 draw call（手机上更稳）。
function mergeGeos(items) {
  const geos = [];
  for (const it of items) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      it.rot ? it.rot[0] : 0, it.rot ? it.rot[1] : 0, it.rot ? it.rot[2] : 0));
    m.compose(
      new THREE.Vector3(...(it.pos || [0, 0, 0])),
      q,
      new THREE.Vector3(...(it.scale || [1, 1, 1])));
    g.applyMatrix4(m);
    geos.push(g);
  }
  let count = 0;
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o3 = 0, o2 = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o3);
    nor.set(g.attributes.normal.array, o3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o2);
    o3 += n * 3; o2 += n * 2;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// 顶点色版合并：远景树要「树干棕 + 树冠绿」一次画完（一个 InstancedMesh 只能挂一个材质），
// 所以把颜色烘进顶点色，配合 MeshLambertMaterial({ vertexColors: true })。
function mergeGeosColored(items) {
  const geos = [];
  for (const it of items) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      it.rot ? it.rot[0] : 0, it.rot ? it.rot[1] : 0, it.rot ? it.rot[2] : 0));
    m.compose(
      new THREE.Vector3(...(it.pos || [0, 0, 0])),
      q,
      new THREE.Vector3(...(it.scale || [1, 1, 1])));
    g.applyMatrix4(m);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color(it.color || 0xffffff);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  }
  let count = 0;
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const col = new Float32Array(count * 3);
  let o3 = 0, o2 = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o3);
    nor.set(g.attributes.normal.array, o3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o2);
    col.set(g.attributes.color.array, o3);
    o3 += n * 3; o2 += n * 2;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// 远景树几何（归一化到「高度 1、冠幅约 0.6」）：针叶 = 树干 + 三层锥冠；阔叶 = 树干 + 三团二十面体。
// 颜色已烘进顶点色 —— 两圈树带实例化后一共 4 次 draw call，一棵树不再是一个光秃秃的锥。
function farConiferGeo() {
  return mergeGeosColored([
    { geo: G.cyl8, color: 0x6f4a2c, pos: [0, 0.17, 0], scale: [0.05, 0.34, 0.05] },
    { geo: G.cone6, color: 0x5f7f4a, pos: [0, 0.47, 0], rot: [0, 0.4, 0], scale: [0.30, 0.42, 0.30] },
    { geo: G.cone6, color: 0x6f8c56, pos: [0, 0.66, 0], rot: [0, 1.1, 0], scale: [0.24, 0.36, 0.24] },
    { geo: G.cone6, color: 0x7f9a62, pos: [0, 0.84, 0], rot: [0, 2.0, 0], scale: [0.16, 0.30, 0.16] },
  ]);
}
function farBlobGeo() {
  return mergeGeosColored([
    { geo: G.cyl8, color: 0x6f4a2c, pos: [0, 0.19, 0], scale: [0.05, 0.38, 0.05] },
    { geo: G.ico, color: 0x5f7f4a, pos: [0, 0.63, 0], rot: [0.4, 0.3, 0.2], scale: [0.30, 0.27, 0.30] },
    { geo: G.ico, color: 0x6f8c56, pos: [0.19, 0.55, 0.07], rot: [1.1, 1.7, 0.5], scale: [0.20, 0.18, 0.20] },
    { geo: G.ico, color: 0x6f8c56, pos: [-0.16, 0.58, -0.1], rot: [2.3, 3.1, 1.2], scale: [0.18, 0.16, 0.18] },
    { geo: G.ico, color: 0x7f9a62, pos: [0.02, 0.80, -0.02], rot: [3.0, 5.2, 0.9], scale: [0.15, 0.13, 0.15] },
  ]);
}

// 远景树带：两圈实例化（40~56 m 近圈 / 62~88 m 远圈），针叶 + 阔叶混种、逐实例色差；
// 替代原来「82 棵一模一样的单锥」，地平线不再像一排圣诞树三角。
function buildFarTreeRings(scene, rand, hillSurface) {
  const conifer = farConiferGeo();
  const blob = farBlobGeo();
  const place = (ring) => {
    const lists = { conifer: [], blob: [] };
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2 + rand() * ring.angJitter;
      const dist = ring.dist + rand() * ring.distVar;
      const h = ring.h + rand() * ring.hVar;
      const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
      // 近圈在真实地形/远景山丘上落地；远圈已经在 110m 地面网格之外，沿用老的「按高度压一点」摆法
      const y = ring.grounded ? Math.max(groundHeight(x, z), hillSurface(x, z)) - 0.12 : -0.08 * h - ring.sink;
      const type = rand() < ring.blobChance ? 'blob' : 'conifer';
      lists[type].push({ x, y, z, h, w: ring.width + rand() * ring.widthVar, rot: rand() * 3.14, tint: ring.tint + rand() * ring.tintVar });
    }
    for (const [type, items] of Object.entries(lists)) {
      if (!items.length) continue;
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      const mesh = new THREE.InstancedMesh(type === 'conifer' ? conifer : blob, mat, items.length);
      const dummy = new THREE.Object3D();
      const c = new THREE.Color();
      items.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rot, 0);
        dummy.scale.set(it.h * it.w, it.h, it.h * it.w);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        c.setScalar(it.tint);
        mesh.setColorAt(i, c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      scene.add(mesh);
    }
  };
  // 近圈：原来 52 棵锥树的位置，改成 72% 针叶 / 28% 阔叶
  place({ count: 52, angJitter: 0.09, dist: 40, distVar: 16, h: 3.2, hVar: 3.4, sink: 0.6, width: 0.9, widthVar: 0.30, blobChance: 0.28, tint: 0.95, tintVar: 0.12, grounded: true });
  // 远圈：原 30 棵中景树，提亮一点，和雾一起把树线推远
  place({ count: 30, angJitter: 0.2, dist: 62, distVar: 26, h: 5, hVar: 5, sink: 0.8, width: 0.95, widthVar: 0.35, blobChance: 0.4, tint: 1.14, tintVar: 0.12, grounded: false });
  return { conifer, blob };
}

// 按材质攒零件，最后一次性合并成 mesh
class Deco {
  constructor() { this.by = new Map(); }
  add(key, geo, x = 0, y = 0, z = 0, rot = null, scale = null) {
    let a = this.by.get(key);
    if (!a) { a = []; this.by.set(key, a); }
    a.push({ geo, pos: [x, y, z], rot, scale });
    return this;
  }
  build(scene, opts = {}) {
    const out = [];
    for (const [key, items] of this.by) {
      const mat = MAT[key];
      if (!mat) continue;
      const mesh = new THREE.Mesh(mergeGeos(items), mat);
      mesh.castShadow = opts.cast !== false;
      mesh.receiveShadow = opts.receive !== false;
      mesh.userData.matKey = key;          // 冬天盖雪时按材质筛（见 collectSnowMesh）
      scene.add(mesh);
      out.push(mesh);
    }
    return out;
  }
}

// ---------- 冬天的雪 ----------
// 只给「朝上的面」盖一层白：屋顶、栅栏顶、草垛、菜畦沿、树干上表面……全部三角形合并成
// 一个 mesh，冬天只多 1~2 次 draw call。GLB 精细模型由 js/models.js 在换装收尾时调 addSnowCap。
const SNOW_MAT = new THREE.MeshLambertMaterial({
  color: 0xf4f8ff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});
const SNOW_LIFT = 0.02;            // 抬一点，压住 z-fighting
let SNOW_TRIS = [];                // 待合并的三角形（世界坐标）
// 会被盖雪的自建道具材质（墙/屋顶/栅栏/木料/草垛/石头/树干/菜畦土）
const SNOW_KEYS = new Set([
  'fence', 'fenceTop', 'coopRoof', 'coopWall', 'coopTrim', 'trough', 'hay', 'hayDark',
  'trunk', 'rock', 'stone', 'plank', 'plankDark', 'soil', 'soilDark',
  'pine', 'leaf', 'leaf2',
]);

/** 从一个 mesh 的几何里挑出朝上的三角形（世界坐标），塞进待合并数组 */
function collectSnowMesh(mesh) {
  const geo = mesh.geometry;
  const pos = geo?.attributes?.position;
  if (!pos) return;
  mesh.updateMatrixWorld(true);
  const m = mesh.matrixWorld;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const idx = geo.index;
  const count = idx ? idx.count : pos.count;
  const read = (i, t) => t.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m);
  for (let i = 0; i < count; i += 3) {
    const a = idx ? idx.getX(i) : i;
    const b = idx ? idx.getX(i + 1) : i + 1;
    const c = idx ? idx.getX(i + 2) : i + 2;
    read(a, v[0]); read(b, v[1]); read(c, v[2]);
    const ux = v[1].x - v[0].x, uy = v[1].y - v[0].y, uz = v[1].z - v[0].z;
    const wx = v[2].x - v[0].x, wy = v[2].y - v[0].y, wz = v[2].z - v[0].z;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz);
    if (!len || ny / len < 0.62) continue;      // 只盖朝上的面（斜屋顶也算）
    if (len / 2 < 0.008) continue;              // 太碎的三角（草叶/稻草/木刺尖）不铺，否则会扎出一圈白刺
    SNOW_TRIS.push(
      v[0].x, v[0].y + SNOW_LIFT, v[0].z,
      v[1].x, v[1].y + SNOW_LIFT, v[1].z,
      v[2].x, v[2].y + SNOW_LIFT, v[2].z,
    );
  }
}

/** 把攒下来的三角形合并成一个雪层 mesh 塞进场景（没有就跳过） */
export function flushSnowCaps(scene) {
  if (!SNOW_TRIS.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(SNOW_TRIS, 3));
  geo.computeVertexNormals();
  SNOW_TRIS = [];
  const mesh = new THREE.Mesh(geo, SNOW_MAT);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.snowCap = 'global';
  scene.add(mesh);
  return mesh;
}

/**
 * 会随风轻摆的模型（树 / 向日葵 / 松树，见 world.registerSway 打的 userData.sways）：
 * 雪盖必须建在**模型自己的局部坐标**里、挂成它的子网格，跟着一起摆。
 * 以前（到 1.10.1）所有雪都攒进世界坐标的全局雪层：树一摇（±0.012 rad），
 * 叶子从静止的雪盖里穿进穿出，用户看到「树上的雪随摇动消失再出现、反复循环」。
 */
function addLocalSnowCap(root) {
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const tri = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    const geo = o.geometry, pos = geo && geo.attributes && geo.attributes.position;
    if (!pos) return;
    const idx = geo.index, count = idx ? idx.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
      // 先用世界坐标挑朝上的面（和全局雪层同一套阈值）
      a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
      const wx = c.x - a.x, wy = c.y - a.y, wz = c.z - a.z;
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz);
      if (!len || ny / len < 0.62) continue;
      if (len / 2 < 0.008) continue;
      // 世界坐标里抬 SNOW_LIFT，再转回 root 局部（root 的 yaw/缩放由矩阵承担）
      a.y += SNOW_LIFT; b.y += SNOW_LIFT; c.y += SNOW_LIFT;
      a.applyMatrix4(inv); b.applyMatrix4(inv); c.applyMatrix4(inv);
      tri.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  });
  if (!tri.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, SNOW_MAT);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.snowCap = 'local';
  root.add(mesh);
}

/** 给一件精细模型（GLB）盖雪：不会摆的攒进全局雪层（flushSnowCaps 合并，1 次 draw call）；
 *  会随风摆的挂成它自己的子网格（addLocalSnowCap），跟叶子刚体同步。只冬天生效。 */
export function addSnowCap(root) {
  if (SEASON !== 'winter' || !root) return;
  root.updateMatrixWorld(true);
  if (root.userData && root.userData.sways) { addLocalSnowCap(root); return; }
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) collectSnowMesh(o); });
}

// 静态障碍物（轴对齐盒子）：渲染与本地碰撞共用；⚠ 与 server/farm_server.py 的 build_obstacles() 必须逐条一致
export function buildObstacles() {
  const o = [];
  const box = (type, x, z, w, d, h) => o.push({ type, x, z, w, d, h });
  const t = 0.4;
  box('fence', 0, -WORLD_HALF, WORLD_HALF * 2 + t, t, 1.1);
  box('fence', 0, WORLD_HALF, WORLD_HALF * 2 + t, t, 1.1);
  box('fence', -WORLD_HALF, 0, t, WORLD_HALF * 2 + t, 1.1);
  box('fence', WORLD_HALF, 0, t, WORLD_HALF * 2 + t, 1.1);
  box('coop', -11, -9.65, 5.6, 5.2, 3.6);     // 鸡舍（主建筑换成 精细模型后，碰撞按模型体积收）
  box('trough', 9, 11, 2.6, 0.9, 0.55);       // 饲料槽
  box('hay', 6, -12, 1.7, 1.7, 1.5);          // 草垛
  box('hay', -15, 10, 1.7, 1.7, 1.5);
  box('hay', 13, 3, 1.7, 1.7, 1.5);
  box('hay', -17, -12.5, 1.7, 1.7, 1.5);      // 鸡舍左后的一堆
  box('hay', 10.5, 13.5, 1.7, 1.7, 1.5);      // 菜园旁
  for (const [x, z] of [[16, 15], [-18, -15], [19, -7], [-6, 17], [-19, 4]]) box('tree', x, z, 0.7, 0.7, 2.6);
  box('rock', 1, 15, 1.6, 1.4, 0.9);
  box('rock', -8, -1, 1.2, 1.1, 0.7);
  box('rock', 11, -16, 1.8, 1.5, 1.0);
  // ---- 农场道具（新增；碰撞与联机服同表）----
  box('well', -2, -18, 2.4, 2.4, 1.6);                 // 水井
  box('crate', -6.4, -6.2, 1.3, 1.2, 1.3);             // 木箱堆
  box('barrel', -5.4, -7.8, 0.9, 0.9, 0.95);           // 木桶
  for (const z of GARDEN.zs) box('garden', GARDEN.x, z, GARDEN.w, GARDEN.d, 0.32);
  box('scarecrow', 12.8, 8.2, 0.6, 0.6, 2.2);          // 稻草人
  box('barrow', 12.4, 3.3, 1.1, 0.8, 0.9);             // 手推车（挪到支线南侧，别压在路上）
  for (const [x, z] of [[-21, 12.5], [-18, 15.5], [-22, 18.5], [-24, 15.2], [-19.5, 19.5]]) box('tree', x, z, 0.7, 0.7, 2.6);  // 果园
  box('pond', 10, -21, 7.0, 7.0, 0.2);                 // 池塘
  box('woodpile', -15.8, -8.6, 1.4, 1.2, 1.0);         // 柴堆
  box('beehive', 21.2, -1.2, 2.8, 1.4, 1.0);           // 蜂箱
  box('compost', 12.4, 13.2, 2.2, 1.6, 0.7);           // 堆肥（菜园西北角，靠路但不压路）
  box('shed', -20, -6, 4.0, 3.2, 2.4);                 // 草料棚（靠左围栏，别挡住中间的追逐路线）
  box('tractor', 13.5, -6.5, 3.0, 1.8, 1.9);           // 拖拉机
  box('tower', 17.5, -20, 3.2, 3.2, 6.6);              // 瞭望塔（模型 4×4 缩到 0.8）
  box('bench', 17.3, 13.7, 1.7, 0.6, 0.9);             // 树下长椅（造型在 buildScene 里画，这里只占碰撞）
  box('picnic', 20.6, 16.4, 2.0, 1.8, 0.8);            // 野餐桌（同样只占碰撞，模型来自 精细模型）
  box('burro', 16.2, -2.6, 1.6, 1.9, 2.0);             // 驮货的驴（只占碰撞，模型来自 精细模型）
  // 果园矮篱笆：北/南两面（西侧靠主围栏，东侧敞开当入口）
  // ⚠ 东侧不要围：(-18,18) 是浏览器方向用例的"远角空位"，围上会把 W/WASD 两条断言一起弄红
  box('fenceLow', -20.75, 10.5, 8.5, 0.16, 0.6);
  box('fenceLow', -20.75, 21, 8.5, 0.16, 0.6);
  return o;
}

// 单个道具 → 零件（绝对坐标，已含地形高度）
// 这些类型的自建版可以被 精细模型 的精细模型替换（见 js/models.js 的 PLAN）
const SWAP_TYPES = new Set(['tractor', 'well', 'barrow', 'scarecrow', 'crate', 'trough',
  'hay', 'beehive', 'compost', 'bench', 'picnic', 'coop', 'shed', 'tower', 'woodpile', 'burro', 'tree']);

function buildProp(d, o) {
  const y0 = groundHeight(o.x, o.z);
  const x = o.x, z = o.z;
  switch (o.type) {
    case 'fenceLow': {
      // 矮木栅：两根横杆 + 密一点的短桩
      const horizontal = o.w > o.d;
      const len = horizontal ? o.w : o.d;
      d.add('plank', G.box, x, y0 + 0.28, z, null, horizontal ? [len, 0.09, 0.07] : [0.07, 0.09, len]);
      d.add('plank', G.box, x, y0 + 0.5, z, null, horizontal ? [len, 0.09, 0.07] : [0.07, 0.09, len]);
      const n = Math.max(2, Math.round(len / 1.3));
      for (let i = 0; i <= n; i++) {
        const t = -len / 2 + (len / n) * i;
        d.add('plankDark', G.box, horizontal ? x + t : x, y0 + 0.3, horizontal ? z : z + t,
          null, [0.11, 0.6, 0.11]);
      }
      break;
    }
    case 'fence': {
      // 立柱 + 三道横杆 + 斜撑：之前是一整块 1.1m 高的实心板墙，远看就是一道深色屏障
      const horizontal = o.w > o.d;
      const len = horizontal ? o.w : o.d;
      const n = Math.max(2, Math.round(len / 2.6));
      const bay = len / n;
      for (let i = 0; i <= n; i++) {
        const t = -len / 2 + bay * i;
        d.add('fenceTop', G.box, horizontal ? x + t : x, y0 + 0.62, horizontal ? z : z + t, null, [0.19, 1.24, 0.19]);
      }
      for (const ry of [0.32, 0.68, 1.04]) {
        d.add('fence', G.box, x, y0 + ry, z, null, horizontal ? [len, 0.13, 0.1] : [0.1, 0.13, len]);
      }
      // 每三段插一道斜撑（结构感）
      for (let i = 0; i + 1 <= n; i += 3) {
        const t = -len / 2 + bay * (i + 0.5);
        d.add('fenceTop', G.box, horizontal ? x + t : x, y0 + 0.66, horizontal ? z : z + t,
          horizontal ? [0, 0, 0.52] : [0.52, 0, 0], horizontal ? [bay * 1.16, 0.09, 0.08] : [0.08, 0.09, bay * 1.16]);
      }
      break;
    }
    case 'coop': {
      const w = o.w, dep = o.d, h = o.h;
      const halfW = w / 2, halfD = dep / 2;
      // 地面垫料（干草铺底）
      d.add('hayDark', G.box, x, y0 + 0.05, z, null, [w - 0.3, 0.1, dep - 0.3]);
      d.add('hay', G.box, x - 1.1, y0 + 0.13, z + 0.9, [0, 0.4, 0], [3.0, 0.09, 2.2]);
      d.add('hay', G.box, x + 1.7, y0 + 0.13, z - 0.5, [0, -0.5, 0], [1.8, 0.08, 1.6]);
      d.add('wheat', G.box, x - 0.4, y0 + 0.19, z - 1.2, [0, 0.9, 0], [2.6, 0.04, 1.2]);
      d.add('wheat', G.box, x + 1.2, y0 + 0.19, z + 1.6, [0, -0.2, 0], [2.2, 0.04, 1.0]);
      // 三面墙（前脸敞开，能看见里面的栖架与垫料）
      d.add('coopWall', G.box, x, y0 + h / 2, z - halfD + 0.15, null, [w, h, 0.3]);
      d.add('coopWall', G.box, x - halfW + 0.15, y0 + h / 2, z, null, [0.3, h, dep]);
      d.add('coopWall', G.box, x + halfW - 0.15, y0 + h / 2, z, null, [0.3, h, dep]);
      // 前脸：门楣 + 两根立柱
      d.add('coopWall', G.box, x, y0 + h - 0.42, z + halfD - 0.15, null, [w, 0.84, 0.3]);
      d.add('plankDark', G.box, x - halfW + 0.32, y0 + (h - 0.84) / 2, z + halfD - 0.15, null, [0.34, h - 0.84, 0.34]);
      d.add('plankDark', G.box, x + halfW - 0.32, y0 + (h - 0.84) / 2, z + halfD - 0.15, null, [0.34, h - 0.84, 0.34]);
      // 双坡屋顶 + 屋脊 + 檐口
      d.add('coopRoof', G.box, x - w * 0.24, y0 + h + 0.42, z, [0, 0, 0.5], [w * 0.62, 0.18, dep + 0.5]);
      d.add('coopRoof', G.box, x + w * 0.24, y0 + h + 0.42, z, [0, 0, -0.5], [w * 0.62, 0.18, dep + 0.5]);
      d.add('coopTrim', G.box, x, y0 + h + 0.86, z, null, [0.16, 0.1, dep + 0.6]);
      d.add('plankDark', G.box, x, y0 + h - 0.02, z + halfD + 0.04, null, [w + 0.1, 0.12, 0.1]);
      // 墙脚石基
      d.add('coopTrim', G.box, x, y0 + 0.08, z, null, [w + 0.2, 0.16, dep + 0.2]);
      // 两侧墙的木板分缝（打破整块红墙）
      for (const sx of [x - halfW - 0.01, x + halfW + 0.01]) {
        for (const yy of [0.65, 1.15, 1.65, 2.15, 2.65]) {
          d.add('plankDark', G.box, sx, y0 + yy, z, null, [0.03, 0.05, dep - 0.2]);
        }
      }
      // 右墙的小窗（白框 + 深色玻璃 + 十字棂）
      d.add('coopTrim', G.box, x + halfW + 0.02, y0 + 1.95, z - 0.4, null, [0.06, 0.95, 1.05]);
      d.add('glass', G.box, x + halfW + 0.06, y0 + 1.95, z - 0.4, null, [0.05, 0.75, 0.85]);
      d.add('coopTrim', G.box, x + halfW + 0.09, y0 + 1.95, z - 0.4, null, [0.04, 0.75, 0.06]);
      d.add('coopTrim', G.box, x + halfW + 0.09, y0 + 1.95, z - 0.4, null, [0.04, 0.06, 0.85]);
      // ---- 内部：栖架两根（横杆 + 立柱）----
      for (const [ry, rz] of [[1.1, -0.7], [1.45, -1.45]]) {
        d.add('trunk', G.cyl8, x, y0 + ry, z + rz, [0, 0, Math.PI / 2], [0.055, w - 0.9, 0.055]);
        d.add('plankDark', G.box, x - 1.9, y0 + ry / 2, z + rz, null, [0.09, ry, 0.09]);
        d.add('plankDark', G.box, x + 1.9, y0 + ry / 2, z + rz, null, [0.09, ry, 0.09]);
      }
      // ---- 内部：后墙的产蛋箱（三格）----
      d.add('plank', G.box, x + 0.3, y0 + 0.55, z - halfD + 0.85, null, [2.5, 0.7, 0.8]);
      d.add('plankDark', G.box, x + 0.3, y0 + 0.95, z - halfD + 0.85, null, [2.6, 0.08, 0.9]);
      for (let i = 0; i < 3; i++) {
        const hx = x - 0.45 + i * 0.75;
        d.add('coopDoor', G.box, hx, y0 + 0.6, z - halfD + 1.22, null, [0.4, 0.34, 0.22]);
        d.add('plankDark', G.box, hx, y0 + 0.78, z - halfD + 1.34, null, [0.46, 0.05, 0.08]);
        d.add('plankDark', G.box, hx, y0 + 0.42, z - halfD + 1.34, null, [0.46, 0.05, 0.08]);
      }
      // ---- 内部：小料槽 + 吊灯 ----
      d.add('trough', G.box, x + 1.6, y0 + 0.26, z + 1.35, null, [1.4, 0.3, 0.55]);
      d.add('water', G.box, x + 1.6, y0 + 0.28, z + 1.35, null, [1.2, 0.05, 0.35]);
      d.add('plankDark', G.box, x + 1.2, y0 + 2.28, z + 0.6, null, [0.02, 0.44, 0.02]);
      d.add('lamp', G.box, x + 1.2, y0 + 1.98, z + 0.6, null, [0.24, 0.26, 0.24]);
      // 门口坡道 + 散落稻草
      d.add('plank', G.box, x, y0 + 0.14, z + halfD + 0.95, [-0.2, 0, 0], [2.4, 0.08, 1.5]);
      const straw = [[-2.2, 0.55, 0.35], [1.9, 0.75, -0.4], [-1.4, 1.15, 1.1], [2.3, 0.5, 0.9], [-2.6, 0.95, 0.6]];
      for (const [dx, dz, rz] of straw) {
        d.add('hay', G.box, x + dx, y0 + 0.05, z + halfD + dz, [0, rz, 0.05], [0.5, 0.03, 0.06]);
      }
      // 门口外地上的蛋
      for (let i = 0; i < 4; i++) {
        d.add('white', G.ico, x + 2.0 + i * 0.4, y0 + 0.16, z + halfD + 0.7 + (i % 2) * 0.18,
          [0, i, 0], [0.1, 0.14, 0.1]);
      }
      // 门楣下挂的木牌（空白）
      d.add('plank', G.box, x, y0 + 2.15, z + halfD - 0.05, null, [1.5, 0.42, 0.06]);
      d.add('plankDark', G.box, x - 0.55, y0 + 2.45, z + halfD - 0.05, null, [0.03, 0.2, 0.03]);
      d.add('plankDark', G.box, x + 0.55, y0 + 2.45, z + halfD - 0.05, null, [0.03, 0.2, 0.03]);
      break;
    }
    case 'trough': {
      d.add('trough', G.box, x, y0 + o.h / 2, z, null, [o.w, o.h, o.d]);
      d.add('water', G.box, x, y0 + o.h, z, null, [o.w - 0.3, 0.06, o.d - 0.3]);
      d.add('plankDark', G.box, x - o.w / 2 + 0.2, y0 + 0.1, z, null, [0.16, 0.2, o.d + 0.3]);
      d.add('plankDark', G.box, x + o.w / 2 - 0.2, y0 + 0.1, z, null, [0.16, 0.2, o.d + 0.3]);
      break;
    }
    case 'hay': {
      const ry = ((o.x * 7 + o.z * 13) % 17) / 17 * 0.6 - 0.3;
      d.add('hay', G.box, x, y0 + o.h / 2, z, [0, ry, 0], [o.w, o.h, o.d]);
      // 顶面一层浅色散草：不然方盒子看着像木箱
      d.add('wheat', G.box, x, y0 + o.h + 0.02, z, [0, ry + 0.1, 0], [o.w * 0.94, 0.06, o.d * 0.94]);
      d.add('wheat', G.box, x + 0.2, y0 + o.h + 0.05, z - 0.15, [0, ry + 0.6, 0], [o.w * 0.55, 0.05, o.d * 0.3]);
      // 捆绳（横竖各一道，粗一点才看得出来）
      d.add('hayDark', G.box, x, y0 + o.h * 0.5, z, [0, ry, 0], [o.w + 0.04, 0.12, o.d + 0.04]);
      d.add('hayDark', G.box, x, y0 + o.h * 0.5, z, [0, ry, 0], [0.12, o.h + 0.04, o.d + 0.04]);
      break;
    }
    case 'tree': {
      const variant = Math.abs(Math.round(o.x * 3 + o.z * 5)) % 3;
      d.add('trunk', G.cyl8, x, y0 + o.h / 2, z, null, [0.26, o.h, 0.26]);
      if (variant === 2) {
        // 松树：两层锥体，比阔叶树高（用独立 pine 材质：冬天松针仍绿，阔叶树才转枯）
        d.add('pine', G.cone6, x, y0 + o.h + 1.0, z, [0, 0.3, 0], [1.25, 2.4, 1.25]);
        d.add('pine', G.cone6, x, y0 + o.h + 2.0, z, [0, 0.9, 0], [0.9, 1.8, 0.9]);
      } else {
        d.add('leaf', G.ico, x, y0 + o.h + 0.7, z, [0, 0.4, 0], [1.5, 1.4, 1.5]);
        d.add('leaf2', G.ico, x + 0.5, y0 + o.h + 1.4, z + 0.3, [0.3, 0, 0], [1.05, 1.0, 1.05]);
        d.add('leaf2', G.ico, x - 0.55, y0 + o.h + 1.2, z - 0.35, [0, 0.7, 0], [0.9, 0.86, 0.9]);
      }
      break;
    }
    case 'rock': {
      d.add('rock', G.ico, x, y0 + o.h / 2, z, [0, o.x * 0.3, 0], [o.w / 2, o.h / 2 * 1.1, o.d / 2]);
      break;
    }
    case 'well': {
      d.add('stone', G.cyl12, x, y0 + 0.45, z, null, [1.2, 0.9, 1.2]);
      d.add('water', G.cyl12, x, y0 + 0.93, z, null, [0.94, 0.05, 0.94]);
      // 四根柱子从地面立到屋檐（之前是从 0.9m 开始悬空的）
      // ⚠ 柱子要在井圈外面（井圈半径 1.2），否则看起来是插在水里
      for (const [dx, dz] of [[-1.35, -1.35], [1.35, -1.35], [-1.35, 1.35], [1.35, 1.35]]) {
        d.add('plankDark', G.box, x + dx, y0 + 1.1, z + dz, null, [0.14, 2.2, 0.14]);
      }
      // 人字顶：檐口在 (±1.45, 2.2)、屋脊在 (0, 3.15)，两片板按几何摆好
      d.add('coopRoof', G.box, x - 0.725, y0 + 2.675, z, [0, 0, 0.58], [1.73, 0.14, 2.95]);
      d.add('coopRoof', G.box, x + 0.725, y0 + 2.675, z, [0, 0, -0.58], [1.73, 0.14, 2.95]);
      d.add('plankDark', G.box, x, y0 + 3.17, z, null, [0.14, 0.12, 3.0]);
      d.add('plankDark', G.cyl8, x, y0 + 1.95, z, [0, 0, Math.PI / 2], [0.06, 2.9, 0.06]);
      d.add('metal', G.cyl8, x, y0 + 1.36, z, null, [0.3, 0.36, 0.3]);
      d.add('metal', G.cyl8, x, y0 + 1.55, z, null, [0.32, 0.04, 0.32]);
      d.add('plankDark', G.box, x - 0.12, y0 + 1.72, z, null, [0.05, 0.42, 0.05]);
      d.add('plankDark', G.box, x + 0.12, y0 + 1.72, z, null, [0.05, 0.42, 0.05]);
      break;
    }
    case 'crate': {
      d.add('plank', G.box, x - 0.15, y0 + 0.45, z, [0, 0.15, 0], [1.1, 0.9, 1.0]);
      d.add('plankDark', G.box, x - 0.15, y0 + 0.9, z, [0, 0.15, 0], [1.16, 0.08, 1.06]);
      d.add('plankDark', G.box, x - 0.15, y0 + 0.45, z + 0.5, [0, 0.15, 0], [1.12, 0.1, 0.06]);
      d.add('plank', G.box, x + 0.1, y0 + 1.2, z + 0.1, [0, -0.3, 0], [0.8, 0.6, 0.75]);
      break;
    }
    case 'barrel': {
      d.add('plank', G.cyl10, x, y0 + 0.45, z, null, [0.34, 0.9, 0.34]);
      d.add('metal', G.cyl10, x, y0 + 0.2, z, null, [0.36, 0.07, 0.36]);
      d.add('metal', G.cyl10, x, y0 + 0.7, z, null, [0.36, 0.07, 0.36]);
      d.add('plankDark', G.cyl10, x, y0 + 0.9, z, null, [0.3, 0.04, 0.3]);
      break;
    }
    case 'scarecrow': {
      d.add('plankDark', G.box, x, y0 + 1.1, z, null, [0.14, 2.2, 0.14]);
      d.add('plankDark', G.box, x, y0 + 1.62, z, null, [1.7, 0.1, 0.1]);
      // 衣服 + 袖子 + 补丁
      d.add('cloth', G.box, x, y0 + 1.44, z, null, [0.54, 0.64, 0.3]);
      d.add('cloth', G.box, x - 0.72, y0 + 1.6, z, [0, 0, 0.12], [0.55, 0.16, 0.18]);
      d.add('cloth', G.box, x + 0.72, y0 + 1.6, z, [0, 0, -0.12], [0.55, 0.16, 0.18]);
      d.add('cloth2', G.box, x + 0.16, y0 + 1.5, z + 0.18, null, [0.2, 0.2, 0.02]);
      // 头 + 草帽
      d.add('coopTrim', G.ico, x, y0 + 2.02, z, [0, 0.5, 0], [0.3, 0.31, 0.3]);
      d.add('hay', G.cyl12, x, y0 + 2.27, z, null, [0.56, 0.07, 0.56]);
      d.add('hay', G.cyl12, x, y0 + 2.4, z, null, [0.3, 0.26, 0.3]);
      break;
    }
    case 'pond': {
      // 泥岸 → 浅水边 → 水面（三层，边缘才有厚度感）
      d.add('soilDark', G.cyl12, x, y0 + 0.03, z, null, [o.w / 2 + 0.45, 0.06, o.d / 2 + 0.45]);
      // 浅滩 → 中层 → 深水：三圈不同色，边缘才有"水有深度"的感觉
      d.add('waterLight', G.cyl12, x, y0 + 0.05, z, null, [o.w / 2 + 0.5, 0.05, o.d / 2 + 0.5]);
      d.add('water', G.cyl12, x, y0 + 0.075, z, null, [o.w / 2 + 0.12, 0.05, o.d / 2 + 0.12]);
      d.add('waterDeep', G.cyl12, x, y0 + 0.1, z, null, [o.w / 2 - 0.85, 0.05, o.d / 2 - 0.85]);
      // 水面几道亮波纹
      for (const [dx, dz, r, w2] of [[-1.4, 0.7, 0.5, 1.1], [0.9, -1.1, -0.7, 0.9], [1.7, 1.2, 0.3, 0.8], [-0.6, -1.7, 1.1, 0.7], [0.3, 1.9, 0.15, 0.6]]) {
        d.add('waterLight', G.box, x + dx, y0 + 0.14, z + dz, [0, r, 0], [w2, 0.012, 0.08]);
      }
      // 岸边一圈石头
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.2;
        d.add('rock', G.ico, x + Math.cos(a) * (o.w / 2 + 0.28), y0 + 0.08, z + Math.sin(a) * (o.d / 2 + 0.28),
          [0, a, 0], [0.34 + (i % 3) * 0.06, 0.16, 0.28]);
      }
      // 芦苇：三根一丛、带斜度
      for (let i = 0; i < 6; i++) {
        const a = i * 1.11 + 0.3;
        const rx = x + Math.cos(a) * (o.w / 2 - 0.45), rz = z + Math.sin(a) * (o.d / 2 - 0.45);
        for (let k = 0; k < 3; k++) {
          d.add('leaf', G.cyl8, rx + (k - 1) * 0.12, y0 + 0.5 + k * 0.06, rz + (k - 1) * 0.05,
            [0, 0, (k - 1) * 0.18], [0.035, 1.0 + k * 0.12, 0.035]);
        }
      }
      // 西岸的芦苇丛（带蒲棒）
      for (let i = 0; i < 9; i++) {
        const a = 2.2 + i * 0.19;
        const rx = x + Math.cos(a) * (o.w / 2 - 0.5), rz = z + Math.sin(a) * (o.d / 2 - 0.5);
        const hh = 1.1 + (i % 3) * 0.28;
        d.add('leaf', G.cyl8, rx, y0 + hh / 2, rz, [0, 0, (i % 2 ? 0.08 : -0.08)], [0.03, hh, 0.03]);
        d.add('hayDark', G.cyl8, rx + 0.01, y0 + hh + 0.06, rz, null, [0.045, 0.18, 0.045]);
      }
      // 睡莲叶 + 两朵花（⚠ 挪到岸边：中间那片留给两只鸭子绕圈，不然鸭子会从叶子上穿过去）
      for (const [dx, dz, r] of [[-3.0, 1.9, 0.42], [1.6, -2.6, 0.36], [2.4, -2.0, 0.3], [-3.1, -0.6, 0.33]]) {
        d.add('leaf', G.cyl12, x + dx, y0 + 0.14, z + dz, null, [r, 0.02, r]);
        d.add('petal', G.ico, x + dx + 0.08, y0 + 0.2, z + dz, null, [0.07, 0.05, 0.07]);
      }
      // 取水的小木栈桥（朝场地这一侧，两根桩 + 桥面 + 栏杆）
      d.add('plankDark', G.box, x + o.w / 2 - 0.1, y0 + 0.02, z - 0.45, null, [0.14, 0.34, 0.14]);
      d.add('plankDark', G.box, x + o.w / 2 - 0.1, y0 + 0.02, z + 0.45, null, [0.14, 0.34, 0.14]);
      d.add('plank', G.box, x + o.w / 2 - 0.55, y0 + 0.2, z, null, [2.2, 0.09, 1.3]);
      d.add('plankDark', G.box, x + o.w / 2 + 0.5, y0 + 0.55, z - 0.6, null, [0.1, 0.6, 0.1]);
      d.add('plankDark', G.box, x + o.w / 2 + 0.5, y0 + 0.55, z + 0.6, null, [0.1, 0.6, 0.1]);
      d.add('plank', G.box, x + o.w / 2 + 0.5, y0 + 0.82, z, null, [0.12, 0.1, 1.4]);
      break;
    }
    case 'woodpile': {
      const logs = [[-0.46, 0.16, 0], [0.46, 0.16, 0], [0, 0.46, 0], [-0.23, 0.76, 0], [0.23, 0.76, 0]];
      for (const [dx, dy, dz] of logs) {
        d.add('trunk', G.cyl8, x + dx, y0 + dy, z + dz, [0, 0, Math.PI / 2], [0.16, 1.1, 0.16]);
      }
      d.add('hay', G.box, x, y0 + 1.0, z, null, [1.2, 0.06, 1.0]);
      break;
    }
    case 'beehive': {
      for (let i = 0; i < 3; i++) {
        const hx = x + (i - 1) * 0.95, hz = z + (i - 1) * 0.3, hy = groundHeight(hx, hz);
        // 木托架
        d.add('plankDark', G.box, hx, hy + 0.06, hz, [0, 0.3, 0], [0.92, 0.12, 0.92]);
        // 箱体（暖木色）+ 两道箍
        d.add('plank', G.box, hx, hy + 0.52, hz, [0, 0.3, 0], [0.78, 0.8, 0.78]);
        d.add('hayDark', G.box, hx, hy + 0.34, hz, [0, 0.3, 0], [0.82, 0.05, 0.82]);
        d.add('hayDark', G.box, hx, hy + 0.72, hz, [0, 0.3, 0], [0.82, 0.05, 0.82]);
        // 坡屋顶
        d.add('plankDark', G.box, hx - 0.22, hy + 1.02, hz, [0, 0.3, 0.42], [0.62, 0.08, 0.9]);
        d.add('plankDark', G.box, hx + 0.22, hy + 1.02, hz, [0, 0.3, -0.42], [0.62, 0.08, 0.9]);
        // 起落板 + 巢门
        d.add('plank', G.box, hx + 0.32, hy + 0.2, hz + 0.34, [0, 0.3, 0], [0.42, 0.06, 0.3]);
        d.add('coopDoor', G.box, hx + 0.3, hy + 0.3, hz + 0.36, [0, 0.3, 0], [0.32, 0.05, 0.03]);
      }
      break;
    }
    case 'shed': {
      const w = o.w, dep = o.d;
      // 四根柱子
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        d.add('plankDark', G.box, x + dx * (w / 2 - 0.2), y0 + 1.1, z + dz * (dep / 2 - 0.2), null, [0.16, 2.2, 0.16]);
      }
      // 后墙 + 侧墙（木板条）
      for (let i = 0; i < 5; i++) {
        d.add('plank', G.box, x - w / 2 + 0.5 + i * 0.75, y0 + 0.8, z - dep / 2 + 0.1, null, [0.7, 1.5, 0.1]);
      }
      for (let i = 0; i < 4; i++) {
        d.add('plank', G.box, x - w / 2 + 0.1, y0 + 0.8, z - dep / 2 + 0.5 + i * 0.78, null, [0.1, 1.5, 0.7]);
      }
      d.add('plankDark', G.box, x - w / 2 + 0.1, y0 + 1.56, z, null, [0.13, 0.1, dep]);
      d.add('plankDark', G.box, x, y0 + 1.56, z - dep / 2 + 0.1, null, [w, 0.1, 0.13]);
      // 单坡屋顶
      d.add('coopRoof', G.box, x, y0 + 2.35, z, [0.16, 0, 0], [w + 0.5, 0.14, dep + 0.6]);
      d.add('plankDark', G.box, x, y0 + 2.15, z + dep / 2 + 0.2, null, [w + 0.5, 0.12, 0.12]);
      // 棚里的草料
      d.add('hay', G.box, x + 0.6, y0 + 0.45, z - 0.4, [0, 0.2, 0], [1.4, 0.9, 1.2]);
      d.add('wheat', G.box, x + 0.6, y0 + 0.92, z - 0.4, [0, 0.3, 0], [1.3, 0.06, 1.1]);
      d.add('hay', G.box, x - 1.0, y0 + 0.4, z + 0.6, [0, -0.3, 0], [1.0, 0.8, 0.9]);
      break;
    }
    case 'compost': {
      d.add('soilDark', G.ico, x, y0 + 0.22, z, [0, 0.4, 0], [1.1, 0.42, 0.85]);
      d.add('leaf2', G.ico, x - 0.35, y0 + 0.4, z + 0.25, [0, 1.2, 0], [0.3, 0.1, 0.3]);
      d.add('hay', G.box, x + 0.55, y0 + 0.08, z - 0.3, [0, 0.7, 0], [0.5, 0.05, 0.1]);
      break;
    }
    case 'tower': {
      const h = 4.4, legR = 1.0;
      // 四条腿 + 石基座
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        d.add('stone', G.box, x + dx * legR, y0 + 0.16, z + dz * legR, null, [0.52, 0.32, 0.52]);
        d.add('plankDark', G.box, x + dx * legR, y0 + h / 2, z + dz * legR, [0, 0, dx * 0.03], [0.18, h, 0.18]);
      }
      // 两道交叉斜撑
      for (const yy of [1.4, 3.0]) {
        d.add('plank', G.box, x, y0 + yy, z - legR, [0, 0, 0.62], [2.6, 0.1, 0.1]);
        d.add('plank', G.box, x, y0 + yy, z + legR, [0, 0, -0.62], [2.6, 0.1, 0.1]);
        d.add('plank', G.box, x - legR, y0 + yy, z, [0.62, 0, 0], [0.1, 0.1, 2.6]);
        d.add('plank', G.box, x + legR, y0 + yy, z, [-0.62, 0, 0], [0.1, 0.1, 2.6]);
      }
      // 平台 + 水罐（木条 + 三道铁箍）+ 锥顶
      d.add('plank', G.box, x, y0 + h, z, null, [2.5, 0.14, 2.5]);
      d.add('plank', G.cyl12, x, y0 + h + 0.95, z, null, [1.25, 1.8, 1.25]);
      for (const yy of [0.35, 0.95, 1.55]) d.add('metal', G.cyl12, x, y0 + h + yy, z, null, [1.3, 0.09, 1.3]);
      d.add('coopRoof', G.cone8, x, y0 + h + 2.35, z, null, [1.45, 0.9, 1.45]);
      // 南侧爬梯
      for (const dz of [-0.22, 0.22]) d.add('plankDark', G.box, x, y0 + h / 2, z + legR + 0.3 + dz, null, [0.07, h, 0.07]);
      for (let i = 0; i < 6; i++) d.add('plankDark', G.box, x, y0 + 0.5 + i * 0.7, z + legR + 0.3, null, [0.06, 0.06, 0.5]);
      // 出水管
      d.add('metal', G.cyl8, x + 0.3, y0 + 0.62, z + 1.35, null, [0.09, 1.24, 0.09]);
      break;
    }
    case 'tractor': {
      // 轮胎：后大前小，都压在地面上（外胎 + 轮毂）
      const rearR = 0.52, frontR = 0.3;
      for (const dz of [-0.72, 0.72]) {
        d.add('coopDoor', G.cyl12, x - 0.62, y0 + rearR, z + dz, [Math.PI / 2, 0, 0], [rearR, 0.32, rearR]);
        d.add('metal', G.cyl12, x - 0.62, y0 + rearR, z + dz, [Math.PI / 2, 0, 0], [0.2, 0.34, 0.2]);
        d.add('coopDoor', G.cyl12, x + 0.95, y0 + frontR, z + dz * 0.82, [Math.PI / 2, 0, 0], [frontR, 0.22, frontR]);
        d.add('metal', G.cyl12, x + 0.95, y0 + frontR, z + dz * 0.82, [Math.PI / 2, 0, 0], [0.12, 0.24, 0.12]);
        // 后轮挡泥板
        d.add('crop', G.box, x - 0.62, y0 + rearR + 0.5, z + dz * 0.86, null, [1.0, 0.07, 0.12]);
      }
      // 车轴（把两边的轮子连起来，不然轮子像粘在车身上）
      d.add('metal', G.cyl8, x - 0.62, y0 + rearR, z, [Math.PI / 2, 0, 0], [0.07, 1.44, 0.07]);
      d.add('metal', G.cyl8, x + 0.95, y0 + frontR, z, [Math.PI / 2, 0, 0], [0.06, 1.2, 0.06]);
      // 底盘 + 引擎盖 + 格栅 + 大灯
      d.add('crop', G.box, x, y0 + 0.62, z, null, [2.2, 0.28, 0.86]);
      d.add('crop', G.box, x + 0.5, y0 + 0.98, z, null, [1.15, 0.5, 0.8]);
      d.add('coopDoor', G.box, x + 1.1, y0 + 0.95, z, null, [0.08, 0.42, 0.72]);
      d.add('lamp', G.box, x + 1.11, y0 + 1.12, z - 0.22, null, [0.06, 0.12, 0.12]);
      d.add('lamp', G.box, x + 1.11, y0 + 1.12, z + 0.22, null, [0.06, 0.12, 0.12]);
      // 驾驶室底板（座椅才不会看起来悬空）
      d.add('plankDark', G.box, x - 0.56, y0 + 0.79, z, null, [1.1, 0.07, 1.0]);
      // 驾驶室：四柱落在底盘上 + 顶棚
      for (const [dx, dz] of [[-1.02, -0.5], [-1.02, 0.5], [-0.1, -0.5], [-0.1, 0.5]]) {
        d.add('metal', G.box, x + dx, y0 + 1.12, z + dz, null, [0.06, 0.72, 0.06]);
      }
      d.add('crop', G.box, x - 0.56, y0 + 1.5, z, null, [1.12, 0.08, 1.12]);
      // 座椅 + 靠背
      d.add('coopDoor', G.box, x - 0.72, y0 + 0.8, z, null, [0.38, 0.1, 0.44]);
      d.add('coopDoor', G.box, x - 0.9, y0 + 1.0, z, null, [0.08, 0.34, 0.44]);
      // 方向盘（横圆盘）+ 转向柱
      d.add('metal', G.cyl8, x - 0.3, y0 + 1.02, z, [1.2, 0, 0], [0.04, 0.34, 0.04]);
      d.add('metal', G.cyl12, x - 0.26, y0 + 1.17, z, [1.15, 0, 0], [0.15, 0.04, 0.15]);
      // 排气管 + 后牵引钩
      d.add('metal', G.cyl8, x + 0.72, y0 + 1.34, z - 0.26, null, [0.05, 0.6, 0.05]);
      d.add('plankDark', G.box, x - 1.14, y0 + 0.5, z, null, [0.12, 0.16, 0.5]);
      break;
    }
    case 'bench': {
      // 树下长椅（自建兜底版）：座板 + 靠背 + 两条腿。
      // ⚠ 朝向必须跟 js/models.js 里那条 bench 的 yaw 一致（Math.PI*0.9），
      //   不一致的话精细模型落到同一个位置时，两块板子会错开 —— 用户截图报过"椅子模型错位"。
      const ry = Math.PI * 0.9;
      d.add('plank', G.box, x, y0 + 0.45, z, [0, ry, 0], [1.7, 0.09, 0.44]);
      d.add('plank', G.box, x - Math.sin(ry) * 0.22, y0 + 0.78, z - Math.cos(ry) * 0.22,
        [0, ry, 0.16], [1.7, 0.4, 0.07]);
      for (const t of [-0.66, 0.66]) {
        d.add('plankDark', G.box, x + Math.cos(ry) * t, y0 + 0.22, z - Math.sin(ry) * t,
          [0, ry, 0], [0.09, 0.44, 0.4]);
      }
      break;
    }
    case 'picnic': {
      // 野餐桌（自建兜底）：桌面 + 两条长凳 + 斜撑。GLB 拉不到时不能只剩一个空碰撞盒
      // —— picnic / burro 以前漏了 case，模型 404 时玩家会撞空气（2026-11-17 审查 M8）。
      d.add('plank', G.box, x, y0 + 0.74, z, null, [1.9, 0.09, 0.86]);
      for (const dz of [-0.72, 0.72]) {
        d.add('plank', G.box, x, y0 + 0.44, z + dz, null, [1.9, 0.08, 0.3]);
        for (const dx of [-0.72, 0.72]) {
          d.add('plankDark', G.box, x + dx, y0 + 0.22, z + dz, null, [0.09, 0.44, 0.09]);
        }
      }
      for (const dx of [-0.72, 0.72]) {
        d.add('plankDark', G.box, x + dx, y0 + 0.36, z, [0, 0, 0.16], [0.1, 0.74, 0.8]);
      }
      break;
    }
    case 'burro': {
      // 驮货的驴（自建兜底）：身子 + 头 + 四条腿 + 耳朵 + 尾巴 + 草袋
      d.add('plankDark', G.box, x, y0 + 0.86, z, null, [1.02, 0.48, 0.46]);
      d.add('plankDark', G.box, x + 0.62, y0 + 1.06, z, [0, 0, -0.2], [0.34, 0.32, 0.3]);        // 头
      d.add('plankDark', G.box, x + 0.8, y0 + 1.0, z, [0, 0, -0.2], [0.26, 0.2, 0.22]);          // 口鼻
      for (const dz of [-0.09, 0.09]) {
        d.add('plankDark', G.box, x + 0.7, y0 + 1.28, z + dz, [0, 0, -0.28], [0.07, 0.2, 0.06]); // 耳朵
      }
      for (const dx of [-0.38, 0.38]) for (const dz of [-0.16, 0.16]) {
        d.add('plankDark', G.box, x + dx, y0 + 0.31, z + dz, null, [0.11, 0.62, 0.11]);
      }
      d.add('plankDark', G.box, x - 0.56, y0 + 1.02, z, [0, 0, 0.3], [0.06, 0.34, 0.06]);         // 尾巴
      d.add('hay', G.box, x - 0.1, y0 + 1.22, z, null, [0.5, 0.28, 0.4]);                        // 驮的草袋
      break;
    }
    case 'barrow': {
      // 手推车：斗 + 两个把手 + 一个轮子
      d.add('metal', G.box, x, y0 + 0.5, z, [0, 0, 0.1], [0.95, 0.42, 0.62]);
      d.add('metal', G.box, x, y0 + 0.72, z, [0, 0, 0.1], [0.95, 0.06, 0.62]);
      d.add('plankDark', G.box, x - 0.78, y0 + 0.62, z - 0.18, [0, 0, 0.42], [0.85, 0.07, 0.07]);
      d.add('plankDark', G.box, x - 0.78, y0 + 0.62, z + 0.18, [0, 0, 0.42], [0.85, 0.07, 0.07]);
      d.add('metal', G.cyl12, x + 0.42, y0 + 0.3, z, [Math.PI / 2, 0, 0], [0.3, 0.12, 0.3]);
      d.add('plankDark', G.box, x + 0.42, y0 + 0.3, z, [Math.PI / 2, 0, 0], [0.05, 0.42, 0.05]);
      d.add('plankDark', G.box, x - 0.5, y0 + 0.2, z - 0.22, null, [0.07, 0.42, 0.07]);
      d.add('plankDark', G.box, x - 0.5, y0 + 0.2, z + 0.22, null, [0.07, 0.42, 0.07]);
      break;
    }
  }
}

// 菜畦：按梯田分段建（坡地上不能一整条平畦）
function buildGardenBeds(d) {
  const dep = GARDEN.d;
  for (const b of GARDEN_BEDS) {
    const w = b.x1 - b.x0;
    const h = b.top - b.bot;
    // 土体：从最低地面一直填到畦面，下坡侧自然形成挡土的立面
    d.add('soil', G.box, b.cx, b.bot + h / 2, b.z, null, [w - 0.02, h, dep - 0.02]);
    // 畦面（翻过的土）+ 两条垄沟
    d.add('soilDark', G.box, b.cx, b.top + 0.012, b.z, null, [w - 0.16, 0.024, dep - 0.16]);
    d.add('soilDark', G.box, b.cx, b.top + 0.03, b.z - 0.34, null, [w - 0.5, 0.02, 0.12]);
    d.add('soilDark', G.box, b.cx, b.top + 0.03, b.z + 0.34, null, [w - 0.5, 0.02, 0.12]);
    // 木框：顶沿压在畦面上
    const ry = b.top + 0.12;
    d.add('plank', G.box, b.cx, ry, b.z - dep / 2 - 0.04, null, [w + 0.08, 0.2, 0.1]);
    d.add('plank', G.box, b.cx, ry, b.z + dep / 2 + 0.04, null, [w + 0.08, 0.2, 0.1]);
    d.add('plank', G.box, b.x0 - 0.04, ry, b.z, null, [0.1, 0.2, dep]);
    d.add('plank', G.box, b.x1 + 0.04, ry, b.z, null, [0.1, 0.2, dep]);
    // 四角立柱：从地面撑到木框顶，坡上才不会看着像一块悬空的蛋糕
    for (const [px, pz] of [[b.x0 - 0.04, b.z - dep / 2 - 0.04], [b.x1 + 0.04, b.z - dep / 2 - 0.04],
      [b.x0 - 0.04, b.z + dep / 2 + 0.04], [b.x1 + 0.04, b.z + dep / 2 + 0.04]]) {
      const gy = Math.min(groundHeight(px, pz), b.bot + 0.02);
      d.add('plankDark', G.box, px, (gy + ry) / 2, pz, null, [0.1, ry - gy + 0.16, 0.1]);
    }
  }
}

// 冬天专属装饰：菜畦盖雪、菜园边草垛、雪人、散落雪堆（只影响观感，不参与碰撞）
// lite 档不加载 DECOR（含精细雪人模型），所以这里保留一个自建雪人当省流量档的替补。
function buildWinterExtra(d, rand, lite = false) {
  // 菜畦盖一层雪（畦面 + 木框顶沿都压白）
  for (const b of GARDEN_BEDS) {
    const w = b.x1 - b.x0;
    d.add('white', G.box, b.cx, b.top + 0.075, b.z, null, [w - 0.1, 0.09, GARDEN.d - 0.1]);
  }
  // 菜园边的干草垛（冬天草料堆起来）
  for (const [hx, hz] of [[20.6, 13.2], [22.0, 14.4]]) {
    const hy = groundHeight(hx, hz);
    d.add('hay', G.cyl12, hx, hy + 0.3, hz, [0, hx, 0], [0.6, 0.6, 0.6]);
    d.add('hayDark', G.cyl12, hx, hy + 0.62, hz, [0, hx, 0], [0.5, 0.18, 0.5]);
  }
  // 雪人：三个雪球 + 胡萝卜鼻子 + 两根树枝手臂 + 煤球眼睛（常规档由 models.js 的精细雪人 GLB 负责）
  if (lite) {
    const sx = 4.2, sz = 8.6, sy = groundHeight(sx, sz);
    d.add('white', G.ico, sx, sy + 0.44, sz, [0, 0.4, 0], [0.44, 0.44, 0.44]);
    d.add('white', G.ico, sx, sy + 1.02, sz, [0, 1.1, 0], [0.32, 0.32, 0.32]);
    d.add('white', G.ico, sx, sy + 1.42, sz, [0, 2, 0], [0.23, 0.23, 0.23]);
    d.add('pumpkin', G.cone6, sx + 0.22, sy + 1.42, sz, [0, 0, -Math.PI / 2], [0.05, 0.18, 0.05]);
    d.add('coopDoor', G.box, sx - 0.08, sy + 1.5, sz + 0.2, null, [0.05, 0.05, 0.04]);
    d.add('coopDoor', G.box, sx + 0.08, sy + 1.5, sz + 0.2, null, [0.05, 0.05, 0.04]);
    d.add('plankDark', G.cyl8, sx - 0.46, sy + 1.2, sz, [0, 0, 0.95], [0.022, 0.52, 0.022]);
    d.add('plankDark', G.cyl8, sx + 0.46, sy + 1.2, sz, [0, 0, -0.95], [0.022, 0.52, 0.022]);
  }
  // 散落的雪堆（避开土路与场院）
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2, r = 6 + rand() * 17;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    if (distToPath(px, pz) < 2.9 || inYard(px, pz)) continue;
    const py = groundHeight(px, pz), s = 0.35 + rand() * 0.55;
    d.add('white', G.ico, px, py + s * 0.2, pz, [0, rand() * 3, 0], [s, s * 0.34, s * 0.82]);
  }
}

// ---------- 圣诞版冬季 ----------
// 冬季 + 圣诞档期（12/1–1/6 访客本地日期，或后台固定「开」，或网址 ?xmas=1）时多出来的纯程序化装饰：
//   · 圣诞树（主路右侧雪地 (2.5,-5.5)）：雪边五层锥、树顶星 + 光晕、彩球、螺旋灯串、树下礼物盒
//   · 主路三根灯柱之间的两串彩灯（挂线 + 垂下的灯泡）
// 全部并入 Deco 的合并网格 / 一个顶点色灯泡网格（新增 5~8 次 draw call，不下载任何新资产、不动模型尺寸）；
// 灯泡颜色在 update 里逐颗轻闪（calm 时静止；lite 档灯数减半、不建地面暖光池）。
const XMAS_TREE = { x: -5.5, z: -11.5 };
// 线性 HDR 基准色（白天）/ 黄昏按 lampGlow 再放大（见 update 里的 boost）；别调太白，ACES 会把高值洗成粉白
const XMAS_BULB_COLORS = [
  [1.35, 0.2, 0.12],   // 红
  [1.5, 1.0, 0.22],    // 金
  [0.25, 1.3, 0.34],   // 绿
  [0.22, 0.56, 1.5],   // 蓝
];
const XMAS_BULB_TINT = XMAS_BULB_COLORS.map(([r, g, b]) => new THREE.Color(r, g, b));
/** 正八边形的径向轮廓：半径 r 的八棱锥在角度 a 处的表面半径（G.cone8 的平面对准 22.5°+k·45°）。 */
function octR(r, a) {
  const seg = Math.PI / 4;
  const m = ((a % seg) + seg) % seg - seg / 2;
  return r * 0.9238795325 / Math.cos(m);
}

function buildXmas(scene, deco, lampHeads, lampFx, { lite = false } = {}) {
  const tx = XMAS_TREE.x, tz = XMAS_TREE.z, gy = groundHeight(tx, tz);
  const TS = 1.12;            // 整树缩放：默认镜头在 15~20 m 外看，×1.12 才不显得小
  // —— 圣诞树 ——
  // 树根一圈低雪堆（压住树脚 / 礼物盒底；草与花在这里被 buildGrassAndFlowers 的 avoid 清掉）
  deco.add('white', G.cone8, tx, gy + 0.05 * TS, tz, [0, 0.12, 0], [1.62 * TS, 0.3 * TS, 1.62 * TS]);
  deco.add('trunk', G.cyl8, tx, gy + 0.38 * TS, tz, null, [0.18 * TS, 0.76 * TS, 0.18 * TS]);
  const tiers = [
    [1.05, 1.16, 1.04, 'xmasGreen'],
    [0.87, 1.06, 1.62, 'xmasGreen2'],
    [0.69, 0.98, 2.17, 'xmasGreen'],
    [0.5, 0.88, 2.68, 'xmasGreen2'],
    [0.32, 0.78, 3.13, 'xmasGreen'],
  ].map(([r, h, y, mat]) => [r * TS, h * TS, y * TS, mat]);
  for (let i = 0; i < tiers.length; i++) {
    const [r, h, y, mat] = tiers[i];
    const ry = i * 0.42;
    deco.add(mat, G.cone8, tx, gy + y, tz, [0, ry, 0], [r, h, r]);
    // 积雪的枝梢：同朝向、比锥底大一圈的矮白锥 —— 露出底部一截雪裙（不是细白线）
    deco.add('white', G.cone8, tx, gy + y - h / 2 + h * 0.25, tz, [0, ry, 0], [r * 1.16, h * 0.5, r * 1.16]);
  }
  const xmasTop = gy + 3.52 * TS;
  // 彩球：按层挂在锥面外侧（贴住八棱面，不悬空）
  const baubleKeys = ['xmasRed', 'xmasGold', 'xmasBlue'];
  for (let i = 0; i < tiers.length; i++) {
    const [r, h, y] = tiers[i];
    const ry = i * 0.42;
    const n = i < 3 ? 3 : 2;
    for (let j = 0; j < n; j++) {
      const a = i * 1.7 + j * (Math.PI * 2 / n) + 0.5;
      const dy = -h * 0.26 + j * 0.07;
      const rr = octR(r * (0.5 - dy / h), a - ry) * 0.98 + 0.012 * TS;
      const bs = 0.08 * TS;
      deco.add(baubleKeys[(i + j) % 3], G.ico, tx + Math.cos(a) * rr, gy + y + dy, tz + Math.sin(a) * rr,
        [0, a, 0], [bs, bs, bs]);
    }
  }
  // 树顶星（五角星挤出 + 光晕 Sprite）：星的下缘内凹点正好压在树尖上
  {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 ? 0.135 : 0.32;
      const px = Math.cos(a) * rr, py = -Math.sin(a) * rr;
      if (i) sh.lineTo(px, py); else sh.moveTo(px, py);
    }
    const starGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false });
    starGeo.translate(0, 0, -0.035);
    const star = new THREE.Mesh(starGeo, MAT.xmasStar);
    star.position.set(tx, xmasTop + 0.152 * TS, tz);
    star.scale.setScalar(TS);
    star.rotation.y = 0.12;      // 默认镜头从东南看过来：星面大致朝着镜头
    star.castShadow = false;
    scene.add(star);
    const glowMat = new THREE.SpriteMaterial({
      map: radialTexture('rgba(255,238,170,1)', 'rgba(255,170,60,0)'),
      color: 0xffd98a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      opacity: 0.42, fog: false, toneMapped: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.copy(star.position);
    glow.scale.set(1.55 * TS, 1.55 * TS, 1);
    glow.renderOrder = 4;
    scene.add(glow);
    lampFx.xmasStarGlowMat = glowMat;
    lampFx.xmasStar = star;
  }
  // —— 礼物盒（树下 + 树前）——
  const gifts = [
    [0.92, 0.62, 0.46, 0.4, 'xmasGiftR', 0.4],
    [-0.55, 0.86, 0.52, 0.34, 'xmasGiftG', -0.3],
    [0.3, 1.12, 0.34, 0.46, 'xmasGiftB', 0.8],
    [-1.02, 0.25, 0.4, 0.3, 'xmasGiftR', 0.15],
    [0.05, -0.85, 0.44, 0.32, 'xmasGiftG', -0.5],
    [1.25, 0.05, 0.3, 0.26, 'xmasGiftB', 0.9],
  ];
  for (const [gx, gz, gw, gh, mat, rot] of gifts) {
    const ggx = tx + gx * TS, ggz = tz + gz * TS, ggy = groundHeight(ggx, ggz);
    const w = gw * TS, h = gh * TS;
    deco.add(mat, G.box, ggx, ggy + h / 2 + 0.02, ggz, [0, rot, 0], [w, h, w]);
    deco.add('xmasRibbon', G.box, ggx, ggy + h / 2 + 0.02, ggz, [0, rot, 0], [0.085 * TS, h + 0.025, w + 0.025]);
    deco.add('xmasRibbon', G.box, ggx, ggy + h / 2 + 0.02, ggz, [0, rot, 0], [w + 0.025, h + 0.025, 0.085 * TS]);
  }
  // —— 灯泡（顶点色网格：树身螺旋灯串 + 灯柱彩灯串）——
  const bulbItems = [];        // { geo, pos, scale, color, ci, ph, sp }
  const pushBulb = (x, y, z, ci, s = 0.05) => {
    const i = bulbItems.length;
    bulbItems.push({
      geo: G.ico, pos: [x, y, z], scale: [s, s, s], color: XMAS_BULB_TINT[ci],
      ci, ph: (i * 2.399) % 6.283, sp: 1.55 + (i % 5) * 0.27,
    });
  };
  // 树身螺旋：贴着各层枝梢绕 2.35 圈（lite 档减半）。按该高度最外层的八棱锥算表面半径
  // （octR）：灯泡中心压在面上偏外 1cm，不会悬在锥面外一圈
  const treeSurfAt = (yy, a) => {
    let best = null;
    for (let i = 0; i < tiers.length; i++) {
      const [r, h, y] = tiers[i];
      const dy = yy - y;
      if (Math.abs(dy) <= h / 2) {
        const rad = r * (0.5 - dy / h);
        if (!best || rad > best.rad) best = { rad, ry: i * 0.42 };
      }
    }
    return best ? octR(best.rad, a - best.ry) * 0.99 + 0.012 * TS : 0;
  };
  const spiralN = lite ? 26 : 48;
  for (let i = 0; i < spiralN; i++) {
    const t = i / (spiralN - 1);
    const yy = TS * (0.86 + t * 2.46);
    const a = t * Math.PI * 4.7 + 0.4;
    const rr = treeSurfAt(yy, a);
    pushBulb(tx + Math.cos(a) * rr, gy + yy, tz + Math.sin(a) * rr, [0, 1, 2, 3, 1, 0, 2, 3][i % 8], 0.052 * TS);
  }
  // 主路三根灯柱之间的两串彩灯（A-B、B-C）：挂线 + 垂下的灯泡
  if (lampHeads && lampHeads.length >= 3) {
    const wireItems = [];
    for (const [ia, ib] of [[0, 1], [1, 2]]) {
      const a = lampHeads[ia], b = lampHeads[ib];
      const p0 = new THREE.Vector3(a[0], a[1] + 0.17, a[2]);
      const p1 = new THREE.Vector3(b[0], b[1] + 0.17, b[2]);
      const len = p0.distanceTo(p1);
      const sag = 0.26 + len * 0.036;
      const ctrl = p0.clone().add(p1).multiplyScalar(0.5);
      ctrl.y -= sag * 2;
      const curve = new THREE.QuadraticBezierCurve3(p0, ctrl, p1);
      const tube = new THREE.TubeGeometry(curve, 26, 0.02, 4, false);
      wireItems.push({ geo: tube, pos: [0, 0, 0], rot: null, scale: null });
      const nb = Math.max(3, Math.round(len / 0.46));
      for (let k = 1; k <= nb; k++) {
        const t = k / (nb + 1);
        const p = curve.getPoint(t);
        pushBulb(p.x, p.y - 0.07, p.z, [0, 1, 2, 3][k % 4], 0.062);
      }
    }
    if (wireItems.length) {
      const wire = new THREE.Mesh(mergeGeos(wireItems), MAT.xmasWire);
      wire.castShadow = false;
      wire.receiveShadow = false;
      scene.add(wire);
      for (const it of wireItems) it.geo.dispose();
    }
  }
  // 灯泡网格（unlit 顶点色 + 线性 HDR 颜色，bloom 会晕开）
  let bulbs = null;
  if (bulbItems.length) {
    const geo = mergeGeosColored(bulbItems);
    const col = geo.attributes.color;
    col.setUsage(THREE.DynamicDrawUsage);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    // 每颗灯泡的顶点区间（ico 非索引 60 顶点）：逐颗闪时只改 color 属性里的这一段
    const ranges = [];
    let start = 0;
    for (const it of bulbItems) {
      const n = it.geo.index ? it.geo.index.count : it.geo.attributes.position.count;
      ranges.push({ start, n, ci: it.ci, ph: it.ph, sp: it.sp });
      start += n;
    }
    bulbs = { geo, arr: col.array, ranges, count: bulbItems.length };
  }
  // 树下的暖光池（additive 贴片，黄昏由 applyLight 淡入；lite 档不建，省一次半透明大面）
  if (!lite) {
    const poolMat = new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(255,214,150,1)', 'rgba(255,150,70,0)'),
      color: 0xffc17a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      opacity: 0, fog: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), poolMat);
    pool.position.set(tx, gy + 0.06, tz);
    pool.renderOrder = 4;
    scene.add(pool);
    lampFx.xmasPoolMat = poolMat;
  }
  return { bulbs, t: 0 };
}

// 地面土路：沿折线的条带网格，逐点贴合高度场
function ribbon(pts, half, yOff = 0.035) {
  const P = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    const prev = pts[i - 1] || pts[i];
    const next = pts[i + 1] || pts[i];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    P.push({ x, z, nx: -dz, nz: dx, v: acc });
    if (i < pts.length - 1) acc += Math.hypot(pts[i + 1][0] - x, pts[i + 1][1] - z);
  }
  const pos = [], uv = [], idx = [];
  for (const p of P) {
    const y = groundHeight(p.x, p.z) + yOff;
    pos.push(p.x + p.nx * half, y, p.z + p.nz * half);
    pos.push(p.x - p.nx * half, y, p.z - p.nz * half);
    uv.push(0, p.v / 4.2, 1, p.v / 4.2);
  }
  for (let i = 0; i < P.length - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, dd = a + 3;
    idx.push(a, c, b, b, c, dd);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 季节的判定在 js/season.js（优先级：网址 ?season= > 后台设置 > 按访客本地月份自动）。
// 这里只留「每个季节长什么样」的调色板。
const SEASON_PALETTE = {
  spring: { crop: 0x84bd64, corn: 0xa3c47e, grass: [0x9cc472, 0x94b968, 0xa8ce84, 0x8cb161] },
  summer: { crop: 0x6c9f58, corn: 0x8ca268, grass: [0x668f4d, 0x729a56, 0x7ea262, 0x5c8446] },
  autumn: { crop: 0x93a862, corn: 0xc4a660, grass: [0x829456, 0x8c9a60, 0x768a52, 0x95a068] },
  winter: { crop: 0x8aa07a, corn: 0xa89a6a, grass: [0xc9bfa0, 0xb9ad8a, 0xd6cbb0, 0xa89c7c] },
};
let SEASON = 'summer';

// 光照预设：白天 / 黄昏。切换时同时改太阳、半球光、雾、天穹渐变、地面染色、太阳光晕与云的染色。
// 黄昏太阳挪到默认镜头前方偏左（西北向）低空：日落可见、逆光长影 + 暖冷对比，比从背后打平光有气氛。
const LIGHT = {
  day: {
    top: 0x3f86c8, mid: 0x8dbddb, bot: 0xf1e5ce, fog: 0xe6e4d6,
    sun: 0xfff0d6, sunI: 2.35, sunPos: [26, 12, 12],
    hemiSky: 0xcbe4ff, hemiGround: 0x7a8e52, hemiI: 0.46,
    fill: 0xa8c8ff, fillI: 0.34, fillPos: [-18, 14, -16],
    ground: 0xffffff, shadowInt: 0.72,
    glow: 0xfff2cc, glowSize: 55, glowOpacity: 0.55,
    lampI: 0.8, lampGlow: 0,
    cloud: 0xffffff,
  },
  dusk: {
    top: 0x27375f, mid: 0xb26a76, bot: 0xffc98f, fog: 0xe2b399,
    sun: 0xffa55e, sunI: 2.05, sunPos: [-30, 7, -26],
    hemiSky: 0xffc6a4, hemiGround: 0x62524a, hemiI: 0.56,
    fill: 0x8fa3d4, fillI: 0.26, fillPos: [24, 12, 18],
    ground: 0xf0dfcc, shadowInt: 0.8,
    glow: 0xff9b4f, glowSize: 105, glowOpacity: 0.9,
    lampI: 2.4, lampGlow: 0.86,
    cloud: 0xffc8a4,
  },
};

// 白天再叠一层"季节色调"：同一个 day 预设，四季的氛围靠太阳/半球光/雾/天空/光晕的色温区分。
// 黄昏也有自己的季节色调（见下面的 SEASON_DUSK_TINT）：冬天黄昏要冷粉紫，不是暖橙秋暮。
const SEASON_TINT = {
  spring: {
    sky: [0x3f8acb, 0x8fc1df, 0xf0ead8], fog: 0xe2ebe6,
    sun: 0xfff2d6, sunI: 2.25, hemiSky: 0xd6ebff, hemiGround: 0x8ea65e, glow: 0xfff4d8,
  },
  summer: {
    sky: [0x327fd0, 0x7fb8df, 0xeee7d2], fog: 0xdceaf2,
    sun: 0xfff7dc, sunI: 2.35, hemiSky: 0xd8efff, hemiGround: 0x7c9a52, glow: 0xfff7e0,
  },
  autumn: {
    sky: [0x3d82c4, 0x90b9d1, 0xf2e0c2], fog: 0xe5e4d8,
    sun: 0xffd79a, sunI: 2.25, hemiSky: 0xf4ecd4, hemiGround: 0x91874f, glow: 0xffdf9f,
  },
  winter: {
    sky: [0x4a8cc8, 0x96bcd8, 0xecf0f2], fog: 0xdfe8ee,
    sun: 0xeef4ff, sunI: 2.2, hemiSky: 0xdfeeff, hemiGround: 0x9fabb8, glow: 0xf0f6ff,
  },
};

// 黄昏的季节变体：只在有值时覆盖 LIGHT.dusk；秋天保留原来的琥珀黄昏（不列）。
const SEASON_DUSK_TINT = {
  spring: {
    sky: [0x38467a, 0x9e779f, 0xf5c2b0], fog: 0xe0c0b9,
    sun: 0xffb98c, sunI: 2.1, hemiSky: 0xf0cfd0, hemiGround: 0x654f50, glow: 0xffa773,
  },
  summer: {
    sky: [0x263a72, 0x8e4f7b, 0xffb37a], fog: 0xddb09a,
    sun: 0xffa268, sunI: 2.15, hemiSky: 0xefb9a5, hemiGround: 0x624a44, glow: 0xff9552,
  },
  winter: {
    sky: [0x2c4070, 0x93808f, 0xedbab0], fog: 0xd5b9ba,
    sun: 0xffc79c, sunI: 1.95, hemiSky: 0xd0c9dc, hemiGround: 0x5e5a68, glow: 0xffb07a,
    ground: 0xf0eaee,
  },
};

// 柔光贴图：中心亮、边缘透明的径向渐变（太阳光晕用）
function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 天空穹顶：三段式渐变（地平线 → 中间色 → 天顶），颜色可重刷供光照预设切换。
// 另外挂一块太阳光晕贴片：有方向的光源才像"天上有太阳"，而不是整个场景被均匀照亮。
function buildSky(scene) {
  const R = 170;
  const geo = new THREE.SphereGeometry(R, 32, 20);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  sky.userData.paint = (topHex, botHex, midHex, sunDir) => {
    const top = new THREE.Color(topHex), bot = new THREE.Color(botHex);
    const mid = midHex ? new THREE.Color(midHex) : null;
    const c = new THREE.Color();
    const d3 = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // 地平线附近留出更干净的一段 bot→mid 过渡，中间色不要过早混进来（否则整片天发灰发平）
      const t = Math.max(0, Math.min(1, (y / R + 0.02) / 0.92));
      if (mid && t < 0.2) c.copy(bot).lerp(mid, t / 0.2);
      else if (mid) c.copy(mid).lerp(top, Math.pow((t - 0.2) / 0.8, 0.85));
      else c.copy(bot).lerp(top, t);
      // 有太阳方向时给天穹加一点方向性色偏：朝阳侧地平线暖、背面冷（太阳在哪读得出来）
      if (sunDir) {
        d3.set(x, y, z).normalize();
        const d = d3.dot(sunDir);
        if (d > 0) {
          const k = Math.pow(d, 3) * 0.16;
          c.r = Math.min(1, c.r + k);
          c.g = Math.min(1, c.g + k * 0.55);
          c.b = Math.min(1, c.b + k * 0.2);
        } else {
          const k = Math.min(1, d * d) * 0.04;
          c.r = Math.min(1, c.r + k * 0.3);
          c.g = Math.min(1, c.g + k * 0.55);
          c.b = Math.min(1, c.b + k);
        }
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.attributes.color.needsUpdate = true;
  };
  scene.add(sky);

  // 太阳光晕：永远面向相机的柔光贴片（不参与雾与深度测试，画在天空之后、场景之前）
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture(), transparent: true, depthWrite: false, depthTest: false,
    toneMapped: false, fog: false, opacity: 0.5,
  }));
  glow.renderOrder = -1;
  glow.scale.set(55, 55, 1);
  scene.add(glow);
  sky.userData.glow = glow;
  return sky;
}

// 云：低模二十面体簇（用户明确要求保留这一版 —— 比 billboard 贴片更有"低模农场"的味道）。
// v1.4.4：底部加大压扁的底团、顶部补小团，轮廓松散一点，不再是一排等大的球。
function buildClouds(scene, rand) {
  const clouds = [];
  const puff = (d, x, y, z, r, flat) => d.add('cloud', G.ico, x, y, z,
    [rand() * 3, rand() * 3, rand() * 3], [r, r * flat, r]);
  for (let i = 0; i < 7; i++) {
    const d = new Deco();
    const n = 3 + Math.floor(rand() * 3);
    puff(d, (rand() - 0.5) * 2.2, -0.6, (rand() - 0.5) * 1.6, 4.2 + rand() * 2.4, 0.42);   // 云底
    for (let j = 0; j < n; j++) {
      const r = 2.2 + rand() * 3.0;
      puff(d, (j - (n - 1) / 2) * r * 0.78 + (rand() - 0.5) * 1.5,
        (rand() - 0.2) * 1.3, (rand() - 0.5) * 2.2, r, 0.5 + rand() * 0.25);
    }
    puff(d, (rand() - 0.5) * 1.8, 1.3 + rand() * 0.8, (rand() - 0.5) * 1.2, 1.5 + rand() * 1.3, 0.55);
    const [mesh] = d.build(scene, { cast: false, receive: false });
    mesh.scale.setScalar(1.5);
    const ang = rand() * Math.PI * 2, dist = 62 + rand() * 34;
    mesh.position.set(Math.cos(ang) * dist, 13 + rand() * 9, Math.sin(ang) * dist);
    clouds.push(mesh);
  }
  // 默认视角（朝 -z）前方补两朵：随机环上不一定有云落进初始视野，一抬头就能看到才像"天上有云"
  for (const [ang, dist, y, sc] of [[3.62, 74, 16, 1.35], [4.35, 88, 19, 1.15]]) {
    const d = new Deco();
    puff(d, (rand() - 0.5) * 2.0, -0.5, (rand() - 0.5) * 1.4, 4.0 + rand() * 2.2, 0.44);
    for (let j = 0; j < 4; j++) {
      const r = 2.4 + rand() * 2.8;
      puff(d, (j - 1.5) * r * 0.78, (rand() - 0.25) * 1.2, (rand() - 0.5) * 2.0, r, 0.52 + rand() * 0.2);
    }
    puff(d, (rand() - 0.5) * 1.6, 1.2, 0, 1.5 + rand() * 1.2, 0.5);
    const [mesh] = d.build(scene, { cast: false, receive: false });
    mesh.scale.setScalar(1.5 * sc);
    mesh.position.set(Math.cos(ang) * dist, y, Math.sin(ang) * dist);
    clouds.push(mesh);
  }
  return clouds;
}


// 更远的一道山脊：给地平线做层次（低矮、偏冷色，交给雾去融进天空，不参与碰撞/阴影）。
// v1.4.4：双层 + 每层多簇（2~3 个错落锥体），不再是 7 个等距单锥；
// 高度仍压得很低 —— 上一版做高过，雾漏出来像一整座白色冰山（用户报过）。
function buildFarRidge(scene, rand) {
  const layer = (distBase, distVar, hBase, hVar, color) => {
    const items = [];
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + rand() * 0.5;
      const dist = distBase + rand() * distVar;
      const h = hBase + rand() * hVar;
      const n = 2 + (rand() < 0.5 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const hh = h * (k === 0 ? 1 : 0.5 + rand() * 0.3);
        const rr = 7 + rand() * 6;
        items.push({
          geo: new THREE.ConeGeometry(rr, hh, 7),
          pos: [Math.cos(ang) * dist + (rand() - 0.5) * 16, hh * 0.42 - 5, Math.sin(ang) * dist + (rand() - 0.5) * 16],
          rot: [0, rand() * 3.14, 0],
        });
      }
    }
    const mesh = new THREE.Mesh(mergeGeos(items), new THREE.MeshLambertMaterial({ color }));
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    scene.add(mesh);
  };
  layer(112, 14, 6.5, 6, 0x8fa8b8);      // 近层
  layer(128, 24, 5.5, 5, 0x9db2c0);      // 远层（更淡，雾里只留一点剪影）
}

// 远景：树线 + 风车（都在围栏外，不参与碰撞）；左后方原来的自建农舍/筒仓已移除
function buildFar(scene, rand, hillSurface) {
  // 树线：两圈实例化的远景树（针叶/阔叶混种，见 buildFarTreeRings）——不再是一排单锥
  buildFarTreeRings(scene, rand, hillSurface);

  const far = new Deco();
  // 围栏外的一圈树：把栅栏和远山之间的空带填上（不参与碰撞）
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rand() * 0.4;
    const d2 = 30 + rand() * 8;
    const tx = Math.cos(a) * d2, tz = Math.sin(a) * d2;
    const h = 2.4 + rand() * 1.4;
    far.add('trunk', G.cyl8, tx, h / 2, tz, null, [0.26, h, 0.26]);
    far.add('leaf', G.ico, tx, h + 0.6, tz, [0, rand() * 3, 0], [1.45, 1.35, 1.45]);
    far.add('leaf2', G.ico, tx + 0.45, h + 1.25, tz + 0.25, [0.2, 0, 0], [0.95, 0.9, 0.95]);
  }
  // 农舍 / 筒仓已移除：远景左后方的围栏外只留树线与山丘，不再放这组与场景不搭的建筑。
  // 原来位置补一小簇树 + 两块石头，避免大片雪坡空得突兀（不调用 rand，保持其余远景布局不变）。
  for (const [tx, tz, th, tl] of [[-40.5, -28.5, 2.6, 1.35], [-34.2, -25.2, 2.2, 1.15],
    [-39.2, -23.4, 2.9, 1.45], [-35.6, -30.6, 2.4, 1.25]]) {
    const gy = groundHeight(tx, tz);
    far.add('trunk', G.cyl8, tx, gy + th / 2, tz, null, [0.26, th, 0.26]);
    far.add('leaf', G.ico, tx, gy + th + 0.55, tz, [0, tx, 0], [tl, tl * 0.95, tl]);
    far.add('leaf2', G.ico, tx + 0.4, gy + th + 1.1, tz + 0.25, [0.2, 0, 0], [tl * 0.62, tl * 0.58, tl * 0.62]);
  }
  for (const [rx, rz, rs] of [[-41.2, -25.2, 0.8], [-33.4, -28.8, 0.65]]) {
    const gy = groundHeight(rx, rz);
    far.add('stone', G.ico, rx, gy + rs * 0.45, rz, [0, rx, 0.2], [rs, rs * 0.7, rs * 0.85]);
  }

  // 围栏外的草堆（视觉上把"农场"延伸到栅栏外）：v1.4.4 加草帽檐、捆绳与压杆，并按地形贴地
  for (const [hx, hz, hs] of [[-30, 9, 1.0], [27.5, 13, 0.85], [-9, 32, 1.1], [33, -6, 0.9], [-34.5, -22.5, 0.85]]) {
    const hy = groundHeight(hx, hz);
    const bodyH = 1.7 * hs;
    far.add('hay', G.cyl10, hx, hy + bodyH / 2, hz, null, [hs * 1.12, bodyH, hs * 1.12]);
    far.add('hay', G.cyl10, hx, hy + bodyH + 0.06 * hs, hz, null, [hs * 1.34, 0.14 * hs, hs * 1.34]);
    far.add('hay', G.cone8, hx, hy + bodyH + hs * 0.52, hz, null, [hs * 1.2, hs * 1.0, hs * 1.2]);
    for (const t of [0.34, 0.70]) {
      far.add('trunk', G.cyl10, hx, hy + bodyH * t, hz, null, [hs * 1.15, 0.055 * hs, hs * 1.15]);
    }
    far.add('plankDark', G.cyl8, hx, hy + bodyH + hs * 1.06, hz, null, [0.05, hs * 0.55, 0.05]);
  }

  far.build(scene, { cast: false, receive: false });
  // 风车（右后方，叶片单独转）：v1.4.4 重做 —— 石基座 + 八角收分塔身 + 铁箍 + 转角立柱 +
  // 平台栏杆 + 格栅帆叶 + 尾杆尾轮，替代原来的「一根圆柱 + 四片平板木条」。
  const mill = new THREE.Group();
  const hub = new THREE.Group();
  {
    const TOWER_Y0 = 0.64, TOWER_H = 7.6, R_BOT = 1.95, R_TOP = 1.15;
    const rAt = (y) => R_BOT + (R_TOP - R_BOT) * ((y - TOWER_Y0) / TOWER_H);
    const d = new Deco();
    // 风车站在围栏外那座远景山丘（圆心 34.7,-22）顶上：先铺一圈石台基把球顶压平，
    // 再从台基上立柱身 —— 否则风车会像从山坡里长出来（这是老版本的遗留问题）。
    d.add('stone', new THREE.CylinderGeometry(3.7, 4.0, 1.05, 8), 0, -0.30, 0);
    d.add('stone', new THREE.CylinderGeometry(2.2, 2.45, 0.64, 8), 0, 0.32, 0);
    d.add('plankDark', new THREE.CylinderGeometry(R_TOP, R_BOT, TOWER_H, 8), 0, TOWER_Y0 + TOWER_H / 2, 0);
    // 3 道铁箍：半径跟着收分走，远看能读出塔身的骨架
    for (const hy of [1.6, 4.2, 6.8]) {
      const r = rAt(hy) + 0.05;
      d.add('metal', new THREE.CylinderGeometry(r, r, 0.10, 8), 0, hy, 0);
    }
    // 8 根转角立柱：顺着收分从塔底斜到塔顶
    {
      const len = Math.hypot(TOWER_H, R_BOT - R_TOP) + 0.22;
      const tilt = Math.atan2(R_BOT - R_TOP, TOWER_H);
      const rm = (R_BOT + R_TOP) / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        d.add('plank', G.box, Math.sin(a) * rm, TOWER_Y0 + TOWER_H / 2, Math.cos(a) * rm,
          [0, Math.PI / 2 + a, tilt], [0.10, len, 0.10]);
      }
    }
    // 门 + 门楣 + 塔身两扇小窗
    d.add('coopDoor', G.box, 0, 1.45, R_BOT * 0.97, null, [0.95, 1.62, 0.12]);
    d.add('plank', G.box, 0, 2.36, R_BOT * 0.965, null, [1.2, 0.14, 0.16]);
    for (const side of [-1, 1]) {
      const a = side * Math.PI * 0.5;
      const r = rAt(4.6) + 0.02;
      d.add('coopDoor', G.box, Math.sin(a) * r, 4.6, Math.cos(a) * r, [0, a, 0], [0.5, 0.62, 0.12]);
      d.add('plank', G.box, Math.sin(a) * (r + 0.03), 4.95, Math.cos(a) * (r + 0.03), [0, a, 0], [0.62, 0.10, 0.14]);
    }
    // 平台 + 一圈栏杆
    const DECK_Y = TOWER_Y0 + TOWER_H + 0.08;
    d.add('plank', new THREE.CylinderGeometry(1.62, 1.62, 0.16, 8), 0, DECK_Y, 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      d.add('plankDark', G.box, Math.sin(a) * 1.48, DECK_Y + 0.52, Math.cos(a) * 1.48, [0, a, 0], [0.08, 0.86, 0.08]);
      const a2 = ((k + 0.5) / 8) * Math.PI * 2;
      d.add('plank', G.box, Math.sin(a2) * 1.48, DECK_Y + 0.86, Math.cos(a2) * 1.48, [0, a2, 0], [1.15, 0.07, 0.07]);
    }
    // 顶帽（出檐）+ 顶部小尖
    const CAP_Y = DECK_Y + 0.08;
    d.add('coopRoof', new THREE.CylinderGeometry(1.55, 1.68, 0.14, 8), 0, CAP_Y + 0.07, 0);
    d.add('coopRoof', new THREE.ConeGeometry(1.42, 1.32, 8), 0, CAP_Y + 0.80, 0);
    d.add('plankDark', new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6), 0, CAP_Y + 1.72, 0);
    // 尾杆 + 尾轮（磨坊转向用的老式尾巴：从"塔"读成"风车"的关键一笔）
    const tailTopY = CAP_Y + 0.30, tailTopZ = -1.10, tailBotY = 0.90, tailBotZ = -3.50;
    const tailLen = Math.hypot(tailTopY - tailBotY, tailTopZ - tailBotZ);
    const tailAng = Math.atan2(tailTopZ - tailBotZ, tailTopY - tailBotY);
    d.add('plankDark', G.box, 0, (tailTopY + tailBotY) / 2, (tailTopZ + tailBotZ) / 2,
      [tailAng, 0, 0], [0.16, tailLen, 0.16]);
    d.add('plankDark', new THREE.CylinderGeometry(0.56, 0.56, 0.14, 10), 0, 0.78, tailBotZ, [0, 0, Math.PI / 2]);
    d.add('plank', G.box, 0, 1.18, tailBotZ, null, [0.34, 0.10, 0.95]);
    const staticMeshes = d.build(scene, { cast: false, receive: false });
    for (const m of staticMeshes) mill.add(m);

    // 格栅帆叶：4 片（主梁 + 横档 + 纵档 + 帆布），整体绕 hub 的 z 轴转（动画仍走 far.hub.rotation.z）
    hub.position.set(0, 8.62, 1.62);
    const frame = [], lattice = [], cloth = [];
    const arm = (a, lx, ly, lz, sx, sy, sz, target) => {
      target.push({
        geo: G.box,
        pos: [lx * Math.cos(a) - ly * Math.sin(a), lx * Math.sin(a) + ly * Math.cos(a), lz],
        rot: [0, 0, a],
        scale: [sx, sy, sz],
      });
    };
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      arm(a, 0, 2.85, 0, 0.15, 5.7, 0.10, frame);              // 主梁
      arm(a, 0, 0.10, 0, 0.26, 0.50, 0.16, frame);             // 根部配重
      for (let k = 0; k < 7; k++) arm(a, 0, 0.95 + k * 0.70, 0.035, 1.12, 0.055, 0.055, lattice);   // 横档
      for (const lx of [-0.47, 0.47]) arm(a, lx, 2.95, 0, 0.05, 4.4, 0.05, lattice);               // 纵档
      for (let k = 0; k < 5; k++) arm(a, 0, 1.32 + k * 1.02, -0.04, 0.92, 0.50, 0.02, cloth);       // 帆布
    }
    frame.push({ geo: new THREE.CylinderGeometry(0.36, 0.36, 0.60, 8), pos: [0, 0, -0.20], rot: [Math.PI / 2, 0, 0] });
    frame.push({ geo: new THREE.ConeGeometry(0.26, 0.40, 8), pos: [0, 0, 0.40], rot: [Math.PI / 2, 0, 0] });
    hub.add(new THREE.Mesh(mergeGeos(frame), MAT.plankDark));
    hub.add(new THREE.Mesh(mergeGeos(lattice), MAT.plank));
    hub.add(new THREE.Mesh(mergeGeos(cloth), MAT.coopTrim));
  }
  mill.add(hub);
  // 站在山丘顶：石台基压进丘顶 0.1~0.3 m，柱身从台基上立起来
  const MILL_X = 34.7, MILL_Z = -22;
  mill.position.set(MILL_X, Math.max(groundHeight(MILL_X, MILL_Z), hillSurface(MILL_X, MILL_Z) + 0.12), MILL_Z);
  mill.rotation.y = -Math.PI * 0.28;
  mill.traverse((m) => { m.castShadow = false; m.receiveShadow = false; });
  scene.add(mill);
  return { mill, hub };
}

// 作物：菜畦里的大白菜（球）与玉米（杆 + 叶），都用实例化
function buildCrops(scene, rand) {
  if (SEASON === 'winter') {
    // 冬天菜园休耕：空畦 + 草帘/覆土堆
    const d = new Deco();
    for (const z of GARDEN.zs) {
      for (let i = 0; i < 5; i++) {
        const mx = GARDEN.x - 2.8 + i * 1.4;
        d.add('hayDark', G.ico, mx, gardenSurface(mx, z) + 0.06, z, [0, rand() * 3, 0], [0.5, 0.12, 0.42]);
      }
    }
    d.build(scene);
    return;
  }
  const cabbages = [];
  for (const z of [GARDEN.zs[0], GARDEN.zs[2]]) {
    for (let i = 0; i < 11; i++) cabbages.push([GARDEN.x - 3.2 + i * 0.64, z + (rand() - 0.5) * 0.5]);
  }
  const cabGeo = mergeGeos([
    // 外层菜叶（矮圆锥）+ 菜心（压扁的球）：单色也能看出是棵白菜
    { geo: new THREE.ConeGeometry(0.36, 0.24, 7), pos: [0, -0.15, 0] },
    { geo: new THREE.IcosahedronGeometry(0.25, 0), pos: [0, 0.02, 0], scale: [1, 0.86, 1] },
  ]);
  const cabMesh = new THREE.InstancedMesh(cabGeo, MAT.crop, cabbages.length);
  const dummy = new THREE.Object3D();
  cabbages.forEach(([x, z], i) => {
    dummy.position.set(x, gardenSurface(x, z) + 0.14, z);
    dummy.rotation.set(0, rand() * 3.14, 0);
    dummy.scale.setScalar(0.8 + rand() * 0.5);
    dummy.updateMatrix();
    cabMesh.setMatrixAt(i, dummy.matrix);
  });
  cabMesh.castShadow = true;
  scene.add(cabMesh);

  // 玉米：粗一点的杆 + 五片斜叶 + 顶穗；穗子单独一层（黄色）
  const cornGeo = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.028, 0.038, 1.05, 5), pos: [0, 0.52, 0] },
    { geo: new THREE.ConeGeometry(0.075, 0.55, 4), pos: [0.12, 0.55, 0], rot: [0, 0, -0.62], scale: [1, 1, 0.3] },
    { geo: new THREE.ConeGeometry(0.075, 0.5, 4), pos: [-0.11, 0.68, 0.03], rot: [0, 0, 0.7], scale: [1, 1, 0.3] },
    { geo: new THREE.ConeGeometry(0.07, 0.45, 4), pos: [0, 0.8, -0.1], rot: [0.65, 0, 0], scale: [1, 1, 0.3] },
    { geo: new THREE.ConeGeometry(0.045, 0.22, 4), pos: [0, 1.12, 0] },
  ]);
  const cornMesh = new THREE.InstancedMesh(cornGeo, MAT.corn, 10);
  const cobMesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.055, 0.22, 3, 6), MAT.petal, 10);
  for (let i = 0; i < 10; i++) {
    const x = GARDEN.x - 3.0 + i * 0.67, z = GARDEN.zs[1] + (rand() - 0.5) * 0.45;
    const y = gardenSurface(x, z) - 0.02;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rand() * 3.14, 0);
    dummy.scale.setScalar(0.9 + rand() * 0.3);
    dummy.updateMatrix();
    cornMesh.setMatrixAt(i, dummy.matrix);
    // 玉米穗挂在杆侧
    dummy.position.set(x + 0.09, y + 0.62, z + 0.08);
    dummy.rotation.set(0.3, rand() * 3.14, 0.25);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    cobMesh.setMatrixAt(i, dummy.matrix);
  }
  cornMesh.castShadow = true;
  cobMesh.castShadow = false;
  scene.add(cornMesh, cobMesh);
}

// 秋天的落叶：贴地的小方片，撒在草地和树下（只在这个季节出现）
function buildLeaves(scene, rand) {
  if (SEASON !== 'autumn') return null;
  // 尖头叶形（不是矩形贴片）：两段贝塞尔收出叶尖，铺在地上更像落叶
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.115);
  shape.bezierCurveTo(0.085, -0.06, 0.08, 0.045, 0.012, 0.115);
  shape.bezierCurveTo(0.006, 0.118, -0.006, 0.118, -0.012, 0.115);
  shape.bezierCurveTo(-0.08, 0.045, -0.085, -0.06, 0, -0.115);
  const geo = new THREE.ShapeGeometry(shape, 3);
  const N = innerWidth < 760 ? 160 : 300;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), N);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const cols = [0xc07a34, 0xa8652c, 0xc9a03c, 0x8f4a28, 0xb8904a, 0x9a6a30, 0xd08a3a];
  // 落叶聚在树下更自然：果园树群 + 围栏边几棵阔叶树 + 其余满场散落
  const trees = [[-21, 12.5], [-18, 15.5], [-22, 18.5], [-24, 15.2], [-19.5, 19.5], [16, 15], [-18, -15], [19, -7], [-6, 17], [-19, 4]];
  let placed = 0, guard = 0;
  while (placed < N && guard < N * 14) {
    guard++;
    let x, z;
    const roll = placed % 5;
    if (roll < 2) {
      const tr = trees[Math.floor(rand() * trees.length)];
      const a = rand() * Math.PI * 2, r = 0.5 + rand() * 2.1;
      x = tr[0] + Math.cos(a) * r; z = tr[1] + Math.sin(a) * r;
    } else {
      x = (rand() * 2 - 1) * (WORLD_HALF - 1.2);
      z = (rand() * 2 - 1) * (WORLD_HALF - 1.2);
    }
    if (Math.abs(x) > WORLD_HALF - 1 || Math.abs(z) > WORLD_HALF - 1) continue;
    if (distToPath(x, z) < 1.05 || inYard(x, z)) continue;
    dummy.position.set(x, groundHeight(x, z) + 0.032, z);
    dummy.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.15, 0, rand() * 6.28);
    dummy.scale.setScalar(0.5 + rand() * 0.55);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    c.setHex(cols[Math.floor(rand() * cols.length)]);
    mesh.setColorAt(placed, c);
    placed++;
  }
  mesh.count = placed;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;   // placed===0 时它是 null
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// 春天的花灌木：沿围栏一圈粉色花团（只春天出现，给季节一个一眼能认出的标志）
function buildSpringBloom(scene, rand) {
  if (SEASON !== 'spring') return null;
  const spots = [
    [24.2, -10.5, 0.9], [24.2, -14.2, 0.75], [-24.2, 13.5, 0.85], [-24.2, 17.2, 0.7],
    [13.5, 24.2, 0.8], [9.8, 24.2, 0.7], [-13.5, -24.2, 0.85], [18.2, -24.2, 0.75],
    [-20.5, 8.5, 0.8], [20.5, 10.5, 0.75],
    [12.5, -4.5, 0.85], [-13.5, -9.5, 0.9],
  ];
  // 主视角附近四棵粉色花树（有树干、树冠抬到 2m 左右，远看才是树而不是粉石头）
  const trees = [
    [-9.5, -10.5, 1.0], [8.5, -9.5, 0.95], [5.4, -7.6, 0.95], [-7.2, -6.2, 0.9],
  ];
  const d = new Deco();
  for (const [x, z, sz] of trees) {
    const y = groundHeight(x, z);
    const th = 1.55 * sz;
    d.add('trunk', G.cyl8, x, y + th / 2, z, null, [0.16, th, 0.16]);
    d.add('blossom', G.ico, x, y + th + 0.55 * sz, z, [0.2, x, 0.15], [1.05 * sz, 0.82 * sz, 1.05 * sz]);
    d.add('blossom', G.ico, x + 0.55 * sz, y + th + 0.2 * sz, z + 0.25 * sz, [0.5, z, 0.3], [0.72 * sz, 0.58 * sz, 0.72 * sz]);
    d.add('blossom', G.ico, x - 0.48 * sz, y + th + 0.3 * sz, z - 0.22 * sz, [0.3, x, 0.6], [0.66 * sz, 0.55 * sz, 0.66 * sz]);
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2, r = rand() * 0.75 * sz;
      d.add('blossom', G.ico, x + Math.cos(a) * r, y + th + 0.55 * sz + (rand() - 0.5) * 0.85 * sz, z + Math.sin(a) * r,
        [0, rand() * 3, 0], [0.17 + rand() * 0.12, 0.13, 0.17 + rand() * 0.12]);
    }
  }
  for (const [x, z, sz] of spots) {
    const y = groundHeight(x, z);
    // 花团本身是粉的（以前主体还是绿叶、只有几个粉球，远看分不出春天）
    d.add('blossom', G.ico, x, y + sz * 0.55, z, [0, x, 0], [sz, sz * 0.7, sz]);
    d.add('leaf2', G.ico, x + sz * 0.4, y + sz * 0.34, z + sz * 0.28, [0, z, 0], [sz * 0.66, sz * 0.5, sz * 0.66]);
    for (let i = 0; i < 7; i++) {
      const a = rand() * Math.PI * 2, r = rand() * sz * 0.75;
      d.add('blossom', G.ico, x + Math.cos(a) * r, y + sz * 0.78 + rand() * sz * 0.35, z + Math.sin(a) * r,
        [0, rand() * 3, 0], [0.17 + rand() * 0.13, 0.13, 0.17 + rand() * 0.13]);
    }
  }
  return d.build(scene, { cast: false, receive: true });
}

// 风吹草动：给实例化草/花的材质注入一段顶点位移（按实例世界坐标错相、越高的部分摆得越多）。
// 纯顶点着色器，不增加 draw call；减弱动效时 update 不再推进时间，自然静止。
const WIND = { value: 0 };
function windify(mat, amp) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ipos = instanceMatrix[3].xyz;
          #else
            vec3 ipos = vec3(0.0);
          #endif
          float ph = ipos.x * 0.37 + ipos.z * 0.29;
          float h = max(transformed.y, 0.0);
          transformed.x += (sin(uTime * 1.6 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.4) * ${amp.toFixed(3)} * h;
          transformed.z += cos(uTime * 1.3 + ph) * ${(amp * 0.6).toFixed(3)} * h;
        }`);
  };
  mat.customProgramCacheKey = () => `wind${amp}`;
  return mat;
}

// 草簇 + 野花：实例化，颜色按实例给（各一个 draw call）
function buildGrassAndFlowers(scene, rand, boxes = [], avoid = []) {
  // 道具占地内不长草：不然草丛会从野餐桌/木箱/池塘里穿出来
  const clearOfProps = (x, z) => {
    for (const b of boxes) {
      if (Math.abs(x - b.x) < b.hx + 0.28 && Math.abs(z - b.z) < b.hz + 0.28) return false;
    }
    return true;
  };
  // 单根草叶：细长的弯叶（3 排顶点收出叶尖），比原来 5 根方块更纤细自然；
  // 7 根一簇只要 28 个三角形（原来 5 个小方块 = 60 三角形），省下的预算用来把密度翻倍。
  const blade = (() => {
    const h = 0.34;
    const rows = [[0, 0.024, 0], [h * 0.55, 0.017, 0.035], [h, 0.002, 0.105]];
    const v = [];
    for (let i = 0; i < rows.length - 1; i++) {
      const [y0, w0, x0] = rows[i], [y1, w1, x1] = rows[i + 1];
      v.push(x0 - w0, y0, 0, x0 + w0, y0, 0, x1 + w1, y1, 0);
      v.push(x0 - w0, y0, 0, x1 + w1, y1, 0, x1 - w1, y1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
    g.computeVertexNormals();
    return g;
  })();
  const tuft = mergeGeos([
    { geo: blade, rot: [0.10, 0.2, 0.10], scale: [1, 1.0, 1] },
    { geo: blade, rot: [-0.06, 1.05, 0.22], scale: [1, 0.86, 1], pos: [0.015, 0, 0.01] },
    { geo: blade, rot: [0.14, 1.95, -0.18], scale: [1, 0.92, 1], pos: [-0.01, 0, 0.02] },
    { geo: blade, rot: [-0.16, 2.85, -0.08], scale: [1, 0.76, 1], pos: [0.01, 0, -0.01] },
    { geo: blade, rot: [0.04, 3.75, 0.26], scale: [1, 1.04, 1], pos: [-0.015, 0, 0] },
    { geo: blade, rot: [-0.1, 4.65, -0.24], scale: [1, 0.8, 1], pos: [0, 0, 0.015] },
    { geo: blade, rot: [0.18, 5.55, 0.02], scale: [1, 0.7, 1] },
  ]);
  blade.dispose();
  // 草叶自带的明暗梯度：根部压暗 0.68、叶尖提亮 1.1（与实例色相乘），草簇不再是一根根死黑棍
  {
    const tp = tuft.attributes.position, n = tp.count;
    const tc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = 0.68 + Math.min(1, Math.max(0, tp.getY(i) / 0.36)) * 0.42;
      tc[i * 3] = k; tc[i * 3 + 1] = k; tc[i * 3 + 2] = k;
    }
    tuft.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  }
  const N = innerWidth < 760 ? 470 : 1080;   // 叶片变细后密度再翻一倍，铺满空地但不糊成一片
  const blades = new THREE.InstancedMesh(tuft, windify(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, vertexColors: true }), 0.16), N);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const greens = (SEASON_PALETTE[SEASON] || SEASON_PALETTE.summer).grass;
  // 草丛：先撒一批「草丛中心」（出生点周围固定几处，保证第一眼不空），
  // 草叶 70% 落在中心附近 —— 纯随机会变成"一根根孤立的草棍"，成簇才像草地。
  const clusters = [
    { x: 3.6, z: -4.8, r: 1.9 }, { x: -4.4, z: -5.4, r: 1.8 }, { x: 6.4, z: -1.9, r: 1.5 },
    { x: -6.8, z: -2.6, r: 1.6 }, { x: 2.2, z: -9.0, r: 1.8 }, { x: -3.2, z: -11.5, r: 1.6 },
    { x: 8.6, z: -6.8, r: 1.7 }, { x: -8.4, z: -7.6, r: 1.5 },
    { x: 5.0, z: -13.5, r: 1.6 }, { x: -6.0, z: -14.8, r: 1.5 },
    // 出生点镜头下沿的前景草丛（默认朝西北看时画面最下方不再空）
    { x: 2.9, z: 3.1, r: 1.7 }, { x: -2.3, z: 3.6, r: 1.5 }, { x: 4.4, z: 4.2, r: 1.3 },
    { x: 5.6, z: -4.6, r: 1.8 }, { x: 3.2, z: -6.2, r: 1.4 },
    // 中景靠右 / 路边补几簇，别让农场边缘只剩光地
    { x: -1.5, z: -6.8, r: 1.5 }, { x: 7.2, z: -10.2, r: 1.5 }, { x: -9.4, z: -1.2, r: 1.4 },
    { x: 10.8, z: -2.6, r: 1.5 }, { x: -4.2, z: 1.0, r: 1.4 },
    { x: 0.6, z: -4.0, r: 1.5 }, { x: -7.6, z: -4.6, r: 1.4 }, { x: 4.6, z: -2.6, r: 1.35 },
    { x: -11.2, z: -4.2, r: 1.5 }, { x: 8.8, z: 0.8, r: 1.4 },
  ];
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, r = 5 + rand() * (WORLD_HALF - 7);
    clusters.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: 0.9 + rand() * 1.7 });
  }
  const pickCluster = () => clusters[Math.floor(rand() * clusters.length)];
  // 圣诞树（冬季圣诞档）脚下不留草：写死的草丛簇里有几簇正好落在 (3.2,-6.2)/(3.6,-4.8) 一带
  const clearXmas = (x, z) => {
    for (const a of avoid) if (Math.hypot(x - a.x, z - a.z) < a.r) return false;
    return true;
  };
  let placed = 0;
  for (let i = 0; i < N; i++) {
    let gx, gz;
    if (i % 10 < 7) {
      const cl = pickCluster();
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * cl.r;
      gx = cl.x + Math.cos(a) * rr;
      gz = cl.z + Math.sin(a) * rr;
    } else {
      gx = (rand() * 2 - 1) * (WORLD_HALF - 1.2);
      gz = (rand() * 2 - 1) * (WORLD_HALF - 1.2);
    }
    // 土路、菜畦、池塘上不长草（否则草会从路里冒出来）
    // 1.3m 刚好贴着路沿（主路半宽 1.05m），别在路边留一圈光秃秃的空带
    for (let k = 0; k < 6 && distToPath(gx, gz) < 1.3; k++) {
      const cl = pickCluster();
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * cl.r;
      gx = cl.x + Math.cos(a) * rr;
      gz = cl.z + Math.sin(a) * rr;
    }
    if (Math.abs(gx) > WORLD_HALF - 1 || Math.abs(gz) > WORLD_HALF - 1) continue;
    if (distToPath(gx, gz) < 1.3 || inYard(gx, gz) || !clearOfProps(gx, gz) || !clearXmas(gx, gz)) continue;
    dummy.position.set(gx, groundHeight(gx, gz) + 0.02, gz);
    dummy.rotation.set(0, rand() * 3.14, 0);
    dummy.scale.setScalar(0.6 + rand() * 1.15);   // 高矮差别大一点，才像野草
    dummy.updateMatrix();
    blades.setMatrixAt(placed, dummy.matrix);
    c.setHex(greens[Math.floor(rand() * greens.length)]);
    blades.setColorAt(placed, c);
    placed++;
  }
  blades.count = placed;       // 只画真摆下的那些
  blades.castShadow = false;   // 草叶太小，投影看不出来；关掉省一半阴影绘制
  if (blades.instanceColor) blades.instanceColor.needsUpdate = true;
  scene.add(blades);

  // 野花：小茎 + 五瓣花头（Octahedron 压扁当花瓣；比原来的圆球更读得出是花）
  const fparts = [{ geo: new THREE.CylinderGeometry(0.008, 0.013, 0.2, 4), pos: [0, 0.1, 0] }];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    fparts.push({ geo: new THREE.OctahedronGeometry(1, 0), pos: [Math.cos(a) * 0.045, 0.238, Math.sin(a) * 0.045],
      rot: [0, a, 0.35], scale: [0.052, 0.013, 0.028] });
  }
  fparts.push({ geo: new THREE.OctahedronGeometry(1, 0), pos: [0, 0.25, 0], scale: [0.026, 0.022, 0.026] });
  const flower = mergeGeos(fparts);
  // 冬天没有花：只留少量干枯的草穗（枯黄色、数量大减）；春天花最多
  const winter = SEASON === 'winter';
  const baseM = winter ? 110 : (SEASON === 'spring' ? 580 : SEASON === 'summer' ? 420 : 430);
  const M = Math.round(baseM * (innerWidth < 760 ? 0.62 : 1));
  const flowers = new THREE.InstancedMesh(flower, windify(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 0.12), M);
  // 每季只留 3~4 种花色：以前 6 色散撒，远看像一把彩色图钉
  const cols = winter
    ? [0xc9b98a, 0xa8946a, 0xd8cba0]
    : SEASON === 'spring'
      ? [0xffd7e2, 0xfff6f0, 0xffe07a, 0xf7b2c8]
      : SEASON === 'summer'
        ? [0xf7d94e, 0xfff2d0, 0xf2a24a, 0xf28cb1]
        : [0xf2a24a, 0xf7d94e, 0xd9b36a, 0xfff6e0];
  const fclusters = [
    { x: 4.6, z: -6.4, r: 1.6 }, { x: -5.4, z: -4.4, r: 1.4 }, { x: 7.8, z: -3.2, r: 1.3 },
    { x: -7.6, z: -8.8, r: 1.5 }, { x: 2.6, z: -11.4, r: 1.4 }, { x: 10.6, z: -8.6, r: 1.6 },
    { x: -9.2, z: -2.2, r: 1.3 }, { x: 5.8, z: -15.2, r: 1.4 },
    { x: 2.2, z: 3.4, r: 1.5 }, { x: -1.8, z: 3.9, r: 1.3 }, { x: 4.2, z: 3.0, r: 1.2 },
    { x: 4.8, z: -5.8, r: 1.2 }, { x: 7.2, z: -2.2, r: 1.0 },
  ];
  for (let i = 0; i < 12; i++) {
    const a = rand() * Math.PI * 2, r = 6 + rand() * (WORLD_HALF - 8);
    fclusters.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: 0.8 + rand() * 1.4 });
  }
  let fPlaced = 0;
  for (let i = 0; i < M; i++) {
    let fx, fz;
    if (i % 3 === 0) {
      // 一部分贴着围栏（农场边缘的花带）
      const side = Math.floor(rand() * 4);
      const t = (rand() * 2 - 1) * (WORLD_HALF - 1.5);
      fx = side === 0 ? -WORLD_HALF + 1.2 : side === 1 ? WORLD_HALF - 1.2 : t;
      fz = side === 2 ? -WORLD_HALF + 1.2 : side === 3 ? WORLD_HALF - 1.2 : t;
    } else {
      const cl = fclusters[Math.floor(rand() * fclusters.length)];
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * cl.r;
      fx = cl.x + Math.cos(a) * rr;
      fz = cl.z + Math.sin(a) * rr;
    }
    if (Math.abs(fx) > WORLD_HALF - 1 || Math.abs(fz) > WORLD_HALF - 1) continue;
    if (distToPath(fx, fz) < 1.3 || inYard(fx, fz) || !clearOfProps(fx, fz) || !clearXmas(fx, fz)) continue;
    dummy.position.set(fx, groundHeight(fx, fz) + 0.02, fz);
    dummy.rotation.set(0, rand() * 3.14, 0);
    dummy.scale.setScalar(0.7 + rand() * 0.5);
    dummy.updateMatrix();
    flowers.setMatrixAt(fPlaced, dummy.matrix);
    c.setHex(cols[Math.floor(rand() * cols.length)]);
    flowers.setColorAt(fPlaced, c);
    fPlaced++;
  }
  flowers.count = fPlaced;
  flowers.castShadow = false;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  scene.add(flowers);
}

// 接触阴影贴图（比土斑更暗、更薄，只为把道具"压"在地面上）
function contactTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(28,40,16,0.5)');
  grd.addColorStop(0.5, 'rgba(28,40,16,0.28)');
  grd.addColorStop(1, 'rgba(28,40,16,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(64, 64, 63, 0, 6.29); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return aniso(tex);
}

// 地面踩踏土斑 + 土路
function buildGroundDetails(scene) {
  // 土路：主路（鸡舍门口 → 场地中央 → 饲料槽）+ 支线（主路 → 菜园）
  const dirt = dirtTexture();
  const pathMat = new THREE.MeshLambertMaterial({
    map: dirt, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  // ⚠ 每条路给不同的 y（0.030 / 0.034 / …）：同一高度会在交叉处 Z 打架，出现明暗三角
  const main = new THREE.Mesh(ribbon(PATH_MAIN, 1.05, 0.030), pathMat);
  const branch = new THREE.Mesh(ribbon(PATH_BRANCH, 0.9, 0.034), pathMat);
  const wellRoad = new THREE.Mesh(ribbon(PATH_WELL, 0.9, 0.038), pathMat);
  const gateRoad = new THREE.Mesh(ribbon(PATH_GATE, 1.05, 0.042), pathMat);
  const loopRoad = new THREE.Mesh(ribbon(PATH_LOOP, 0.85, 0.046), pathMat);
  const neighborRoad = new THREE.Mesh(ribbon(PATH_NEIGHBOR, 0.85, 0.052), pathMat);
  for (const m of [main, branch, wellRoad, gateRoad, loopRoad, neighborRoad]) {
    m.receiveShadow = true;
    m.renderOrder = 1;
    scene.add(m);
  }

  // 软边土斑
  const d = new Deco();
  const spots = [
    [-11, -4.0, 8.6, 5.0, 0.2], [-2, -17.2, 5.0, 4.4, 0.6], [9, 12.2, 5.2, 3.4, 0.1],
    [17.5, 8.2, 9.5, 5.2, 0.05], [-6, -7.4, 4.2, 3.4, 0.9], [12.4, 8.0, 3.6, 2.8, 0.3],
  ];
  for (const [x, z, sx, sz, ry] of spots) {
    d.add('__patch', G.planeFlat, x, groundHeight(x, z) + 0.028, z, [0, ry, 0], [sx, 1, sz]);
  }
  const patchMat = new THREE.MeshLambertMaterial({
    map: patchTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const items = d.by.get('__patch') || [];
  if (items.length) {
    const mesh = new THREE.Mesh(mergeGeos(items), patchMat);
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
  }

  // 接触阴影：鸡舍 / 水井 / 草垛 / 木箱 / 树 / 池塘边……（一个 draw call）
  const c = new Deco();
  const shadows = [
    [-11, -9, 9.2, 7.6, 0], [-2, -18, 4.2, 4.2, 0], [-15.8, -8.6, 2.6, 2.4, 0],
    [6, -12, 2.6, 2.6, 0], [-15, 10, 2.6, 2.6, 0], [13, 3, 2.6, 2.6, 0],
    [-17, -12.5, 2.6, 2.6, 0], [10.5, 13.5, 2.6, 2.6, 0], [-6.4, -6.2, 2.2, 2.0, 0],
    [-5.4, -7.8, 1.5, 1.5, 0], [12.4, 3.3, 2.0, 1.6, 0], [12.8, 8.2, 1.3, 1.3, 0],
    [10, -21, 7.4, 7.4, 0], [9, 11, 3.2, 2.0, 0], [-20, -6, 5.0, 4.2, 0],
    [13.5, -6.5, 4.0, 2.6, 0], [10, -18.6, 3.6, 2.4, 0], [17.5, -20, 5.0, 5.0, 0], [17.3, 13.7, 2.6, 1.8, 0],
    [31, -9, 8.6, 8.6, 0], [30.5, 6, 5.0, 5.0, 0],
  ];
  // 1.6.0 新增的生活小物 / 作物：也补一层很薄的接触影，别让它们像贴纸一样浮在地上
  shadows.push([-13.1, -6.8, 1.5, 1.3, 0], [13.3, 10.5, 1.1, 1.1, 0], [2.0, 7.1, 0.9, 0.9, 0],
    [-18.6, -2.4, 1.3, 1.2, 0]);
  if (SEASON !== 'winter') shadows.push([-6.6, 16.2, 1.2, 1.2, 0], [18.4, 14.6, 1.0, 1.0, 0]);
  if (SEASON === 'autumn') {
    shadows.push([16.4, 3.75, 1.0, 1.0, 0], [17.6, 3.6, 1.1, 1.1, 0], [18.8, 3.8, 0.95, 0.95, 0],
      [20.0, 3.55, 1.05, 1.05, 0], [15.5, 12.7, 1.3, 1.3, 0], [17.2, 12.4, 1.2, 1.2, 0], [19.0, 12.8, 1.25, 1.25, 0]);
  }
  if (SEASON === 'winter') {
    shadows.push([-4.6, -6.4, 2.2, 2.0, 0], [-17.7, -10.5, 2.4, 2.2, 0], [28.6, -17.2, 2.8, 2.8, 0],
      [-28.4, 16.6, 2.8, 2.8, 0], [-22.6, -9.8, 2.2, 2.2, 0]);
  }
  for (const [x, z, sx, sz, ry] of shadows) {
    c.add('__shadow', G.planeFlat, x, groundHeight(x, z) + 0.022, z, [0, ry, 0], [sx, 1, sz]);
  }
  for (const [x, z] of [[16, 15], [-18, -15], [19, -7], [-6, 17], [-19, 4], [-21, 12.5], [-18, 15.5], [-22, 18.5], [-24, 15.2], [-19.5, 19.5]]) {
    c.add('__shadow', G.planeFlat, x, groundHeight(x, z) + 0.022, z, [0, 0, 0], [3.2, 1, 3.2]);
  }
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  });
  const shadowItems = c.by.get('__shadow') || [];
  if (shadowItems.length) {
    const mesh = new THREE.Mesh(mergeGeos(shadowItems), shadowMat);
    mesh.receiveShadow = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
  }
}

// 环境贴图（PMREM）：给 Standard 材质（精细模型 / 水面 / 金属）一点天空与地面反光，
// 让不同朝向的面有冷暖变化和高光滚降，而不是只吃一盏平行光的平涂。
function makeEnvironment(renderer) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#5f9edb'); sky.addColorStop(0.38, '#9fcbe8');
  sky.addColorStop(0.5, '#e8dcc0'); sky.addColorStop(0.54, '#7c8f56'); sky.addColorStop(1, '#3b4627');
  g.fillStyle = sky; g.fillRect(0, 0, 512, 256);
  const sun = g.createRadialGradient(380, 58, 2, 380, 58, 70);
  sun.addColorStop(0, 'rgba(255,248,225,1)'); sun.addColorStop(0.35, 'rgba(255,238,200,0.55)');
  sun.addColorStop(1, 'rgba(255,238,200,0)');
  g.fillStyle = sun; g.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  pm.compileEquirectangularShader();
  const rt = pm.fromEquirectangular(tex);
  pm.dispose();
  tex.dispose();
  return rt.texture;
}

export function buildScene(renderer, opts = {}) {
  // lite：省流量档（关阴影）；calm：prefers-reduced-motion（停装饰动效，玩家/鸡的动作不归这里管）
  const lite = !!opts.lite;
  const calm = !!opts.calm;
  const scene = new THREE.Scene();
  const lampFx = { spMat: null, poolMat: null, xmasPoolMat: null, xmasStarGlowMat: null, xmasStar: null };
  scene.background = new THREE.Color(0xbfe0f2);
  // 环境反射统一由场景 env 提供（模型/水/金属的 Standard 材质会自动取用）
  try { scene.environment = makeEnvironment(renderer); } catch { /* 无 WebGL 环境（测试/降级）时跳过 */ }
  // 雾：near 拉远一点（近景保持通透），far 收一点但配合更深的雾色，远景层次不被洗白
  scene.fog = new THREE.Fog(0xcfe7f5, 42, 124);

  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 220);

  // 季节：网址 ?season= > 后台「主题设置 → 季节」> 按访客本地月份自动（见 js/season.js）。
  // 只认调色板里真有的四个键：?season=constructor 会从原型上取到函数，setHex(undefined) 把地面涂黑。
  const qs = new URLSearchParams(location.search);
  const seasonSetting = (typeof window !== 'undefined' && window.CP_THEME && window.CP_THEME.season) || 'auto';
  SEASON = resolveSeason({ query: qs.get('season'), setting: seasonSetting });
  // 挂一个只读标记给调试/验收用（不影响样式；写 <html> 上不占 body 的 class 语义）
  try { document.documentElement.dataset.season = SEASON; } catch { /* 无 DOM（Node 里 import）时跳过 */ }
  const sp = SEASON_PALETTE[SEASON] || SEASON_PALETTE.summer;
  MAT.crop.color.setHex(sp.crop);
  MAT.corn.color.setHex(sp.corn);

  // 圣诞档：只在冬季生效。优先级 ?xmas=1|0 > 后台「圣诞装饰」> 本地 12 月 1 日–1 月 6 日（见 js/season.js）。
  const xmasSetting = (typeof window !== 'undefined' && window.CP_THEME && window.CP_THEME.xmas) || 'auto';
  const XMAS = resolveXmas({ query: qs.get('xmas'), setting: xmasSetting, season: SEASON });
  try { document.documentElement.dataset.xmas = XMAS ? '1' : '0'; } catch { /* 无 DOM（Node 里 import）时跳过 */ }

  if (SEASON === 'winter') {
    // 冬天：阔叶树/灌木/芦苇转枯色（松树用单独的 pine 材质，仍绿）；再罩雪帽
    MAT.leaf.color.setHex(0x7a6a56);
    MAT.leaf2.color.setHex(0x8a7a64);
    MAT.hill.color.setHex(0xaab6bd);
    // 池塘结冰：水面换成冰蓝、岸沿用近白的冰棱色
    MAT.water.color.setHex(0x9fc6da);
    MAT.waterDeep.color.setHex(0x86b3cf);
    MAT.waterLight.color.setHex(0xdceef6);
  } else if (SEASON === 'spring') {
    MAT.leaf.color.setHex(0x6d9350);
    MAT.leaf2.color.setHex(0x80a75e);
    MAT.hill.color.setHex(0x8fae6c);
  } else if (SEASON === 'summer') {
    MAT.leaf.color.setHex(0x587a46);
    MAT.leaf2.color.setHex(0x688a52);
    MAT.hill.color.setHex(0x7c9860);
  } else if (SEASON === 'autumn') {
    MAT.leaf.color.setHex(0x9a8a40);
    MAT.leaf2.color.setHex(0xb09a4c);
    MAT.hill.color.setHex(0x8a9a68);
  }

  const hemi = new THREE.HemisphereLight(0xdcefff, 0x8fa05e, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.65);
  // 太阳压低一点：顶光影子短、画面偏平；压低后影子拉长，立体感强很多（阴影范围也要跟着放大）
  sun.position.set(30, 20, 10);
  sun.castShadow = !lite;
  // 冷色补光（不投影）：给暗面一点冷暖反差和高光层次，逆光/平光时模型不会糊成一团
  const fill = new THREE.DirectionalLight(0xa8c8ff, 0.32);
  fill.position.set(-18, 14, -16);
  fill.castShadow = false;
  scene.add(fill);
  // 窄屏（手机）上阴影贴图降一档：2048² 的阴影 pass 在手机上很贵，1024² 在手机尺寸下几乎看不出差别；
  // 桌面端给 4096²（阴影边缘更干净，尤其在逆光长影下）
  let shadowSize = lite ? 1024 : (innerWidth < 760 ? 1024 : innerWidth < 1100 ? 2048 : 4096);
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -42; sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42; sun.shadow.camera.bottom = -42;
  sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  // 阴影压淡一点（r165+ 的 shadow.intensity）：原本硬邦邦的深色多边形阴影会正好落在名牌背后，
  // 看着像卡片被切开/血条坏了（用户反馈过；射线检测确认那里没有网格，是渲染出来的阴影）
  if ('intensity' in sun.shadow) sun.shadow.intensity = 0.55;
  scene.add(sun);

  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // 各向异性过滤档位：地面/土路/场院这些掠射角上的大贴图全靠它，默认 1 会糊成一片。
  // 上限 8：再高在低端 GPU 上收益递减、显存访问反而变贵。
  MAX_ANISO = Math.min(8, Math.max(1, Number(renderer.capabilities.getMaxAnisotropy?.()) || 1));

  const sky = buildSky(scene);
  let orchardLadderTip = null;            // 果园木梯顶端（世界坐标）—— 给验收核对「顶端有没有插进树冠」

  const obstacles = buildObstacles();
  const boxObstacles = obstacles.map((o) => ({ x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2, h: o.h }));
  // 圣诞树挡路（只有行走碰撞；不进 buildObstacles() 的联机同表 —— 圣诞树只在本主题冬季圣诞档出现）
  if (XMAS) boxObstacles.push({ x: XMAS_TREE.x, z: XMAS_TREE.z, hx: 0.56, hz: 0.56, h: 3.6 });

  // ---- 地面：110 段位移网格，跟着高度场起伏 ----
  const geo = new THREE.PlaneGeometry(WORLD_HALF * 2 + 60, WORLD_HALF * 2 + 60, 110, 110);
  const pos = geo.attributes.position;
  // PlaneGeometry 在 XY 平面，rotateX(-90°) 后 y→z，所以高度取 groundHeight(x, -y)
  for (let i = 0; i < pos.count; i++) pos.setZ(i, groundHeight(pos.getX(i), -pos.getY(i)));
  geo.computeVertexNormals();
  // 大尺度明暗：贴图再无缝，6×6 平铺的重复感在俯视/远景里还是看得出来。给顶点加 ±6% 的
  // 低频色差（几组正弦叠加，不需要噪声库），把"同一块地"的重复打散；
  // 顶点色是乘在贴图与光照上的，和 setLighting 的地面染色互不冲突。
  {
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = -pos.getY(i);
      const n = Math.sin(x * 0.071 + 1.3) * Math.cos(z * 0.083 - 0.7) * 0.5
        + Math.sin((x + z) * 0.037 + 2.1) * 0.35
        + Math.cos(x * 0.023 - z * 0.019) * 0.15;
      const k = 1 + n * 0.09;
      col[i * 3] = k;
      col[i * 3 + 1] = k * 0.997;
      col[i * 3 + 2] = k * 0.988;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: groundTexture(SEASON), vertexColors: true }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const rand = mulberry32(42);

  // ---- 围栏外的远景山丘（装饰，靠雾与天空衔接；九座合成一个 mesh） ----
  const hills = [];
  const hillSpots = [];
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2 + rand() * 0.5;
    const dist = WORLD_HALF + 14 + rand() * 18;
    const r = 7 + rand() * 8;
    hills.push({
      geo: new THREE.SphereGeometry(r, 12, 8),
      pos: [Math.cos(ang) * dist, -2.5, Math.sin(ang) * dist],
      scale: [1, 0.55, 1],
    });
    hillSpots.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, r });
  }
  const hillMesh = new THREE.Mesh(mergeGeos(hills), MAT.hill);
  hillMesh.receiveShadow = true;
  scene.add(hillMesh);
  /** 远景山丘表面的高度（九座球体取最高）：风车/树带要"站"在丘上，而不是埋进丘里 */
  const hillSurface = (x, z) => {
    let h = -2.5;
    for (const s of hillSpots) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.r) h = Math.max(h, -2.5 + 0.55 * Math.sqrt(s.r * s.r - d * d));
    }
    return h;
  };

  // 更远的一道山脊（雾里若隐若现），把地平线以上的空带填出层次
  buildFarRidge(scene, rand);

  // ---- 道具：全部按材质合并（draw call 远少于零件数） ----
  // 标了 SWAP_TYPES 的那几种单独成组：js/models.js 从 精细模型 拉到更精细的模型后
  // 调 swapOut() 把自建版隐藏；拉不到（断网/被墙）就一直用自建版，不影响可玩性。
  const deco = new Deco();
  const swappable = new Map();
  const swappedKeys = new Set();   // 已经被精细模型顶替掉的自建道具 key
  for (const o of obstacles) {
    if (o.type === 'garden') continue;      // 菜畦按梯田另建（见 buildGardenBeds）
    if (SWAP_TYPES.has(o.type)) {
      const d = new Deco();
      buildProp(d, o);
      const meshes = d.build(scene);
      // 先藏起来：精细模型到位才显示它（否则用户会先看到一批"自建版旧模型"、
      // 过一两秒再被替换掉）。模型一直拉不到时由 models.js / main.js 的兜底把自建版放出来。
      for (const m of meshes) m.visible = false;
      swappable.set(`${o.type}@${o.x},${o.z}`, { meshes, o });
    } else {
      buildProp(deco, o);
    }
  }
  buildGardenBeds(deco);
  // 围栏大门：两根门柱是静态的，两扇门常闭（场地边界 ±26，门不做出入玩法）
  const gy = groundHeight(WORLD_HALF, -2);
  deco.add('fenceTop', G.box, WORLD_HALF, gy + 0.9, -4.4, null, [0.26, 1.9, 0.26]);
  deco.add('fenceTop', G.box, WORLD_HALF, gy + 0.9, 0.4, null, [0.26, 1.9, 0.26]);
  for (const [pivotZ, dir] of [[-4.4, 1], [0.4, -1]]) {
    const leaf = new THREE.Group();
    leaf.position.set(WORLD_HALF, gy, pivotZ + dir * 0.16);
    for (const yy of [0.42, 0.92, 1.42]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 2.15), MAT.plank);
      bar.position.set(0, yy, dir * 1.08);
      leaf.add(bar);
    }
    const diag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 2.3), MAT.plankDark);
    diag.position.set(0, 0.92, dir * 1.08);
    diag.rotation.x = dir * 0.2;
    leaf.add(diag);
    for (const [yy, zz] of [[0.2, 0.12], [1.6, 0.12], [0.2, 2.0], [1.6, 2.0]]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.5, 0.09), MAT.plankDark);
      st.position.set(0, yy, dir * zz);
      leaf.add(st);
    }
    leaf.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
    scene.add(leaf);

  }
  // 向日葵（左边围栏一排 + 鸡舍旁两株）
  const flowersAt = [[-24.2, -1.0], [-23.6, 1.3], [-24.4, 3.6], [-23.8, 5.8], [-15.6, -5.4], [-14.9, 12.5]];
  for (const [fx, fz] of flowersAt) {
    const fy = groundHeight(fx, fz);
    deco.add('leaf', G.cyl8, fx, fy + 0.85, fz, null, [0.05, 1.7, 0.05]);
    deco.add('leaf2', G.box, fx + 0.16, fy + 0.95, fz, [0, 0, 0.6], [0.3, 0.03, 0.16]);
    deco.add('leaf2', G.box, fx - 0.16, fy + 1.15, fz, [0, 0, -0.6], [0.3, 0.03, 0.16]);
    deco.add('petal', G.cyl12, fx, fy + 1.74, fz, [0.15, 0, 0.1], [0.22, 0.06, 0.22]);
    deco.add('petalCore', G.cyl12, fx, fy + 1.77, fz, [0.15, 0, 0.1], [0.12, 0.05, 0.12]);
  }
  // 果园的树盘（深色土圈）：让几棵树读成"一园果树"而不是散树
  for (const [tx, tz] of [[-21, 12.5], [-18, 15.5], [-22, 18.5], [-24, 15.2], [-19.5, 19.5]]) {
    deco.add('soilDark', G.cyl12, tx, groundHeight(tx, tz) + 0.03, tz, null, [1.1, 0.04, 1.1]);
  }
  // 鸡舍门前的农具角：改成**自立式木架**（梯子搭在横梁上、水桶挂在横梁下、绳圈挂在木桩上）
  // ⚠ 原来这些件是"挂在鸡舍右墙"的写死坐标；鸡舍换成 精细模型后墙往里退了 1m 多，
  //   结果梯子/水桶/绳圈全悬在半空（用户截图报过）。自立架不依赖墙，换模型也不会再飘。
  {
    const ax = -12.05, az = -6.62;
    const gy = groundHeight(ax, az);
    const py = gy + 1.78;                    // 顶梁高度
    for (const dx of [-1.05, 1.05]) {
      const px = ax + dx, pg = groundHeight(px, az);
      deco.add('plankDark', G.box, px, (pg + py) / 2, az, null, [0.13, py - pg, 0.13]);
      deco.add('plankDark', G.box, px, pg + 0.06, az, null, [0.34, 0.12, 0.5]);   // 脚墩：贴地
    }
    deco.add('plank', G.box, ax, py, az, null, [2.28, 0.11, 0.12]);               // 顶梁
    deco.add('plank', G.box, ax, gy + 1.1, az, null, [2.2, 0.08, 0.09]);          // 中梁
    for (const s of [-1, 1]) {                                                    // 斜撑
      deco.add('plankDark', G.box, ax + s * 0.8, gy + 1.44, az, [0, 0, s * 0.62], [0.9, 0.07, 0.07]);
    }
    // 木梯：底端落地、上端搭在顶梁上（θ=0.3，梁顶再露出一截）
    {
      const th = 0.3, L = 2.2, lx = ax - 0.55;
      const bz = az + 1.78 * Math.tan(th);
      const cy = gy + Math.cos(th) * L / 2, cz = bz - Math.sin(th) * L / 2;
      for (const dx of [-0.24, 0.24]) {
        deco.add('plank', G.box, lx + dx, cy, cz, [-th, 0, 0], [0.07, L, 0.08]);
      }
      for (let i = 0; i < 6; i++) {
        const t = -0.85 + i * 0.34;
        // 横档宽 0.50：埋进两侧立柱（±0.24、厚 0.07 → 外侧面 ±0.275）且不顶到外侧面（0.58 会戳出 1.5cm）
        deco.add('plank', G.box, lx, cy + Math.cos(th) * t, cz - Math.sin(th) * t,
          [-th, 0, 0], [0.50, 0.05, 0.06]);
      }
    }
    // 水桶：钩子挂在顶梁下，桶沿正好顶住钩子
    {
      const bx = ax - 0.05;
      deco.add('metal', G.box, bx, py - 0.1, az + 0.02, null, [0.05, 0.14, 0.05]);
      deco.add('metal', G.cyl10, bx, py - 0.32, az + 0.02, null, [0.19, 0.32, 0.19]);
      deco.add('metal', G.cyl10, bx, py - 0.17, az + 0.02, null, [0.21, 0.04, 0.21]);
      deco.add('metal', G.box, bx, py - 0.2, az + 0.02, null, [0.03, 0.12, 0.03]);
    }
    // 绳圈：挂在横梁上的木桩上
    {
      const px = ax + 0.68;
      deco.add('plankDark', G.box, px, py - 0.12, az + 0.1, null, [0.07, 0.07, 0.24]);
      deco.add('plankDark', G.cyl12, px, py - 0.4, az + 0.14, [Math.PI / 2, 0, 0], [0.27, 0.06, 0.27]);
      deco.add('hayDark', G.cyl12, px, py - 0.4, az + 0.14, [Math.PI / 2, 0, 0], [0.19, 0.07, 0.19]);
      deco.add('hayDark', G.cyl12, px, py - 0.4, az + 0.14, [Math.PI / 2, 0, 0], [0.11, 0.08, 0.11]);
    }
    // 锄头：靠在东侧立柱上
    {
      const hx = ax + 1.17, hz = az + 0.18;
      deco.add('plankDark', G.box, hx, gy + 0.82, hz, [0, 0, 0.12], [0.06, 1.64, 0.06]);
      deco.add('metal', G.box, hx + 0.12, gy + 0.1, hz, [0, 0.35, 0], [0.26, 0.19, 0.05]);
    }
    // 架子底下的木箱
    {
      const cx2 = ax + 0.45, cz2 = az + 0.52;
      deco.add('plank', G.box, cx2, groundHeight(cx2, cz2) + 0.25, cz2, [0, 0.18, 0], [0.52, 0.5, 0.44]);
      deco.add('plankDark', G.box, cx2, groundHeight(cx2, cz2) + 0.5, cz2, [0, 0.18, 0], [0.56, 0.06, 0.48]);
    }
  }
  // 大树下的木长椅：⚠ 这里原来手绘过一把，但 buildObstacles() 里已有 'bench' 道具、
  //   buildProp 也会画（并且能被 精细模型替换）→ 两把椅子错开叠在一起（用户报"模型错位"）。
  //   现在只在 buildProp 里画一次。
  // 水井边：吊桶、小板凳、盘着的绳子
  {
    const wx = -2, wz = -18, wy = groundHeight(wx, wz);
    deco.add('metal', G.cyl8, wx + 1.45, wy + 0.18, wz + 0.2, null, [0.22, 0.3, 0.22]);
    deco.add('metal', G.cyl8, wx + 1.45, wy + 0.34, wz + 0.2, null, [0.24, 0.04, 0.24]);
    deco.add('plank', G.box, wx - 1.6, wy + 0.24, wz + 0.6, [0, 0.4, 0], [0.5, 0.08, 0.5]);
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
      deco.add('plankDark', G.box, wx - 1.6 + dx, wy + 0.1, wz + 0.6 + dz, null, [0.05, 0.24, 0.05]);
    }
    deco.add('hayDark', G.cyl12, wx - 1.0, wy + 0.06, wz - 1.2, null, [0.3, 0.06, 0.3]);
    deco.add('hayDark', G.cyl12, wx - 1.0, wy + 0.1, wz - 1.2, null, [0.2, 0.06, 0.2]);
  }
  // 岔路口的碎石场院（一大片踩实的院子）+ 踏脚石
  {
    const yard = new THREE.Mesh(G.planeFlat, new THREE.MeshLambertMaterial({
      map: yardTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    // 场院缩小并挪到出生点右后方：原来 12×8.2 正好铺在出生点镜头前，前景一片泥
    yard.position.set(6.4, groundHeight(6.4, 8.6) + 0.052, 8.6);
    yard.scale.set(8.8, 1, 6.4);
    yard.rotation.y = -0.2;
    yard.receiveShadow = true;
    scene.add(yard);
    for (let i = 0; i < 7; i++) {
      const sx = 3.4 + i * 0.95, sz = 6.2 + i * 0.55 + (i % 3) * 0.35;
      deco.add('rock', G.ico, sx, groundHeight(sx, sz) + 0.015, sz, [0, i, 0], [0.34, 0.07, 0.28]);
    }
  }
  // 岔路口的指路木牌（四块箭头板）：v1.4.4 给每块板加箭头涂装，不再是四块空白木板
  {
    const px = 9.4, pz = 7.6, py = groundHeight(px, pz);   // 挪离出生点镜头线（原来会在镜头右前方糊住视野）
    deco.add('plankDark', G.box, px, py + 1.1, pz, null, [0.15, 2.2, 0.15]);
    // ⚠ 板子要沿自己的朝向偏移 L/2+柱半径，内端才顶在柱子上（之前是随手摆的，全悬空）
    const boards = [[0.9, 1.92, 1.15], [-0.75, 1.56, 1.05], [2.55, 1.22, 1.0], [-2.35, 0.88, 0.95]];
    for (const [th, yy, len] of boards) {
      const dx = Math.cos(th) * (len / 2 + 0.075);
      const dz = -Math.sin(th) * (len / 2 + 0.075);
      // 板面切线 / 法线：箭头要贴在朝外那一面上
      const tx = Math.cos(th), tz = -Math.sin(th);
      const nx = Math.sin(th), nz = Math.cos(th);
      deco.add('plank', G.box, px + dx, py + yy, pz + dz, [0, th, 0], [len, 0.24, 0.05]);
      deco.add('metal', G.box, px + Math.cos(th) * 0.14, py + yy, pz - Math.sin(th) * 0.14, null, [0.04, 0.04, 0.04]);
      // 箭头涂装：一根横划 + 一个菱形箭头，远看就是一块方向牌
      deco.add('plankDark', G.box,
        px + dx + tx * len * 0.08 + nx * 0.032, py + yy, pz + dz + tz * len * 0.08 + nz * 0.032,
        [0, th, 0], [len * 0.42, 0.055, 0.014]);
      deco.add('plankDark', G.box,
        px + dx + tx * len * 0.34 + nx * 0.032, py + yy, pz + dz + tz * len * 0.34 + nz * 0.032,
        [0, th, Math.PI / 4], [0.075, 0.075, 0.014]);
    }
  }

  // 围栏边的灌木丛（低矮装饰，不参与碰撞）
  for (const [bx, bz, bs] of [[-24.2, -12.5, 0.55], [-23.4, -10.2, 0.42], [23.6, 6.4, 0.5],
    [24.2, 9.1, 0.38], [-9.5, 23.8, 0.48], [-6.8, 24.1, 0.36], [17.5, -23.6, 0.45], [20.4, -23.2, 0.34]]) {
    const by = groundHeight(bx, bz);
    deco.add('leaf', G.ico, bx, by + bs * 0.55, bz, [0, bx, 0], [bs, bs * 0.7, bs]);
    deco.add('leaf2', G.ico, bx + bs * 0.5, by + bs * 0.4, bz + bs * 0.3, [0, bz, 0], [bs * 0.65, bs * 0.5, bs * 0.65]);
  }
  // 秋天：菜园边几个南瓜（只在这个季节出现）
  if (SEASON === 'autumn') {
    for (const [px, pz, ps] of [[13.6, 11.4, 0.42], [14.5, 12.1, 0.34], [12.9, 12.4, 0.3], [20.6, 4.3, 0.38]]) {
      const py = groundHeight(px, pz);
      deco.add('pumpkin', G.ico, px, py + ps * 0.72, pz, [0, px, 0], [ps, ps * 0.78, ps]);
      deco.add('trunk', G.cyl8, px, py + ps * 1.42, pz, null, [0.04, 0.14, 0.04]);
    }
  }
  // 果园落果：树下一圈小苹果
  for (const [tx, tz] of [[-21, 12.5], [-18, 15.5], [-22, 18.5]]) {
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2, r = 0.7 + rand() * 1.7;
      const ax = tx + Math.cos(a) * r, az = tz + Math.sin(a) * r;
      deco.add('apple', G.ico, ax, groundHeight(ax, az) + 0.09, az, [0, rand() * 3, 0], [0.09, 0.08, 0.09]);
    }
  }
  // 菜园小件：浇水壶、菜篮、三块菜名木牌
  {
    const wx = 14.2, wz = 12.6, wy = groundHeight(wx, wz);
    deco.add('metal', G.cyl10, wx, wy + 0.2, wz, null, [0.2, 0.34, 0.2]);
    deco.add('metal', G.cyl8, wx + 0.3, wy + 0.3, wz, [0, 0, -0.9], [0.05, 0.34, 0.05]);
    deco.add('metal', G.box, wx - 0.24, wy + 0.34, wz, null, [0.16, 0.04, 0.04]);
    const bx = 15.4, bz = 12.8, by = groundHeight(bx, bz);
    deco.add('hay', G.cyl10, bx, by + 0.14, bz, null, [0.26, 0.26, 0.26]);
    deco.add('hayDark', G.cyl10, bx, by + 0.27, bz, null, [0.28, 0.05, 0.28]);
    for (let i = 0; i < 3; i++) {
      const sz = GARDEN.zs[i], sx = 13.9;
      const sy = groundHeight(sx, sz);
      deco.add('plankDark', G.box, sx, sy + 0.28, sz, null, [0.06, 0.56, 0.06]);
      deco.add('plank', G.box, sx, sy + 0.62, sz, [0, 0.5, 0], [0.5, 0.26, 0.05]);
    }
  }
  // 蜂箱边的花丛（有花才像蜂场）
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2, r = 1.6 + rand() * 2.4;
    const fx = 21.2 + Math.cos(a) * r, fz = -1.2 + Math.sin(a) * r;
    deco.add('petal', G.ico, fx, groundHeight(fx, fz) + 0.16, fz, [0, rand() * 3, 0], [0.06, 0.05, 0.06]);
    deco.add('leaf2', G.cyl8, fx, groundHeight(fx, fz) + 0.07, fz, null, [0.012, 0.14, 0.012]);
  }
  // 路边的小石子
  for (let i = 0; i < 14; i++) {
    const t = rand();
    const seg = Math.floor(t * (PATH_MAIN.length - 1));
    const [x1, z1] = PATH_MAIN[seg], [x2, z2] = PATH_MAIN[seg + 1];
    const k = (t * (PATH_MAIN.length - 1)) % 1;
    const px = x1 + (x2 - x1) * k + (rand() < 0.5 ? -1 : 1) * (1.35 + rand() * 0.5);
    const pz = z1 + (z2 - z1) * k + (rand() - 0.5) * 0.6;
    deco.add('rock', G.ico, px, groundHeight(px, pz) + 0.06, pz, [0, rand() * 3, 0], [0.14 + rand() * 0.1, 0.09, 0.12 + rand() * 0.08]);
  }
  // 饲料槽旁撒的谷物
  for (let i = 0; i < 30; i++) {
    const fx = 9 + (rand() * 2 - 1) * 1.7, fz = 11 + (rand() * 2 - 1) * 1.3;
    deco.add('wheat', G.box, fx, groundHeight(fx, fz) + 0.025, fz, [0, rand() * 3, 0], [0.1, 0.02, 0.07]);
  }
  // 主路边的三盏小灯柱：白天是木桩玻璃灯，黄昏灯罩自发光 + bloom 柔光
  const lampHeads = [];
  for (const [lx, lz, ry] of [[-6.6, -3.7, 0.5], [-2.8, -0.9, -0.4], [-3.8, -6.7, 0.9]]) {
    const ly = groundHeight(lx, lz);
    const ax = lx + Math.cos(ry) * 0.22, az = lz - Math.sin(ry) * 0.22;
    deco.add('plankDark', G.box, lx, ly + 0.95, lz, null, [0.1, 1.9, 0.1]);
    deco.add('plankDark', G.box, lx, ly + 0.05, lz, null, [0.3, 0.1, 0.3]);
    deco.add('plankDark', G.box, lx, ly + 1.92, lz, [0, ry, 0], [0.46, 0.07, 0.07]);
    deco.add('metal', G.box, ax, ly + 1.78, az, null, [0.24, 0.24, 0.24]);
    deco.add('lamp', G.box, ax, ly + 1.78, az, null, [0.17, 0.19, 0.17]);
    deco.add('plankDark', G.cone6, ax, ly + 1.94, az, null, [0.2, 0.11, 0.2]);
    lampHeads.push([ax, ly + 1.78, az]);
  }
  // 围栏外的邻居家：门前小路尽头的生活痕迹（房子本体是 精细模型，见 js/models.js 的 DECOR）
  {
    // 门口的木柴堆
    const wpX = 28.9, wpZ = -4.75, wpY = groundHeight(wpX, wpZ);
    for (const [dx, dy] of [[-0.46, 0.16], [0.46, 0.16], [0, 0.46], [-0.23, 0.76], [0.23, 0.76]]) {
      deco.add('trunk', G.cyl8, wpX + dx, wpY + dy, wpZ, [0, 0, Math.PI / 2], [0.16, 1.05, 0.16]);
    }
    deco.add('hay', G.box, wpX, wpY + 1.0, wpZ, null, [1.2, 0.06, 0.9]);
    // 门口的木桶与菜篮
    for (const [bx, bz] of [[33.0, -5.4], [33.5, -6.1]]) {
      const by = groundHeight(bx, bz);
      deco.add('plank', G.cyl10, bx, by + 0.42, bz, null, [0.32, 0.84, 0.32]);
      deco.add('metal', G.cyl10, bx, by + 0.18, bz, null, [0.34, 0.07, 0.34]);
      deco.add('metal', G.cyl10, bx, by + 0.68, bz, null, [0.34, 0.07, 0.34]);
    }
    // 路口的木灯柱（灯罩自己发光，夜里也看得见）
    {
      const lx = 28.6, lz = -6.3, ly = groundHeight(lx, lz);
      deco.add('plankDark', G.box, lx, ly + 1.15, lz, null, [0.12, 2.3, 0.12]);
      deco.add('plankDark', G.box, lx + 0.16, ly + 2.16, lz, null, [0.42, 0.08, 0.08]);
      deco.add('metal', G.box, lx + 0.32, ly + 2.0, lz, null, [0.26, 0.26, 0.26]);
      deco.add('lamp', G.box, lx + 0.32, ly + 2.0, lz, null, [0.19, 0.2, 0.19]);
      deco.add('plankDark', G.cone6, lx + 0.32, ly + 2.18, lz, null, [0.2, 0.12, 0.2]);
    }
    // 院子边的灌木与野花（用自己的固定种子，别动主 rand 序列——否则整片草花位置都会漂）
    const r2 = mulberry32(91);
    for (const [bx, bz, bs] of [[27.9, -8.6, 0.5], [34.2, -8.2, 0.44], [30.2, -12.6, 0.5]]) {
      const by = groundHeight(bx, bz);
      deco.add('leaf', G.ico, bx, by + bs * 0.55, bz, [0, bx, 0], [bs, bs * 0.7, bs]);
      deco.add('leaf2', G.ico, bx + bs * 0.5, by + bs * 0.42, bz + bs * 0.3, [0, bz, 0], [bs * 0.65, bs * 0.5, bs * 0.65]);
    }
    for (let i = 0; i < 10; i++) {
      const a = r2() * Math.PI * 2, r = 1.4 + r2() * 3.2;
      const fx = 29.4 + Math.cos(a) * r, fz = -5.4 + Math.sin(a) * r;
      deco.add('petal', G.ico, fx, groundHeight(fx, fz) + 0.14, fz, [0, r2() * 3, 0], [0.06, 0.05, 0.06]);
      deco.add('leaf2', G.cyl8, fx, groundHeight(fx, fz) + 0.07, fz, null, [0.012, 0.14, 0.012]);
    }
  }
  // 默认视角右中景：干草 + 木箱 + 木桶的一小簇（右侧不再是一片空草地）
  {
    const hx = 5.2, hz = -3.6, hy = groundHeight(hx, hz);
    deco.add('hay', G.cyl10, hx, hy + 0.34, hz, [0, hx, 0], [0.64, 0.68, 0.64]);
    deco.add('hayDark', G.cyl10, hx, hy + 0.72, hz, [0, hx, 0], [0.52, 0.18, 0.52]);
    const cx = 6.4, cz = -2.6, cy = groundHeight(cx, cz);
    deco.add('plank', G.box, cx, cy + 0.24, cz, [0, 0.4, 0], [0.58, 0.48, 0.52]);
    deco.add('plankDark', G.box, cx, cy + 0.49, cz, [0, 0.4, 0], [0.62, 0.06, 0.56]);
    const bx = 6.9, bz = -4.2, by = groundHeight(bx, bz);
    deco.add('plank', G.cyl10, bx, by + 0.38, bz, null, [0.28, 0.76, 0.28]);
    deco.add('metal', G.cyl10, bx, by + 0.14, bz, null, [0.3, 0.06, 0.3]);
    deco.add('metal', G.cyl10, bx, by + 0.6, bz, null, [0.3, 0.06, 0.3]);
    // 小推车（自建版）：斗 + 两把手 + 轮子
    const wx = 4.0, wz = -5.2, wy = groundHeight(wx, wz);
    deco.add('metal', G.box, wx, wy + 0.44, wz, [0, 0.35, 0], [0.86, 0.36, 0.54]);
    deco.add('plankDark', G.box, wx - 0.62, wy + 0.54, wz + 0.1, [0, 0.35, 0.3], [0.7, 0.06, 0.06]);
    deco.add('plankDark', G.cyl12, wx + 0.32, wy + 0.26, wz + 0.22, [Math.PI / 2, 0, 0], [0.26, 0.1, 0.26]);
  }

  // ---- 环境叙事道具：晾衣绳 / 池塘栈桥 / 果园木梯 / 门廊小物 / 菜园标牌 ----
  {
    // ① 晾衣绳：鸡舍与草料棚之间的两棵树桩 + 三条布
    const ax = -9.4, az = -4.2, bx = -5.6, bz = -3.4;
    const ay = groundHeight(ax, az), by = groundHeight(bx, bz);
    for (const [px, pz, py] of [[ax, az, ay], [bx, bz, by]]) {
      deco.add('plankDark', G.box, px, py + 0.75, pz, null, [0.09, 1.5, 0.09]);
      deco.add('plankDark', G.box, px, py + 1.52, pz, null, [0.24, 0.06, 0.06]);
    }
    for (let i = 1; i <= 8; i++) {
      const t = i / 9;
      const rx = ax + (bx - ax) * t;
      const rz = az + (bz - az) * t;
      const ry = ay + (by - ay) * t + 1.48 - Math.sin(t * Math.PI) * 0.12;
      deco.add('plankDark', G.box, rx, ry, rz, null, [0.02, 0.02, 0.02]);
    }
    const cloths = [[0.28, 'cloth'], [0.5, 'white'], [0.7, 'cloth2']];
    for (const [t, key] of cloths) {
      const cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
      const cy = ay + (by - ay) * t + 1.46 - Math.sin(t * Math.PI) * 0.12;
      deco.add(key, G.box, cx, cy - 0.22, cz, [0, 0.2, 0], [0.24, 0.42, 0.02]);
    }

    // ② 池塘栈桥：三块木板 + 两根入水桩（池边，避开小船与水车）
    const dx0 = 6.4, dz0 = -19.2;
    for (let i = 0; i < 3; i++) {
      const px = dx0 + i * 0.42;
      deco.add('plank', G.box, px, groundHeight(px, dz0) + 0.18, dz0 - i * 0.1, [0, 0.2, 0], [0.4, 0.05, 1.1]);
    }
    for (const [px, pz] of [[dx0 - 0.1, dz0 + 0.45], [dx0 + 1.2, dz0 - 0.35]]) {
      deco.add('plankDark', G.box, px, groundHeight(px, pz) + 0.05, pz, null, [0.08, 0.5, 0.08]);
    }
    deco.add('metal', G.cyl8, dx0 + 0.2, groundHeight(dx0, dz0) + 0.2, dz0 + 0.5, null, [0.14, 0.22, 0.14]);

    // ③ 果园木梯 + 果篮（斜靠在果树边）
    // ⚠ 梯级以前按「离地高度」反算 x，但基准点少减了半根梯梁（1.05 m）→ 每根梯级整体偏出
    //   约 0.4 m，看着像梯级掉下来悬在半空（用户截图报过）。现在梯梁和梯级共用同一套
    //   局部轴（底端 B + 斜靠方向 u），谁也不用自己算偏移，永远咬在梯梁上。
    // ⚠ 1.6.0 把苹果树换成 Polyfork GLB 后树冠变小/抬高（东南这一侧叶团 y≈2.1–3.3、半径 0.68–0.99）：
    //   旧参数（TOP_R=0.95 / LEN=2.35）顶在 y=2.09，离最近叶子还有 0.3m，又被截图报「梯子虚接」。
    //   现在按实测树冠重算：顶端 r=0.80 / y≈2.62 插进叶团（最近叶片 ≈0.14m），LEN=2.95、9 根梯级；
    //   梯级宽 0.60（梯梁在 ±0.28、厚 0.08，外侧面 ±0.32）→ 两端埋进梯梁 6cm、离外侧面退 2cm，
    //   不再和梯梁外侧面共面（共面会 z-fighting，露出浅色端面，看着像横档戳穿梯梁）。
    {
      const TREE_X = -17.93, TREE_Z = 15.52;   // 这棵苹果树 GLB 的包围盒中心（实测；模型由 models.js 居中摆位）
      const LEAN = 0.46;                       // 斜靠角 26°
      const LEN = 2.95;                        // 梯梁长度
      const TOP_R = 0.80;                      // 顶端离树心的水平距离（落在叶团 0.68–0.99 的中段）
      const HX = -0.548, HZ = -0.836;          // 斜靠的水平方向（与默认机位同向：镜头在北，看到的是梯面）
      const foot = TOP_R + Math.sin(LEAN) * LEN;
      const baseX = TREE_X - HX * foot, baseZ = TREE_Z - HZ * foot;   // 底端落点
      const baseY = groundHeight(baseX, baseZ) - 0.02;                // 脚踩实一点，别悬空
      const px = HZ, pz = -HX;                 // 梯宽方向：水平、垂直于斜靠方向
      const ux = HX * Math.sin(LEAN), uz = HZ * Math.sin(LEAN), uy = Math.cos(LEAN);
      // 三根局部轴直接拼旋转矩阵（Y = 沿梯梁、Z = 梯宽、X = 梯面法线），再取 XYZ 欧拉角 ——
      // 不能用"绕梯宽轴转 LEAN"：那只会把梯级一起转歪（梯级看着又像脱开了）。
      const rot = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
        new THREE.Vector3(uy * pz, uz * px - ux * pz, -uy * px),   // X = Y × Z
        new THREE.Vector3(ux, uy, uz),                             // Y = 沿梯梁
        new THREE.Vector3(px, 0, pz)), 'XYZ');                     // Z = 梯宽
      const r = [rot.x, rot.y, rot.z];
      orchardLadderTip = [baseX + ux * LEN, baseY + uy * LEN, baseZ + uz * LEN];
      for (const s of [-0.28, 0.28]) {         // 两根梯梁：沿梯宽方向分开
        deco.add('plank', G.box, baseX + ux * LEN / 2 + px * s, baseY + uy * LEN / 2,
          baseZ + uz * LEN / 2 + pz * s, r, [0.08, LEN, 0.08]);
      }
      for (let i = 0; i < 9; i++) {            // 九根梯级：沿梯梁等距，两端各留 ~0.25
        const d = 0.25 + i * 0.3;              // d 是沿梯梁走过的距离，不是离地高度
        deco.add('plank', G.box, baseX + ux * d, baseY + uy * d, baseZ + uz * d, r, [0.07, 0.05, 0.60]);
      }
    }
    const bx2 = -16.1, bz2 = 16.2, by2 = groundHeight(bx2, bz2);
    deco.add('hay', G.cyl10, bx2, by2 + 0.2, bz2, null, [0.3, 0.18, 0.3]);
    deco.add('hayDark', G.cyl10, bx2, by2 + 0.36, bz2, null, [0.32, 0.04, 0.32]);
    for (const [ox, oz] of [[-0.08, 0.04], [0.1, 0.02], [0.02, 0.14]]) {
      deco.add('apple', G.ico, bx2 + ox, by2 + 0.3, bz2 + oz, [0, ox * 7, 0], [0.07, 0.06, 0.07]);
    }

    // ④ 门廊小物：矮凳 + 木桶 + 一双雨靴（鸡舍东侧，靠近坡道）
    const px0 = -7.6, pz0 = -10.6, py0 = groundHeight(px0, pz0);
    deco.add('plank', G.box, px0, py0 + 0.22, pz0, [0, 0.5, 0], [0.7, 0.07, 0.34]);
    for (const t of [-0.24, 0.24]) {
      deco.add('plankDark', G.box, px0 + Math.cos(0.5) * t, py0 + 0.1, pz0 - Math.sin(0.5) * t, [0, 0.5, 0], [0.07, 0.22, 0.28]);
    }
    deco.add('metal', G.cyl10, px0 + 0.9, py0 + 0.18, pz0 + 0.4, null, [0.17, 0.3, 0.17]);
    for (const dx of [-0.16, 0.16]) {
      const bx3 = px0 - 0.55 + dx, bz3 = pz0 + 0.5, by3 = groundHeight(bx3, bz3);
      deco.add('coopDoor', G.box, bx3, by3 + 0.12, bz3, [0, dx * 2, 0], [0.12, 0.24, 0.2]);
      deco.add('coopDoor', G.box, bx3, by3 + 0.26, bz3, [0, dx * 2, 0], [0.13, 0.06, 0.22]);
    }

    // ⑤ 菜园标牌 + 种子袋（菜畦南侧）
    for (let i = 0; i < 3; i++) {
      const sx = 13.4 + i * 0.9, sz = 12.0 - i * 0.5, sy = groundHeight(sx, sz);
      deco.add('plankDark', G.box, sx, sy + 0.28, sz, [0, -0.4, 0], [0.05, 0.56, 0.05]);
      deco.add('plank', G.box, sx, sy + 0.52, sz, [0, -0.4, 0], [0.3, 0.2, 0.04]);
      // 一道深色「字迹」：三块菜名木牌不再是空白木板
      deco.add('crop', G.box, sx + Math.sin(-0.4) * 0.026, sy + 0.52, sz + Math.cos(-0.4) * 0.026, [0, -0.4, 0], [0.2, 0.022, 0.01]);
    }
    for (const [sx, sz] of [[13.0, 11.2], [11.9, 11.6]]) {
      const sy = groundHeight(sx, sz);
      deco.add('cloth', G.box, sx, sy + 0.12, sz, [0, 0.6, 0], [0.26, 0.22, 0.2]);
      deco.add('cloth2', G.box, sx, sy + 0.23, sz, [0, 0.6, 0], [0.28, 0.04, 0.22]);
    }
  }

  // 出生点前景小景：石头 + 一丛灌木（之前那段矮栅横在路中间像随机摆件，去掉）
  {
    deco.add('rock', G.ico, 3.3, groundHeight(3.3, 2.3) + 0.08, 2.3, [0, 0.6, 0], [0.3, 0.15, 0.24]);
    deco.add('rock', G.ico, 3.9, groundHeight(3.9, 2.9) + 0.05, 2.9, [0, 1.8, 0], [0.18, 0.1, 0.16]);
    const lx = -5.0, lz = 3.4, ly = groundHeight(lx, lz);
    deco.add('leaf', G.ico, lx, ly + 0.32, lz, [0, lx, 0], [0.55, 0.4, 0.55]);
    deco.add('leaf2', G.ico, lx + 0.26, ly + 0.22, lz + 0.18, [0, lz, 0], [0.36, 0.28, 0.36]);
  }

  // 冬天：菜畦盖雪 / 草垛 / 雪人 / 雪堆（用独立种子，别动主 rand 序列）
  if (SEASON === 'winter') buildWinterExtra(deco, mulberry32(303), lite);
  // 圣诞档（冬季 + 档期 / ?xmas=1）：圣诞树 + 灯柱彩灯串（纯程序化，并入 Deco 与一个顶点色灯泡网格）
  const xmasFx = XMAS ? buildXmas(scene, deco, lampHeads, lampFx, { lite }) : null;
  const decoMeshes = deco.build(scene);
  // 冬天：给自建道具的朝上面攒雪（GLB 精细模型的雪由 js/models.js 收尾时补上）
  if (SEASON === 'winter') {
    for (const m of decoMeshes) if (SNOW_KEYS.has(m.userData.matKey)) collectSnowMesh(m);
  }

  // ---- 围栏外的田块：视觉上把"农场"推到栅栏外一圈（避开山丘，不参与碰撞） ----
  {
    const fields = [];
    const fieldGeo = G.planeFlat.clone();
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2 + 0.35;
      const dist = 33 + rand() * 6;
      const fx = Math.cos(ang) * dist, fz = Math.sin(ang) * dist;
      const w = 16 + rand() * 8, d = 11 + rand() * 6;
      const clear = hillSpots.every((h) => Math.hypot(h.x - fx, h.z - fz) > h.r + Math.max(w, d) * 0.45);
      if (!clear) continue;
      fields.push({
        geo: fieldGeo,
        pos: [fx, 0.03, fz],
        rot: [0, -ang + Math.PI / 2, 0],
        scale: [w, 1, d],
      });
    }
    if (fields.length) {
      const mesh = new THREE.Mesh(mergeGeos(fields), new THREE.MeshLambertMaterial({
        map: fieldTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      mesh.receiveShadow = false;
      scene.add(mesh);
    }
    fieldGeo.dispose();
  }

  // ---- 作物 / 草 / 花 / 远景 ----
  buildCrops(scene, rand);
  buildGrassAndFlowers(scene, rand, boxObstacles, XMAS ? [{ x: XMAS_TREE.x, z: XMAS_TREE.z, r: 2.15 }] : []);
  buildSpringBloom(scene, rand);
  buildLeaves(scene, rand);
  buildGroundDetails(scene);
  const clouds = buildClouds(scene, rand);
  const far = buildFar(scene, rand, hillSurface);

  // 池塘水面波纹：一张缓慢滚动的水纹贴图（冬天结冰就不画）
  let pondRipple = null;
  if (SEASON !== 'winter') {
    const rc = document.createElement('canvas');
    rc.width = rc.height = 256;
    const rg = rc.getContext('2d');
    for (let i = 0; i < 7; i++) {
      rg.strokeStyle = `rgba(255,255,255,${(0.22 - i * 0.025).toFixed(3)})`;
      rg.lineWidth = 2.2 - i * 0.2;
      rg.beginPath();
      rg.ellipse(128 + (i % 2 ? 18 : -14), 128 + (i % 3 ? -10 : 16), 18 + i * 15, 10 + i * 9, i * 0.4, 0, 6.29);
      rg.stroke();
    }
    const rtex = new THREE.CanvasTexture(rc);
    rtex.wrapS = rtex.wrapT = THREE.RepeatWrapping;
    rtex.repeat.set(2.4, 2.4);
    rtex.colorSpace = THREE.SRGBColorSpace;
    pondRipple = new THREE.Mesh(G.planeFlat, new THREE.MeshBasicMaterial({
      map: rtex, transparent: true, opacity: 0.3, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    pondRipple.position.set(10, groundHeight(10, -21) + 0.155, -21);
    pondRipple.scale.set(6.2, 1, 6.2);
    pondRipple.rotation.y = 0.3;
    pondRipple.renderOrder = 4;
    scene.add(pondRipple);
  }

  // 季节粒子：冬天飘雪 / 春天花瓣 / 秋天落叶（calm 或 lite 时不建）
  const weather = createWeather(scene, { season: SEASON, calm, lite });

  // 夏天的黄昏：草丛里的萤火虫（只有 dusk + summer 可见，给夏夜一个标志）
  const fireflies = (() => {
    if (SEASON !== 'summer' || calm || lite) return null;
    const n = innerWidth < 760 ? 16 : 26;
    const pos = new Float32Array(n * 3);
    const baseY = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (rand() * 2 - 1) * (WORLD_HALF - 6);
      const z = (rand() * 2 - 1) * (WORLD_HALF - 6);
      baseY[i] = groundHeight(x, z) + 0.5 + rand() * 1.1;
      pos[i * 3] = x;
      pos[i * 3 + 1] = baseY[i];
      pos[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff0a0, size: 0.22, map: radialTexture(), transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    scene.add(pts);
    return { pts, geo, mat, baseY, ph: Array.from({ length: n }, () => rand() * 6.28), t: 0 };
  })();

  // 池塘里的水车：木架 + 轮子（轮子单独转）
  const spinners = [];   // 精细模型里能转的部件（水车轮）
  const wheelGroup = new THREE.Group();
  {
    const wx = 10, wz = -18.6, wr = 1.25;
    const base = groundHeight(wx, wz);
    // 岸边支架（北侧）
    const frame = new Deco();
    frame.add('plankDark', G.box, wx - 0.8, base + 1.0, wz + 1.55, null, [0.12, 2.0, 0.12]);
    frame.add('plankDark', G.box, wx + 0.8, base + 1.0, wz + 1.55, null, [0.12, 2.0, 0.12]);
    frame.add('plankDark', G.box, wx, base + 1.95, wz + 1.55, null, [1.75, 0.11, 0.11]);
    // 轴：从轮毂穿到岸边支架、末端埋在轴承块里（之前轴头停在半空）
    frame.add('trunk', G.cyl8, wx, base + 1.05, wz + 0.80, [Math.PI / 2, 0, 0], [0.11, 1.80, 0.11]);
    frame.add('plankDark', G.box, wx, base + 1.05, wz + 1.55, null, [0.42, 0.42, 0.26]);
    frame.add('metal', G.cyl12, wx, base + 1.05, wz + 1.72, [Math.PI / 2, 0, 0], [0.16, 0.1, 0.16]);
    const frameMeshes = frame.build(scene);
    // 轮子：轮毂 + 8 根辐条 + 8 块桨板
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.18, 8), MAT.plankDark);
    hub.rotation.x = Math.PI / 2;
    wheelGroup.add(hub);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.07, wr * 2 - 0.08, 0.07), MAT.plank);
      spoke.position.set(Math.sin(a) * wr * 0.5, Math.cos(a) * wr * 0.5, 0);
      spoke.rotation.z = -a;
      wheelGroup.add(spoke);
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.11), MAT.plankDark);
      paddle.position.set(Math.sin(a) * wr, Math.cos(a) * wr, 0);
      paddle.rotation.z = -a;
      wheelGroup.add(paddle);
    }
    wheelGroup.position.set(wx, base + 1.05, wz);   // 轮心压低：下缘桨板能碰到水面
    wheelGroup.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
    scene.add(wheelGroup);
    // 水车整体也可以被 精细模型替换（连木架一起藏）
    const wheelMeshes = [...frameMeshes, wheelGroup];
    for (const m of wheelMeshes) m.visible = false;      // 同上：等 精细水车模型
    swappable.set('waterwheel', { meshes: wheelMeshes, o: { x: wx, z: wz } });
  }

  // 天上的鸟：四只低模小鸟绕场盘旋（身体 + 两片会扇的翅膀 + 尾羽）
  // ⚠ 原来是两片 0.5m 的扁片拼成 V 形剪影、贴图一样不扇动，远看像一只奇怪的虫子（用户报过）
  const birds = [];
  {
    const bodyGeo = mergeGeos([
      { geo: new THREE.IcosahedronGeometry(1, 0), pos: [0, 0, 0], scale: [0.1, 0.09, 0.26] },
      { geo: new THREE.IcosahedronGeometry(1, 0), pos: [0, 0.04, 0.25], scale: [0.07, 0.07, 0.08] },
      { geo: new THREE.ConeGeometry(0.035, 0.13, 4), pos: [0, 0.03, 0.35], rot: [Math.PI / 2, 0, 0] },
      { geo: new THREE.BoxGeometry(0.14, 0.02, 0.2), pos: [0, 0.01, -0.33] },
    ]);
    const wingGeo = new THREE.BoxGeometry(0.58, 0.03, 0.22).translate(0.29, 0, 0);
    const birdMat = new THREE.MeshLambertMaterial({ color: 0x2f3a30 });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      const wl = new THREE.Mesh(wingGeo, birdMat);
      const wr = new THREE.Mesh(wingGeo, birdMat);
      wl.position.set(0.07, 0.03, 0.02);
      wr.position.set(-0.07, 0.03, 0.02);
      wr.rotation.y = Math.PI;
      for (const m of [body, wl, wr]) m.castShadow = false;
      g.add(body, wl, wr);
      g.scale.setScalar(1.15 + i * 0.06);
      scene.add(g);
      birds.push({
        g, wl, wr, r: 14 + i * 3.6, y: 8.6 + i * 1.9, a: i * 1.7, sp: 0.1 + i * 0.018, ph: i * 2.3,
      });
    }
  }

  // 光照预设切换（main.js 用 ?light=dusk 或按 L 调）。
  // 两档之间做 1.2s 插值（首帧与 calm 直接到位）：按 L 不再「啪」地瞬切。
  const LIGHT_TWEEN = 1.2;
  const lightState = (mode) => {
    const p = LIGHT[mode] || LIGHT.day;
    const tint = mode === 'day' ? SEASON_TINT[SEASON] : (SEASON_DUSK_TINT[SEASON] || null);
    const skyHex = tint ? tint.sky : [p.top, p.mid, p.bot];
    return {
      top: new THREE.Color(skyHex[0]), mid: new THREE.Color(skyHex[1]), bot: new THREE.Color(skyHex[2]),
      fog: new THREE.Color(tint ? tint.fog : p.fog).multiplyScalar(0.93),
      sun: new THREE.Color(tint ? tint.sun : p.sun), sunI: tint ? tint.sunI : p.sunI,
      sunPos: new THREE.Vector3(p.sunPos[0], p.sunPos[1], p.sunPos[2]),
      hemiSky: new THREE.Color(tint ? tint.hemiSky : p.hemiSky),
      hemiGround: new THREE.Color(tint ? tint.hemiGround : p.hemiGround), hemiI: p.hemiI,
      fill: new THREE.Color(p.fill || 0xa8c8ff), fillI: p.fillI == null ? 0.25 : p.fillI,
      fillPos: new THREE.Vector3(...(p.fillPos || [-18, 14, -16])),
      ground: new THREE.Color(tint && tint.ground != null ? tint.ground : p.ground),
      shadowI: p.shadowInt,
      glow: new THREE.Color(tint ? tint.glow : p.glow), glowOpacity: p.glowOpacity, glowSize: p.glowSize,
      lampI: p.lampI == null ? 0.85 : p.lampI,
      lampGlow: p.lampGlow == null ? 0 : p.lampGlow,
      cloud: new THREE.Color(mode === 'day' ? (tint ? 0xffffff : p.cloud) : p.cloud),
      fireflies: mode === 'dusk' && SEASON === 'summer',
    };
  };
  const copyLight = (dst, src) => {
    dst.top.copy(src.top); dst.mid.copy(src.mid); dst.bot.copy(src.bot);
    dst.fog.copy(src.fog); dst.sun.copy(src.sun); dst.sunI = src.sunI; dst.sunPos.copy(src.sunPos);
    dst.hemiSky.copy(src.hemiSky); dst.hemiGround.copy(src.hemiGround); dst.hemiI = src.hemiI;
    dst.fill.copy(src.fill); dst.fillI = src.fillI; dst.fillPos.copy(src.fillPos);
    dst.ground.copy(src.ground); dst.shadowI = src.shadowI;
    dst.glow.copy(src.glow); dst.glowOpacity = src.glowOpacity; dst.glowSize = src.glowSize;
    dst.lampI = src.lampI; dst.lampGlow = src.lampGlow;
    dst.cloud.copy(src.cloud); dst.fireflies = src.fireflies;
  };
  const mixLight = (out, a, b, k) => {
    out.top.copy(a.top).lerp(b.top, k); out.mid.copy(a.mid).lerp(b.mid, k); out.bot.copy(a.bot).lerp(b.bot, k);
    out.fog.copy(a.fog).lerp(b.fog, k); out.sun.copy(a.sun).lerp(b.sun, k);
    out.sunI = a.sunI + (b.sunI - a.sunI) * k;
    out.sunPos.copy(a.sunPos).lerp(b.sunPos, k);
    out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, k); out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, k);
    out.hemiI = a.hemiI + (b.hemiI - a.hemiI) * k;
    out.fill.copy(a.fill).lerp(b.fill, k);
    out.fillI = a.fillI + (b.fillI - a.fillI) * k;
    out.fillPos.copy(a.fillPos).lerp(b.fillPos, k);
    out.ground.copy(a.ground).lerp(b.ground, k);
    out.shadowI = a.shadowI + (b.shadowI - a.shadowI) * k;
    out.glow.copy(a.glow).lerp(b.glow, k);
    out.glowOpacity = a.glowOpacity + (b.glowOpacity - a.glowOpacity) * k;
    out.glowSize = a.glowSize + (b.glowSize - a.glowSize) * k;
    out.lampI = a.lampI + (b.lampI - a.lampI) * k;
    out.lampGlow = a.lampGlow + (b.lampGlow - a.lampGlow) * k;
    out.cloud.copy(a.cloud).lerp(b.cloud, k);
    out.fireflies = b.fireflies;
  };
  const _sd = new THREE.Vector3();
  const applyLight = (s) => {
    sky.userData.paint(s.top.getHex(), s.bot.getHex(), s.mid.getHex(), _sd.copy(s.sunPos).normalize());
    scene.fog.color.copy(s.fog);
    scene.background.copy(s.bot);
    sun.color.copy(s.sun);
    sun.intensity = s.sunI;
    sun.position.copy(s.sunPos);
    hemi.color.copy(s.hemiSky);
    hemi.groundColor.copy(s.hemiGround);
    hemi.intensity = s.hemiI;
    fill.color.copy(s.fill);
    fill.intensity = s.fillI;
    fill.position.copy(s.fillPos);
    ground.material.color.copy(s.ground);
    if ('intensity' in sun.shadow) sun.shadow.intensity = s.shadowI;
    // 太阳光晕：跟着太阳方向摆到天穹上，黄昏更大更暖
    const glow = sky.userData.glow;
    if (glow) {
      glow.position.copy(s.sunPos).normalize().multiplyScalar(150);
      glow.material.color.copy(s.glow);
      glow.material.opacity = s.glowOpacity;
      glow.scale.setScalar(s.glowSize);
    }
    // 云染色：低模云共用 MAT.cloud，直接改共享材质（黄昏偏暖、白天保持白）
    MAT.cloud.color.copy(s.cloud);
    // 灯罩自发光：黄昏提亮（HDR，交给 bloom 晕开)，白天只是普通玻璃灯
    MAT.lamp.emissiveIntensity = s.lampI;
    if (lampFx.spMat) lampFx.spMat.opacity = s.lampGlow;
    if (lampFx.poolMat) lampFx.poolMat.opacity = s.lampGlow * 0.5;
    if (lampFx.xmasPoolMat) lampFx.xmasPoolMat.opacity = s.lampGlow * 0.5;
    if (lampFx.xmasStarGlowMat) lampFx.xmasStarGlowMat.opacity = 0.42 + s.lampGlow * 0.2;
    if (fireflies) fireflies.pts.visible = s.fireflies;
  };
  const litFrom = lightState('day');
  const litTo = lightState('day');
  const litCur = lightState('day');
  let litT = 1;
  const setLighting = (mode, instant = false) => {
    copyLight(litFrom, litCur);
    copyLight(litTo, lightState(mode === 'dusk' ? 'dusk' : 'day'));
    if (instant || calm) {
      copyLight(litCur, litTo);
      litT = 1;
      applyLight(litCur);
    } else {
      litT = 0;
    }
  };
  setLighting('day', true);

  // 蝴蝶：菜园/花丛上方几只小方块，慢慢飘 + 扇翅膀
  const butterflies = [];
  {
    const wing = new THREE.PlaneGeometry(0.13, 0.1);
    const cols = [0xfff2b0, 0xffc9de, 0xffd27a, 0xd7c4ff, 0xfff2b0];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(wing, new THREE.MeshBasicMaterial({
        color: cols[i % cols.length], side: THREE.DoubleSide, transparent: true, opacity: 0.95,
      }));
      m.castShadow = false;
      scene.add(m);
      butterflies.push({
        mesh: m, cx: 14.5 + rand() * 7, cz: 4 + rand() * 8,
        ph: rand() * 6.28, sp: 0.5 + rand() * 0.6, r: 1.0 + rand() * 1.8, h: 0.75 + rand() * 0.7,
      });
    }
  }

  // 池塘里的两只野鸭（慢慢绕圈 + 上下浮动）
  const ducks = [];
  {
    // 一只白鸭、一只绿头野鸭：颜色分开才读得出是"鸭"
    // v1.4 重绘：圆润低模鸭（球体躯干 + 颈 + 头 + 扁喙 + 翘尾 + 小翅膀 + 眼睛）
    const mkDuck = (bodyMat, headMat) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 11, 8), bodyMat);
      body.scale.set(1, 0.6, 1.35);
      const chest = new THREE.Mesh(new THREE.SphereGeometry(0.22, 9, 7), bodyMat);
      chest.position.set(0, 0.02, 0.16);
      chest.scale.set(0.9, 0.7, 0.9);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.26, 7), headMat);
      neck.position.set(0, 0.24, 0.26);
      neck.rotation.x = 0.3;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), headMat);
      head.position.set(0, 0.4, 0.33);
      head.scale.set(1, 0.95, 1.1);
      const bill = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 6), MAT.petal);
      bill.rotation.x = Math.PI / 2;
      bill.scale.set(1, 1, 0.45);
      bill.position.set(0, 0.37, 0.5);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 5), bodyMat);
      tail.position.set(0, 0.14, -0.42);
      tail.rotation.x = -1.9;
      tail.scale.set(1, 1, 0.6);
      const eyeGeo = new THREE.SphereGeometry(0.024, 6, 5);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
      const wings = [];
      for (const sx of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bodyMat);
        wing.position.set(sx * 0.2, 0.06, -0.02);
        wing.scale.set(0.32, 0.62, 1.05);
        wings.push(wing);
        const eye = new THREE.Mesh(eyeGeo, eyeMat);
        eye.position.set(sx * 0.075, 0.44, 0.42);
        g.add(eye);
      }
      g.add(body, chest, neck, head, bill, tail, ...wings);
      g.scale.setScalar(1.45);
      g.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
      return g;
    };
    const duckCfg = [[MAT.white, MAT.white], [MAT.duckBrown, MAT.duckGreen]];
    for (let i = 0; i < 2; i++) {
      const g = mkDuck(duckCfg[i][0], duckCfg[i][1]);
      scene.add(g);
      // ⚠ 绕圈中心/半径要避开小船（x 10.6~14）与栈桥：原来 r=1.5/2.3 绕 (10,-21)，
      //   会从小船的船尾穿过去（用户报过"鸭子在旋转的时候会穿模"）
      ducks.push({ g, r: 0.9 + i * 0.5, a: i * 2.4, sp: 0.16 + i * 0.06, ph: i * 1.7 });
    }
  }

  // 灯罩光晕 / 地面暖光池（只靠附加混合贴片，不增加动态点光源开销；黄昏由 applyLight 淡入）
  {
    const glowTex = radialTexture('rgba(255,228,170,1)', 'rgba(255,150,70,0)');
    const spots = lampHeads.concat([[28.92, groundHeight(28.6, -6.3) + 2.0, -6.3]]);
    const spMat = new THREE.SpriteMaterial({
      map: glowTex, color: 0xffb870, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0, fog: false, toneMapped: false,
    });
    const poolItems = [];
    for (const [hx, hy, hz] of spots) {
      const sp = new THREE.Sprite(spMat);
      sp.position.set(hx, hy, hz);
      sp.scale.set(1.45, 1.45, 1);
      sp.renderOrder = 4;
      scene.add(sp);
      poolItems.push({ geo: new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2), pos: [hx, groundHeight(hx, hz) + 0.055, hz] });
    }
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xff9a4a, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0, fog: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    const pool = new THREE.Mesh(mergeGeos(poolItems), poolMat);
    pool.renderOrder = 4;
    scene.add(pool);
    lampFx.spMat = spMat;
    lampFx.poolMat = poolMat;
  }

  // 自建道具的雪层：所有道具都摆完了再合并（冬天只多 1 次 draw call）
  if (SEASON === 'winter') flushSnowCaps(scene);

  const swayers = [];      // 会随风轻摆的精细植物（models.js 注册；每根各自相位与幅度）
  let tt = 0;

  // 炊烟 / 吊锅蒸汽：两个发射点、共 16 个软贴片 Sprite（纯装饰；calm/lite 不建）
  const puffs = [];
  if (!lite && !calm) {
    const pc = document.createElement('canvas');
    pc.width = pc.height = 64;
    const sg = pc.getContext('2d');
    const grd = sg.createRadialGradient(32, 32, 3, 32, 32, 30);
    grd.addColorStop(0, 'rgba(255,255,255,0.92)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.42)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    sg.fillStyle = grd;
    sg.fillRect(0, 0, 64, 64);
    const ptex = new THREE.CanvasTexture(pc);
    ptex.colorSpace = THREE.SRGBColorSpace;
    const mkEmitter = (x, y, z, { n, life, rise, size, opacity, color, drift }) => {
      for (let i = 0; i < n; i++) {
        const mat = new THREE.SpriteMaterial({
          map: ptex, color, transparent: true, opacity: 0, depthWrite: false,
          fog: false, toneMapped: false,
        });
        const sp = new THREE.Sprite(mat);
        sp.renderOrder = 4;
        scene.add(sp);
        puffs.push({ sp, mat, x, y, z, phase: i / n, life, rise, size, opacity, drift, seed: i * 1.73 });
      }
    };
    // 邻居农舍烟囱：gabled-farmhouse @ (31,-9) yaw 3.83 scale .85，烟囱局部坐标 (-1.15, 6.23, 0)
    {
      const ry = 3.83, rs = 0.85, lx = -1.15 * rs;
      const dx = lx * Math.cos(ry), dz = -lx * Math.sin(ry);
      mkEmitter(31 + dx, groundHeight(31, -9) + 6.2 * rs, -9 + dz,
        { n: 9, life: 7.5, rise: 3.2, size: 0.8, opacity: 0.46, color: 0xe4e0d8, drift: 0.35 });
    }
    // 鸡舍旁吊锅煮饲料的白汽（DECOR: cauldron-on-coals @ -14.6,-6.6）
    mkEmitter(-14.6, groundHeight(-14.6, -6.6) + 1.45, -6.6,
      { n: 7, life: 3.4, rise: 1.2, size: 0.36, opacity: 0.44, color: 0xf4f3ef, drift: 0.18 });
  }
  const update = (dt) => {
    // 光照在 day/dusk 之间插值（setLighting 开了过渡时才走）
    if (litT < 1) {
      litT = Math.min(1, litT + dt / LIGHT_TWEEN);
      const k = litT * litT * (3 - 2 * litT);
      mixLight(litCur, litFrom, litTo, k);
      applyLight(litCur);
    }
    // 减弱动态效果：鸭子/蝴蝶/鸟/云/风车水车全部停住（玩家、鸡、相机的动作不归这里，
    // 照旧）。风车停转时叶片停在初始角度，不会出现半截旋转。
    if (calm) return;
    tt += dt;
    if (pondRipple) {
      const rt = pondRipple.material.map;
      rt.offset.x = (rt.offset.x + dt * 0.006) % 1;
      rt.offset.y = (rt.offset.y + dt * 0.011) % 1;
    }
    WIND.value += dt;                    // 风吹草动的时间轴（calm 时不推进）
    weather?.update(dt);                 // 雪 / 花瓣 / 落叶（calm/lite 时是 null）
    // 圣诞彩灯：灯泡逐颗轻闪（改顶点色区间的浮点数组，不重传整块 buffer 以外的任何东西）、树顶星呼吸
    if (xmasFx && xmasFx.bulbs) {
      xmasFx.t += dt;
      const b = xmasFx.bulbs;
      const arr = b.arr;
      const t = xmasFx.t;
      // 黄昏提亮（lampGlow 0→0.86）：HDR 越过 bloom 阈值晕开；白天保持饱和色、不洗白
      const boost = 1 + litCur.lampGlow * 1.7;
      for (let k = 0; k < b.ranges.length; k++) {
        const r = b.ranges[k];
        const c = XMAS_BULB_COLORS[r.ci];
        const f = boost * (0.62 + 0.38 * Math.sin(t * r.sp + r.ph));
        const rr = c[0] * f, gg = c[1] * f, bb = c[2] * f;
        const end = (r.start + r.n) * 3;
        for (let i = r.start * 3; i < end; i += 3) { arr[i] = rr; arr[i + 1] = gg; arr[i + 2] = bb; }
      }
      b.geo.attributes.color.needsUpdate = true;
      if (lampFx.xmasStar) {
        const f = (1 + litCur.lampGlow * 0.22) * (0.86 + 0.14 * Math.sin(t * 1.35));
        MAT.xmasStar.color.setRGB(2.4 * f, 1.65 * f, 0.5 * f);
      }
    }
    if (fireflies && fireflies.pts.visible) {
      fireflies.t += dt;
      const arr = fireflies.geo.attributes.position.array;
      for (let i = 0; i < fireflies.baseY.length; i++) {
        arr[i * 3 + 1] = fireflies.baseY[i] + Math.sin(fireflies.t * 1.2 + fireflies.ph[i]) * 0.22;
      }
      fireflies.geo.attributes.position.needsUpdate = true;
      fireflies.mat.opacity = 0.55 + Math.sin(fireflies.t * 2.4) * 0.3;
    }
    for (const d of ducks) {
      d.a += dt * d.sp;
      const dx = 8.2 + Math.cos(d.a) * d.r, dz = -21.9 + Math.sin(d.a) * d.r * 0.72;
      d.g.position.set(dx, 0.14 + Math.sin(tt * 1.7 + d.ph) * 0.045, dz);
      d.g.rotation.y = -d.a + Math.PI * 0.5;
    }
    for (const b of butterflies) {
      const a = tt * b.sp + b.ph;
      const bx = b.cx + Math.sin(a) * b.r, bz = b.cz + Math.cos(a * 0.8) * b.r * 0.7;
      b.mesh.position.set(bx, groundHeight(bx, bz) + b.h + Math.sin(tt * 2.6 + b.ph) * 0.16, bz);
      b.mesh.rotation.y = -a;
      b.mesh.scale.x = 0.45 + Math.abs(Math.sin(tt * 14 + b.ph)) * 0.75;
    }
    for (const b of birds) {
      b.a += dt * b.sp;
      const bx = Math.cos(b.a) * b.r, bz = Math.sin(b.a) * b.r;
      b.g.position.set(bx, b.y + Math.sin(b.a * 2.3 + b.ph) * 0.5, bz);
      b.g.rotation.y = -b.a;                       // 机头对着切线方向
      b.g.rotation.z = Math.sin(b.a + b.ph) * 0.12; // 转弯时轻微压坡
      const f = Math.sin(tt * 7.2 + b.ph);
      b.wl.rotation.z = 0.28 + f * 0.6;
      b.wr.rotation.z = 0.28 + f * 0.6;
    }
    for (const c of clouds) {
      c.position.x += dt * 0.6;
      if (c.position.x > 96) c.position.x = -96;
    }
    for (const s of swayers) {                 // 树木 / 向日葵 / 南瓜：根部不动，树冠轻轻摆
      s.g.rotation.z = Math.sin(tt * 0.9 + s.ph) * s.amp;
      s.g.rotation.x = Math.cos(tt * 0.72 + s.ph * 1.31) * s.amp * 0.55;
    }
    for (const p of puffs) {                   // 炊烟：上升 + 左右轻飘 + 渐大渐淡
      const u = ((tt / p.life + p.phase) % 1);
      p.sp.position.set(
        p.x + Math.sin(tt * 0.8 + p.seed) * p.drift * u,
        p.y + u * p.rise,
        p.z + Math.cos(tt * 0.6 + p.seed) * p.drift * u,
      );
      const sc = p.size * (0.35 + u * 1.9);
      p.sp.scale.set(sc, sc, 1);
      p.mat.opacity = Math.sin(Math.PI * Math.min(1, u * 1.05)) * p.opacity * (1 - u * 0.45);
    }
    if (far.hub) far.hub.rotation.z += dt * 0.45;
    wheelGroup.rotation.z -= dt * 0.32;
    for (const s of spinners) s.rotation.z -= dt * 0.32;
    // 大门常闭：不做出入玩法（原来这里的注释声称会开合，实际没有驱动代码）
  };

  return {
    scene, camera, obstacles: [], boxObstacles, sun, update, setLighting,
    swappable,
    spinners,
    xmas: XMAS,                          // 圣诞档是否生效（?xmas=1|0 / 后台 / 日期，见 season.js）
    ladderTip: orchardLadderTip,         // 果园木梯顶端（cdp-verify 用它核对顶端插进苹果树冠）
    /** 注册会随风轻摆的精细植物（模型克隆体）；amp 弧度很小，只给树冠/花头一点生命感 */
    registerSway(g, amp = 0.01) {
      if (!g) return;
      // 标记：之后 addSnowCap 看到它就改成局部雪盖子网格（否则树一摆雪会闪）
      g.userData.sways = true;
      swayers.push({ g, amp, ph: (Math.abs(g.position.x) * 1.7 + Math.abs(g.position.z) * 0.9) % 6.283 });
    },
    /** 窗口尺寸变了：阴影贴图档位跟着换（手机窄屏 1024²、中等宽度 2048²、桌面 4096²）。
     *  换完必须 dispose 旧的 map，否则 three 会一直留着那张 GPU 纹理。 */
    resize(size) {
      if (size === shadowSize) return;
      shadowSize = size;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      renderer.shadowMap.needsUpdate = true;
    },
    /** 隐藏某个自建道具（返回它的障碍记录，给模型定位用） */
    swapOut(key) {
      const s = swappable.get(key);
      if (!s) return null;
      for (const m of s.meshes) m.visible = false;
      swappedKeys.add(key);        // 记一笔：之后 showAllFallbacks 不会把这个又放出来（会两份叠着）
      return s.o;
    },
    /** 精细模型没拉到（或根本没开）：把自建版放出来，别让位置空着 */
    showFallback(key) {
      if (swappedKeys.has(key)) return;      // 已经换成精细模型了，别把自建版又摆回去
      const s = swappable.get(key);
      if (!s) return;
      for (const m of s.meshes) m.visible = true;
    },
    showAllFallbacks() {
      for (const key of swappable.keys()) this.showFallback(key);
    },
  };
}

/** 圆柱 + 方形障碍的简易推开；越界夹回场地内。返回修正后的 [x, z] */
export function resolveCollision(x, z, radius, obstacles, boxObstacles) {
  for (const o of obstacles || []) {
    const dx = x - o.x, dz = z - o.z;
    const d = Math.hypot(dx, dz), min = o.r + radius;
    if (d < min && d > 1e-4) { x = o.x + dx / d * min; z = o.z + dz / d * min; }
  }
  for (const b of boxObstacles || []) {
    const dx = x - b.x, dz = z - b.z;
    const ox = b.hx + radius - Math.abs(dx);
    const oz = b.hz + radius - Math.abs(dz);
    if (ox > 0 && oz > 0) {
      if (ox < oz) x = b.x + Math.sign(dx || 1) * (b.hx + radius);
      else z = b.z + Math.sign(dz || 1) * (b.hz + radius);
    }
  }
  x = Math.max(-BOUNDS + 0.8, Math.min(BOUNDS - 0.8, x));
  z = Math.max(-BOUNDS + 0.8, Math.min(BOUNDS - 0.8, z));
  return [x, z];
}
