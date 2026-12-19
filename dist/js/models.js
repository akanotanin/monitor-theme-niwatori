// 精细低模装饰：模型从本站 vendor/models/<id>.glb 读（GLB，CC BY 4.0，随包分发）。
//
// 许可：.glb 采用 CC BY 4.0（可再分发）；每件文件的 asset.copyright / asset.extras 里
// 保留了完整署名与来源，随文件分发，不要剥离。本主题不用 .mjs（其许可不可再分发）。
// 每个模型仍是超时 + 静默失败：缺文件就保留 js/world.js 里的自建版，不影响可玩性。
//
// 尺寸都用模型自带的真实世界米（size_m），这里只做朝向修正：
//   这批模型的长边在 +z，我们的道具长边在 +x，所以需要 +90° 的朝向修正。

import * as THREE from 'three';
import { MODEL_IDS } from './model-ids.js?v=1.10.1';
import { loadModel, cloneModel } from './glb-models.js?v=1.10.1';
import { LITE } from './prefs.js?v=1.10.1';
import { addSnowCap, flushSnowCaps } from './world.js?v=1.10.1';


export const PF_VERSION = 10;   // 改这个文件时 +1，方便确认浏览器真的拿到了新代码

/** 替换自建道具：key 必须与 js/world.js 里 buildObstacles() 的 `${type}@${x},${z}` 完全一致 */
const PLAN = [
  { key: 'tractor@13.5,-6.5', id: 'compact-tractor-35b84b', yaw: Math.PI / 2 - 0.55, s: 1.05 },
  { key: 'well@-2,-18', id: 'stone-well-b2dfcd', yaw: 0.3, s: 1.45 },
  { key: 'barrow@12.4,3.3', id: 'wheelbarrow-0f8406', yaw: Math.PI / 2 + 1.15, s: 1.0 },
  { key: 'scarecrow@12.8,8.2', id: 'scarecrow-334079', yaw: 0.45, s: 1.0 },
  { key: 'crate@-6.4,-6.2', id: 'wooden-crate-e46521', yaw: 0.2, s: 1.6 },
  { key: 'trough@9,11', id: 'water-trough-df3ced', yaw: 0, s: 1.45 },
  // 草垛 ×5（同一个模块只会下载一次，浏览器自己复用）
  { key: 'hay@6,-12', id: 'hay-bale-079e8c', yaw: 0.2, s: 2.2 },
  { key: 'hay@-15,10', id: 'hay-bale-079e8c', yaw: 1.1, s: 2.2 },
  { key: 'hay@13,3', id: 'hay-bale-079e8c', yaw: 2.4, s: 2.2 },
  { key: 'hay@-17,-12.5', id: 'hay-bale-079e8c', yaw: 0.7, s: 2.2 },
  { key: 'hay@10.5,13.5', id: 'hay-bale-079e8c', yaw: 1.9, s: 2.2 },
  { key: 'beehive@21.2,-1.2', id: 'beehive-2e70bf', yaw: 0.3, s: 2.2 },
  { key: 'compost@12.4,13.2', id: 'compost-heap-dfec38', yaw: 0.5, s: 2.0 },
  { key: 'bench@17.3,13.7', id: 'split-log-bench-289780', yaw: Math.PI * 0.9, s: 1.0 },
  { key: 'picnic@20.6,16.4', id: 'heavy-timber-picnic-table-1ac060', yaw: 0.35, s: 1.0 },
  // 主建筑：鸡舍（架高的木质鸡舍 + 坡道 + 产蛋箱）与草料棚
  { key: 'coop@-11,-9.65', id: 'chicken-coop-371f97', yaw: Math.PI / 2, s: 1.7 },
  { key: 'shed@-20,-6', id: 'open-stable-dbf2d5', yaw: Math.PI * 0.5, s: 0.85 },
  { key: 'tower@17.5,-20', id: 'fire-lookout-tower-75a129', yaw: Math.PI * 0.15, s: 0.8 },
  { key: 'woodpile@-15.8,-8.6', id: 'firewood-stack-810f49', yaw: 0.4, s: 0.8 },
  { key: 'burro@16.2,-2.6', id: 'burro-with-marigold-panniers-1f04ab', yaw: -0.9, s: 1.35 },  // 驮货的驴（1.0 时肩高只有 0.8m，太小，用户报过）
  { key: 'waterwheel', id: 'stream-water-wheel-ea2d68', yaw: 0, s: 0.6 },
  // 树：散栽的换成橡树/阔叶树，果园 5 棵换成苹果树（其中一棵是李树，多个品种不单调）
  { key: 'tree@16,15', id: 'oak-tree-50ee7c', yaw: 0.4, s: 0.75 },
  { key: 'tree@-18,-15', id: 'broadleaf-oak-997c22', yaw: 1.2, s: 0.75 },
  { key: 'tree@19,-7', id: 'oak-tree-50ee7c', yaw: 2.1, s: 0.8 },
  { key: 'tree@-6,17', id: 'broadleaf-oak-997c22', yaw: 0.2, s: 0.7 },
  { key: 'tree@-19,4', id: 'oak-tree-50ee7c', yaw: 1.7, s: 0.72 },
  { key: 'tree@-21,12.5', id: 'apple-tree-ef0ba0', yaw: 0.5, s: 1.12 },
  { key: 'tree@-18,15.5', id: 'apple-tree-ef0ba0', yaw: 1.4, s: 1.1 },
  { key: 'tree@-22,18.5', id: 'plum-tree-565179', yaw: 2.6, s: 1.2 },
  { key: 'tree@-24,15.2', id: 'apple-tree-ef0ba0', yaw: 0.9, s: 1.18 },
  { key: 'tree@-19.5,19.5', id: 'apple-tree-ef0ba0', yaw: 3.4, s: 1.08 },   // 池塘水车（模型里能转的轮子会被 world.spinners 接管）
];

/** 纯新增装饰（没有碰撞，只是好看） */
const DECOR = [
  { id: 'hand-water-pump-448037', x: 14.2, z: 9.4, yaw: 0.6, s: 1.0 },      // 菜园边的手压水井
  { id: 'cauldron-on-coals-ddbab6', x: -14.6, z: -6.6, yaw: 0.3, s: 1.0 },  // 鸡舍旁的吊锅（煮饲料）
  // 池塘生态：芦苇丛 / 睡莲 / 岸边卵石 / 小船（都浮在水面，dy 抬高）
  { id: 'reed-bed-bbbefb', x: 6.6, z: -23.2, yaw: 0.4, s: 1.1 },
  { id: 'reed-bed-bbbefb', x: 13.4, z: -23.6, yaw: -0.5, s: 1.0 },
  { id: 'lily-pads-b0c5d0', x: 9.0, z: -19.6, yaw: 0.2, s: 1.0, dy: 0.13 },
  { id: 'lily-pads-b0c5d0', x: 11.8, z: -22.6, yaw: 1.2, s: 0.9, dy: 0.13 },
  { id: 'lake-pebbles-6c0359', x: 6.9, z: -20.2, yaw: 0.3, s: 0.9 },
  { id: 'lake-pebbles-6c0359', x: 13.2, z: -20.4, yaw: 1.4, s: 0.8 },
  { id: 'lake-pebbles-6c0359', x: 8.8, z: -24.3, yaw: 0.7, s: 0.9 },
  { id: 'wooden-rowboat-916981', x: 12.3, z: -19.9, yaw: -0.9, s: 1.0, dy: 0.14 },
  // 围栏外的"邻居农场"：远景地标，给场地做出纵深
  { id: 'grain-silo-58ca67', x: 30.5, z: 6, yaw: 0.3, s: 1.0 },
  // 邻居家：原 miner's shack 就是一块坡顶平板 + 两根交叉梁，太简陋 → 换成带门廊/烟囱/原木墙的小屋
  { id: 'gabled-farmhouse-c7534f', x: 31, z: -9, yaw: 3.83, s: 0.85 },
  // —— 生活小物（四季常驻）——
  { id: 'feed-sack-c84641', x: -13.1, z: -6.8, yaw: 0.4, s: 1.15 },
  { id: 'watering-can-b22758', x: 13.3, z: 10.5, yaw: 0.7, s: 1.25 },
  { id: 'signpost-0bf523', x: 2.0, z: 7.1, yaw: -0.4, s: 0.95 },
  { id: 'log-stump-1d65a5', x: -18.6, z: -2.4, yaw: 0.3, s: 1.0 },
  { id: 'mushroom-cluster-f2e3ba', x: -6.6, z: 16.2, yaw: 0.2, s: 1.8, seasons: ['spring', 'summer', 'autumn'] },
  { id: 'mushroom-cluster-f2e3ba', x: 18.4, z: 14.6, yaw: 1.5, s: 1.6, seasons: ['spring', 'summer', 'autumn'] },
  // —— 作物（按季节显隐；冬天菜园休耕，不出现）——
  { id: 'sunflower-80ce15', x: 16.4, z: 3.75, yaw: 0.2, s: 1.0, seasons: ['summer', 'autumn'] },
  { id: 'sunflower-80ce15', x: 17.6, z: 3.6, yaw: 1.1, s: 1.08, seasons: ['summer', 'autumn'] },
  { id: 'sunflower-80ce15', x: 18.8, z: 3.8, yaw: 2.2, s: 0.95, seasons: ['summer', 'autumn'] },
  { id: 'sunflower-80ce15', x: 20.0, z: 3.55, yaw: 3.1, s: 1.03, seasons: ['summer', 'autumn'] },
  { id: 'pumpkin-crop-7de137', x: 15.5, z: 12.7, yaw: 0.5, s: 0.9, seasons: ['autumn'] },
  { id: 'pumpkin-crop-7de137', x: 17.2, z: 12.4, yaw: 1.6, s: 0.82, seasons: ['autumn'] },
  { id: 'pumpkin-crop-7de137', x: 19.0, z: 12.8, yaw: 2.4, s: 0.88, seasons: ['autumn'] },
  // —— 冬季专属（雪人替掉 world.js 里的自建雪人；雪压柴堆/雪松/矮松只在冬天出现）——
  { id: 'snowman-18c02d', x: -4.6, z: -6.4, yaw: 0.3, s: 1.1, seasons: ['winter'] },
  { id: 'snow-capped-log-pile-8719e7', x: -17.7, z: -10.5, yaw: 0.5, s: 0.85, seasons: ['winter'] },
  { id: 'snow-laden-spruce-36716e', x: 28.6, z: -17.2, yaw: 0.4, s: 1.2, seasons: ['winter'] },
  { id: 'snow-laden-spruce-36716e', x: -28.4, z: 16.6, yaw: 1.7, s: 1.1, seasons: ['winter'] },
  { id: 'dwarf-pine-mat-faee77', x: -22.6, z: -9.8, yaw: 0.8, s: 0.9, seasons: ['winter'] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 当前季节：world.js 的 buildScene 会把最终季节写到 <html data-season>；模块顶层求值时它还没写，所以用到时再读。 */
function seasonNow() {
  try { return document.documentElement.dataset.season || 'autumn'; } catch { return 'autumn'; }
}
/** 按季节过滤 DECOR（没有 seasons 的条目四季常驻；雪人/雪松只在 winter、南瓜只在 autumn…） */
function decorForSeason(season = seasonNow()) {
  return DECOR.filter((p) => !p.seasons || p.seasons.includes(season));
}

/** 首屏真正「必须马上到位」的模型 = PLAN 里要替换自建道具的那批（swap）。
 *  纯装饰（DECOR：芦苇/睡莲/小船/邻居小屋）晚一步再到也不影响第一眼，
 *  所以延到 requestIdleCallback —— 别和关键模型抢带宽。 */
const EAGER_IDS = [...new Set(PLAN.map((p) => p.id))];
const IDLE_IDS = [...new Set(DECOR.map((p) => p.id))].filter((id) => !EAGER_IDS.includes(id));
// MODEL_IDS 是「随包分发的模型清单」（check.mjs 会核对它和 vendor/models 的对应关系）。
// 上面的分批必须覆盖它：漏掉某个 id 只是少了预热，但说明两处已经不一致了。
const PLANNED = new Set([...EAGER_IDS, ...IDLE_IDS]);
for (const id of MODEL_IDS) {
  // farm-dog-723730 由 js/dog.js 直接 cloneModel（不在 PLAN/DECOR 里摆位），不算漏
  if (!PLANNED.has(id) && id !== 'farm-dog-723730') console.warn(`[models] ${id} 在 MODEL_IDS 里但没被 PLAN/DECOR 使用`);
}

/** 贴地（按包围盒底面对齐，别信模型自报的 origin_y）、居中、朝向、缩放、投影。
 *  GLB 的局部原点不一定在道具中心（这头驴就偏出去十几米）——先按包围盒把水平中心
 *  挪到摆位点，再算四角最低的地面，否则模型会"看着在这、实际在那"。 */
function place(g, x, z, yaw, s, groundHeight, dy = 0) {
  g.position.set(0, 0, 0);
  g.rotation.y = yaw;
  if (s !== 1) g.scale.setScalar(s);
  g.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(g);
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  // 坡地上要找"四角最低的地面"再贴：只按中心点贴地会让下坡那侧悬空（小山包上实测悬空一片）
  const hx = Math.max(0.2, (bb.max.x - bb.min.x) / 2 - 0.15);
  const hz = Math.max(0.2, (bb.max.z - bb.min.z) / 2 - 0.15);
  let gy = groundHeight(x, z);
  for (const [dx, dz] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) {
    gy = Math.min(gy, groundHeight(x + dx, z + dz));
  }
  g.position.set(x - cx, 0, z - cz);
  if (Number.isFinite(bb.min.y)) g.position.y = gy - bb.min.y - 0.02 + dy;
  g.traverse((m) => {
    if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
  });
}

// 模型模块的下载在**模块加载时就开始**（models.js 被 main.js 顶层 import，早于 buildScene）：
// 网络和"搭场景"（~几百 ms）重叠，首帧时模型基本已经到手 —— 用户就不会先看到一批自建道具再被替换。
// 同一个 id 只下载一次（浏览器也会按 URL 复用模块）。
async function loadOne(id, timeout) {
  // 每次 clone 一份：同一份 GLB 会被多处复用（草垛 ×5、橡树 ×2…），几何体/材质共享。
  return cloneModel(id, timeout);
}

// 立刻开跑（不 await）：清单在 js/model-ids.js。省流量档（prefs.js → ?lite=1 / Save-Data）
// 只跳过第二排的纯装饰，**关键替换**照旧 —— 拖拉机/鸡舍/水井这些是第一眼的一部分。
// ★ 分两批：PLAN 需要的先下（它们决定「第一眼是不是旧道具」），DECOR 的 12 个纯装饰
//   等首帧空闲了再下 —— 一起抢带宽只会让关键模型更晚到（审查 H-1）。
for (const id of EAGER_IDS) loadModel(id).catch(() => {});
if (!LITE) {
  const pumpIdle = () => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
    idle(() => {
      // 只预取当前季节用得上的装饰：冬天不拉向日葵/南瓜，夏天不拉雪人
      const want = new Set(decorForSeason().map((p) => p.id));
      for (const id of want) if (!EAGER_IDS.includes(id)) loadModel(id).catch(() => {});
    }, { timeout: 3000 });
  };
  pumpIdle();
}


/** 会随风轻摆的精细植物（根部保持不动）：橡树/苹果树/李树/向日葵/南瓜/雪松/矮松 */
const SWAY_AMP = {
  'oak-tree-50ee7c': 0.012, 'broadleaf-oak-997c22': 0.011,
  'apple-tree-ef0ba0': 0.013, 'plum-tree-565179': 0.013,
  'sunflower-80ce15': 0.022, 'pumpkin-crop-7de137': 0.004,
  'snow-laden-spruce-36716e': 0.008, 'dwarf-pine-mat-faee77': 0.008,
};

/** 把 PLAN 里的道具逐个换成 精细模型，再摆上 DECOR（省流量档不摆）。
 * 自建版在 world.js 里是**先藏起来的**（不让人先看到"旧模型"）；这里换成功就保持隐藏，
 * 换不上（超时/被墙）就把那个自建版放出来，位置不会空着。返回成功数量。
 */
export async function decorate(world, scene, groundHeight, opts = {}) {
  const timeout = opts.timeout || 7000;
  // 没传就跟随 prefs.js：省流量档只跳过 DECOR（芦苇/睡莲/小船/邻居小屋），关键替换照旧
  const lite = opts.lite === undefined ? LITE : !!opts.lite;
  let ok = 0;

  const swapJobs = PLAN.map((p) => [p.id, p.key, async () => {
    const g = await loadOne(p.id, timeout);
    const o = world.swapOut(p.key);         // 先找自建版（找不到就不换，避免两份叠在一起）
    if (!o) throw new Error('no prop');
    place(g, o.x, o.z, p.yaw, p.s, groundHeight);
    g.userData.pf = p.id;
    if (world.registerSway && SWAY_AMP[p.id]) world.registerSway(g, SWAY_AMP[p.id]);
    // 模型自带的"能转的部件"（水车的轮子）：挂到 world.spinners，由渲染循环转
    g.traverse((m) => {
      if (world.spinners && m.name === 'wheel') world.spinners.push(m);   // 只认名字正好是 wheel 的组（拖拉机也有 wheel-* 子网格，别一起转）
    });
    scene.add(g);
    addSnowCap(g);   // 冬天：给模型朝上的面攒雪（非冬天是空操作）
  }]);
  const decorJobs = lite ? [] : decorForSeason().map((p) => [p.id, null, async () => {
    const g = await loadOne(p.id, timeout);
    place(g, p.x, p.z, p.yaw, p.s, groundHeight, p.dy || 0);
    g.userData.pf = p.id;
    if (world.registerSway && SWAY_AMP[p.id]) world.registerSway(g, SWAY_AMP[p.id]);
    scene.add(g);
    addSnowCap(g);
  }]);

  // ⚠ 不要错开请求：模型是一堆很小的模块（同 URL 浏览器自己复用），错开 110ms×N 会让
  //   最后一个道具在 3 秒后才换上来 —— 用户看到的就是"先进来看的是旧模型，过几秒才变新的"。
  //   现在全部同时加载（models.js 一被 import 就开始，早于 buildScene）。
  const t0 = performance.now();
  window.__pfStart = Math.round(t0);      // decorate 开始时的时间戳（和首帧 FCP 对比用）
  window.__pfLog = [];
  const swapped = new Set();
  const swapTotal = swapJobs.length;
  const decorTotal = decorJobs.length;
  // ★ 只等「要替换自建道具」的那批就揭幕：DECOR 是纯装饰（芦苇/睡莲/小船/邻居小屋），
  //   它们到得晚一点不影响第一眼，却会把 showWorld 一起拖住（以前 await Promise.all
  //   把两类一起等，分批下载的收益只剩带宽竞争，首屏可交互时间没变）。
  await Promise.all(swapJobs.map(async ([id, key, job]) => {
    try {
      await job();
      ok += 1;
      if (key) swapped.add(key);
      window.__pfLog.push([id, Math.round(performance.now() - t0)]);
      // 载入动画：每个模型到位都往前推一格（这是最真实的进度源 —— GLB 逐个下载换装）
      try { window.__NIWATORI_LOAD__?.count(ok, swapTotal); } catch { /* 装饰不参与主线 */ }
    } catch { /* 静默：这个道具没拉到 → 下面把它自己的自建版放回来 */ }
  }));
  // 没换上的道具：把自建版放出来（它们一开始是藏着的，见 world.js 的 buildScene）
  for (const p of PLAN) if (!swapped.has(p.key)) world.showFallback(p.key);
  // 关键模型都摆好了 → 把它们的雪合并成一个 mesh（非冬天是空操作）
  flushSnowCaps(scene);
  // 模型阶段到此结束：有模型拉不到时 ok < total，按计数推永远到不了顶部，
  // 所以这里显式把这一段进度收满（「这一阶段做完了」不等于「页面可以揭幕」——
  // 揭幕仍由 main.js 的首帧钩子决定）。
  try { window.__NIWATORI_LOAD__?.count(1, 1); } catch { /* 装饰不参与主线 */ }
  window.__pfSwapMs = Math.round(performance.now() - t0);   // 关键模型换完的耗时（调试用）
  window.__pfModels = (window.__pfModels || 0) + ok;   // 累加：狗狗等也会往同一个全局 +1
  window.__pfDecor = ok;             // 只算「关键换装」的成功数
  window.__pfTotal = swapTotal;      // 关键模型应当成功的总数（cdp-verify 用它断言「一个都没少」）
  window.__pfDone = true;            // 关键模型阶段完成（装饰仍在后台继续）
  window.__pfV = PF_VERSION;

  // 纯装饰：后台继续摆，不阻塞揭幕。进度条那一段已经收满，这里只补场景内容。
  Promise.all(decorJobs.map(async ([id, , job]) => {
    try {
      await job();
      window.__pfDecorDone = (window.__pfDecorDone || 0) + 1;
    } catch { /* 装饰拉不到就算了，不占位也不报错 */ }
  })).then(() => { flushSnowCaps(scene); }).catch(() => {});   // 装饰的雪晚一步补上
  window.__pfDecorTotal = decorTotal;
  return ok;
}
