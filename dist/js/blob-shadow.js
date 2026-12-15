// 角色脚下的接触阴影贴片（鸡 / 鹅 / 狗共用）。
//
// 方向光阴影贴图只能给"被太阳照到的那一侧"投影；模型脚底与地面之间的缝隙在
// 低角度阳光下还是会发虚。这里在 group 原点铺一张很淡的径向渐变椭圆（透明队列、
// 不写深度、polygonOffset 防闪面），跟随角色移动，把角色"压"回地面上。
//
// 每个角色各建一份几何/材质/贴图（代价极小），这样各角色的 dispose() 照旧
// 遍历自己 group 释放资源，不会出现共享材质被一只鸡释放掉、别只鸡变白的问题。
import * as THREE from 'three';

export function addBlobShadow(parent, rx, rz, y = 0.018) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(20, 28, 16, 0.56)');
  grd.addColorStop(0.52, 'rgba(20, 28, 16, 0.28)');
  grd.addColorStop(1, 'rgba(20, 28, 16, 0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.85, depthWrite: false,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y;
  mesh.scale.set(rx, 1, rz);
  mesh.renderOrder = 3;
  mesh.raycast = () => {};      // 不吃点击：点选仍走 group 里那个不可见碰撞球
  mesh.userData.blob = true;
  parent.add(mesh);
  return mesh;
}
