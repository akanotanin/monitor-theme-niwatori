# 第三方组件与许可（THIRD-PARTY NOTICES）
本主题（niwatori）本身以 MIT 分发，见同目录 `LICENSE`。下面这些组件随主题包一起分发，各自的许可与署名如下；
再分发时请连同本文件一起带走。

## 1. three.js r169（MIT）
随包分发的文件：`dist/vendor/three.module.min.js`（官方 min 构建）、`dist/vendor/addons/**`（3 个文件：`loaders/GLTFLoader.js`、`utils/BufferGeometryUtils.js`、`utils/SkeletonUtils.js`）。

与 npm `three@0.169.0` 的 `build/three.module.min.js` 逐字节一致，未做修改（许可头 `@license ... SPDX-License-Identifier: MIT` 保留在文件开头）。
用 min 构建而不是 dev 构建：dev 版 1.30 MB / 257 KB gzip，min 版 671 KB / 166 KB gzip —— 首屏少下载 600 KB+。

```
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## 2. 3D 模型（CC BY 4.0）
`dist/vendor/models/*.glb` 共 41 件，均由 Polyfork（polyfork.dev）以 CC BY 4.0 发布；
每件文件的 `asset.copyright` / `asset.extras` 里已内置完整署名，**不要剥离**。
聚合清单见 `dist/vendor/models/manifest.json`。
其中 `farm-dog-723730.glb`、`burro-with-marigold-panniers-1f04ab.glb`、`snowman-18c02d.glb`、
`snow-laden-spruce-36716e.glb` 去掉了本主题不使用的自带动画轨道以减小体积，几何未改动；
`snowman-18c02d.glb` 与 `open-stable-dbf2d5.glb` 的源文件缺内置 asset 署名，已按源站 credit 补写。

| 文件 | 署名 |
|---|---|
| `compact-tractor-35b84b.glb` | Compact Tractor by Polyfork (https://polyfork.dev/asset/compact-tractor-35b84b), CC BY 4.0 |
| `stone-well-b2dfcd.glb` | Stone Well by Polyfork (https://polyfork.dev/asset/stone-well-b2dfcd), CC BY 4.0 |
| `wheelbarrow-0f8406.glb` | Wheelbarrow by Polyfork (https://polyfork.dev/asset/wheelbarrow-0f8406), CC BY 4.0 |
| `scarecrow-334079.glb` | Scarecrow by Polyfork (https://polyfork.dev/asset/scarecrow-334079), CC BY 4.0 |
| `wooden-crate-e46521.glb` | Wooden Crate by Polyfork (https://polyfork.dev/asset/wooden-crate-e46521), CC BY 4.0 |
| `water-trough-df3ced.glb` | Water Trough by Polyfork (https://polyfork.dev/asset/water-trough-df3ced), CC BY 4.0 |
| `hay-bale-079e8c.glb` | Hay Bale by Polyfork (https://polyfork.dev/asset/hay-bale-079e8c), CC BY 4.0 |
| `beehive-2e70bf.glb` | Beehive by Polyfork (https://polyfork.dev/asset/beehive-2e70bf), CC BY 4.0 |
| `compost-heap-dfec38.glb` | Compost Heap by Polyfork (https://polyfork.dev/asset/compost-heap-dfec38), CC BY 4.0 |
| `split-log-bench-289780.glb` | Split-Log Bench by Polyfork (https://polyfork.dev/asset/split-log-bench-289780), CC BY 4.0 |
| `heavy-timber-picnic-table-1ac060.glb` | Heavy Timber Picnic Table by Polyfork (https://polyfork.dev/asset/heavy-timber-picnic-table-1ac060), CC BY 4.0 |
| `chicken-coop-371f97.glb` | Chicken Coop by Polyfork (https://polyfork.dev/asset/chicken-coop-371f97), CC BY 4.0 |
| `open-stable-dbf2d5.glb` | Open Stable by Polyfork (https://polyfork.dev/asset/open-stable-dbf2d5), CC BY 4.0 |
| `fire-lookout-tower-75a129.glb` | Fire Lookout Tower by Polyfork (https://polyfork.dev/asset/fire-lookout-tower-75a129), CC BY 4.0 |
| `firewood-stack-810f49.glb` | Firewood Stack by Polyfork (https://polyfork.dev/asset/firewood-stack-810f49), CC BY 4.0 |
| `burro-with-marigold-panniers-1f04ab.glb` | Burro With Marigold Panniers by Polyfork (https://polyfork.dev/asset/burro-with-marigold-panniers-1f04ab), CC BY 4.0 |
| `stream-water-wheel-ea2d68.glb` | Stream Water Wheel by Polyfork (https://polyfork.dev/asset/stream-water-wheel-ea2d68), CC BY 4.0 |
| `oak-tree-50ee7c.glb` | Oak Tree by Polyfork (https://polyfork.dev/asset/oak-tree-50ee7c), CC BY 4.0 |
| `broadleaf-oak-997c22.glb` | Broadleaf Oak by Polyfork (https://polyfork.dev/asset/broadleaf-oak-997c22), CC BY 4.0 |
| `apple-tree-ef0ba0.glb` | Apple Tree by Polyfork (https://polyfork.dev/asset/apple-tree-ef0ba0), CC BY 4.0 |
| `plum-tree-565179.glb` | Plum Tree by Polyfork (https://polyfork.dev/asset/plum-tree-565179), CC BY 4.0 |
| `hand-water-pump-448037.glb` | Hand Water Pump by Polyfork (https://polyfork.dev/asset/hand-water-pump-448037), CC BY 4.0 |
| `cauldron-on-coals-ddbab6.glb` | Cauldron On Coals by Polyfork (https://polyfork.dev/asset/cauldron-on-coals-ddbab6), CC BY 4.0 |
| `reed-bed-bbbefb.glb` | Reed Bed by Polyfork (https://polyfork.dev/asset/reed-bed-bbbefb), CC BY 4.0 |
| `lily-pads-b0c5d0.glb` | Lily Pads by Polyfork (https://polyfork.dev/asset/lily-pads-b0c5d0), CC BY 4.0 |
| `lake-pebbles-6c0359.glb` | Lake Pebbles by Polyfork (https://polyfork.dev/asset/lake-pebbles-6c0359), CC BY 4.0 |
| `wooden-rowboat-916981.glb` | Wooden Rowboat by Polyfork (https://polyfork.dev/asset/wooden-rowboat-916981), CC BY 4.0 |
| `grain-silo-58ca67.glb` | Grain Silo by Polyfork (https://polyfork.dev/asset/grain-silo-58ca67), CC BY 4.0 |
| `gabled-farmhouse-c7534f.glb` | Gabled Farmhouse by Polyfork (https://polyfork.dev/asset/gabled-farmhouse-c7534f), CC BY 4.0 |
| `farm-dog-723730.glb` | Farm Dog by Polyfork (https://polyfork.dev/asset/farm-dog-723730), CC BY 4.0 |
| `feed-sack-c84641.glb` | Feed Sack by Polyfork (https://polyfork.dev/asset/feed-sack-c84641), CC BY 4.0 |
| `watering-can-b22758.glb` | Watering Can by Polyfork (https://polyfork.dev/asset/watering-can-b22758), CC BY 4.0 |
| `signpost-0bf523.glb` | Signpost by Polyfork (https://polyfork.dev/asset/signpost-0bf523), CC BY 4.0 |
| `log-stump-1d65a5.glb` | Log Stump by Polyfork (https://polyfork.dev/asset/log-stump-1d65a5), CC BY 4.0 |
| `mushroom-cluster-f2e3ba.glb` | Mushroom Cluster by Polyfork (https://polyfork.dev/asset/mushroom-cluster-f2e3ba), CC BY 4.0 |
| `sunflower-80ce15.glb` | Sunflower by Polyfork (https://polyfork.dev/asset/sunflower-80ce15), CC BY 4.0 |
| `pumpkin-crop-7de137.glb` | Pumpkin Crop by Polyfork (https://polyfork.dev/asset/pumpkin-crop-7de137), CC BY 4.0 |
| `snowman-18c02d.glb` | Snowman by Polyfork (https://polyfork.dev/asset/snowman-18c02d), CC BY 4.0 |
| `snow-capped-log-pile-8719e7.glb` | Snow-Capped Log Pile by Polyfork (https://polyfork.dev/asset/snow-capped-log-pile-8719e7), CC BY 4.0 |
| `snow-laden-spruce-36716e.glb` | Snow-Laden Spruce by Polyfork (https://polyfork.dev/asset/snow-laden-spruce-36716e), CC BY 4.0 |
| `dwarf-pine-mat-faee77.glb` | Dwarf Pine Mat by Polyfork (https://polyfork.dev/asset/dwarf-pine-mat-faee77), CC BY 4.0 |

许可全文：https://creativecommons.org/licenses/by/4.0/

## 3. 国旗图标
`dist/vendor/flags/*.png`（250 面，ISO 3166-1 alpha-2 + XK）取自 flagcdn.com（flagpedia.net）的免费国旗库。
上游说明其图像来自 Wikimedia Commons 的公有领域国旗图；若再分发，请保留本条来源说明。

## 4. 主题自身的上游
本主题的玩法与数据口径参考自 cyber-probe（MIT）项目；3D 场景、HUD 与数据层为本仓库实现。
