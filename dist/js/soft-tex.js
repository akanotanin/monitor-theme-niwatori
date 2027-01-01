// 软边贴图像的纯像素生成（DataTexture，不走 canvas）。
// 为什么不用 CanvasTexture：Safari 的防指纹保护会给 canvas 像素加噪，
// 半透明渐变贴图上传 WebGL 时未预乘的 RGB 会被放大成彩色斑点 ——
// 黄昏太阳光晕（最大的一张软贴图）上最明显。DataTexture 直接传数组，不受影响。
import * as THREE from 'three';

export function parseRgba(s, fallback = [255, 255, 255, 1]) {
  if (Array.isArray(s)) return s;
  if (typeof s !== 'string') return fallback;
  const m = s.trim().match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (!m) return fallback;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : Number(m[4])];
}

function finish(data, size) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** 逐像素填 RGBA 字节：(x, y, data, i) => void（自行写 data[i..i+3]）。 */
export function pixelTexture(size, fill) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      fill(x + 0.5, y + 0.5, data, i);
    }
  }
  return finish(data, size);
}

/** 径向渐变（等价 canvas createRadialGradient + 圆形填充）。stops: [[t, [r,g,b,a]], …]，按预乘 alpha 插值。 */
export function radialGradientTexture({ size = 128, r0 = 2, r1 = 62, stops }) {
  const data = new Uint8Array(size * size * 4);
  const c = size / 2;
  const span = Math.max(1e-6, r1 - r0);
  const colorAt = (t) => {
    if (t <= stops[0][0]) return stops[0][1];
    const last = stops[stops.length - 1];
    if (t >= last[0]) return last[1];
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const a = stops[k], b = stops[k + 1];
    const f = (t - a[0]) / Math.max(1e-9, b[0] - a[0]);
    const aa = a[1][3], ab = b[1][3];
    const al = aa * (1 - f) + ab * f;
    const out = [0, 0, 0, al];
    for (let j = 0; j < 3; j++) {
      const pre = a[1][j] * aa * (1 - f) + b[1][j] * ab * f;
      out[j] = al > 1e-5 ? pre / al : 0;
    }
    return out;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const t = Math.min(1, Math.max(0, (d - r0) / span));
      const rgba = colorAt(t);
      data[i] = Math.max(0, Math.min(255, Math.round(rgba[0])));
      data[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[1])));
      data[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[2])));
      data[i + 3] = Math.max(0, Math.min(255, Math.round(rgba[3] * 255)));
    }
  }
  return finish(data, size);
}
