// 精细模型 id 清单（唯一来源）：
//   · js/models.js 用它提前 import（网络与"搭场景"重叠）
//   · js/models.js 一被 import 就开始预取，和 three.js 的下载/搭场景重叠，
//     这些模型就已经在路上了 —— 用户进页面时不会先看到一批自建道具、几秒后才被替换。
// ⚠ 改 js/models.js 的 PLAN/DECOR（或 js/dog.js 的狗）时，记得同步这里；漏一个只是少预热一次，
//   不影响功能（models.js 的 loadOne 还会按需加载）。npm run check 会点名核对这份清单。
export const MODEL_IDS = [
  'compact-tractor-35b84b',
  'stone-well-b2dfcd',
  'wheelbarrow-0f8406',
  'scarecrow-334079',
  'wooden-crate-e46521',
  'water-trough-df3ced',
  'hay-bale-079e8c',
  'beehive-2e70bf',
  'compost-heap-dfec38',
  'split-log-bench-289780',
  'heavy-timber-picnic-table-1ac060',
  'chicken-coop-371f97',
  'open-stable-dbf2d5',
  'fire-lookout-tower-75a129',
  'firewood-stack-810f49',
  'burro-with-marigold-panniers-1f04ab',
  'stream-water-wheel-ea2d68',
  'oak-tree-50ee7c',
  'broadleaf-oak-997c22',
  'apple-tree-ef0ba0',
  'plum-tree-565179',
  'hand-water-pump-448037',
  'cauldron-on-coals-ddbab6',
  'reed-bed-bbbefb',
  'lily-pads-b0c5d0',
  'lake-pebbles-6c0359',
  'wooden-rowboat-916981',
  'grain-silo-58ca67',
  'gabled-farmhouse-c7534f',
  'farm-dog-723730',          // NPC·看门狗（js/dog.js）
  // 生活小物 / 作物 / 冬季专属（models.js 的 DECOR，按季节过滤）
  'feed-sack-c84641',
  'watering-can-b22758',
  'signpost-0bf523',
  'log-stump-1d65a5',
  'mushroom-cluster-f2e3ba',
  'sunflower-80ce15',
  'pumpkin-crop-7de137',
  'snowman-18c02d',
  'snow-capped-log-pile-8719e7',
  'snow-laden-spruce-36716e',
  'dwarf-pine-mat-faee77',
];
