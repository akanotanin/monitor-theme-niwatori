<h1 align="center">niwatori</h1>

<p align="center"><strong>把 Monitor 的实时监控数据做成一座可玩的 3D 小鸡农场。</strong></p>

<p align="center">
  <a href="https://github.com/akanotanin/monitor-theme-niwatori/actions/workflows/ci.yml"><img src="https://github.com/akanotanin/monitor-theme-niwatori/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
</p>

<p align="center">
  <img src="preview.png" width="880" alt="niwatori：3D 小鸡农场与探针列表">
</p>

每台服务器在场上是一只**探针鸡**：头顶国旗，脚边是 CPU / 内存双环。每个 ping 探测任务是一只**网站鸡**。
点开任意一只（或按 `Tab` ）就是原本那份探针面板 —— 农场是门面，数据还是数据。

## 能做什么

| 页面 | 内容 |
| --- | --- |
| 🐔 农场 | 每台机器一只鸡：国旗、CPU / 内存、网速、磁盘、负载、在线时长、机型；离线与无数据的沉底 |
| 🖥 探针列表 | `Tab` 或顶栏 🖥：1000px 悬浮层，资源条（CPU / 内存 / 磁盘 / 流量）+ 三网延迟 / 丢包 + 今日流量；点卡片进 1160px 详情 |
| 📈 详情 | 资源与延迟折线、可缩放的时间量程、节点信息；`Esc` 回列表 |
| 🎮 玩法 | 大白鹅、看门狗、暴躁鸡（CPU / 内存超阈值）、啄击 / 扇翅、啄倒榜；纯单机 |
| 🎬 首屏 | 像素动画里的鸡舍按**真实模型下载进度**一层层搭起来，100% 才揭幕；点画布上的小鸡它会跳一下 |
| 🍂 四季 | 按访客本地月份换草色 / 地面 / 作物：秋天有落叶与南瓜、冬天菜园休耕 + 冷光；后台可固定某一季 |
| 🎄 圣诞版冬季 | 冬季里（12 月 1 日–1 月 6 日，或后台固定 / `?xmas=1`）多出一棵挂满彩灯与礼物的圣诞树、树顶星，主路三根灯柱之间的两串彩灯；纯程序化，不下载新资产 |

只读同源 Monitor 公开接口，没有第三方运行时请求；国旗与模型随包分发，离线可用。

## 安装

需要 **Monitor hub 1.5.2+**（`/api/me`、`/api/nodes`、`/api/nodes/{id}/metrics`、`/api/themes/<short>/config` 与 SPA 回退都在这个版本里）。

1. 从 [Releases](https://github.com/akanotanin/monitor-theme-niwatori/releases/latest) 下载 `monitor-theme-niwatori-1.10.3.tar.gz`
2. 在 **后台 → 主题** 里上传这个 tar.gz
3. 以后升级：在主题卡片上点 **从 GitHub 更新**

`/admin` 由 hub 接管；站点关闭公开页时，访客只会看到登录卡。

<details>
<summary>可选设置（后台 → 主题设置）</summary>

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 网站鸡 | 开 | 每个 ping 探测任务生成一只网站鸡（显示平均延迟 / 丢包）；关掉后场上只有探针鸡 |
| 大白鹅数量 | 2 | 0–8 只巡场，走进它的领地会被追着啄 |
| 看门狗数量 | 1 | 0–3 只，只咬暴躁鸡和大白鹅，不咬玩家 |
| 暴躁鸡阈值 | CPU 55% · 内存 85% | 超过阈值的探针鸡会变暴躁、主动追着啄你 |
| 最多暴躁鸡 | 0（不限） | 机群很大时限制暴躁鸡数量（按压力取前 N 只） |
| 季节 | 自动 | 按访客本地月份换季，也可固定春 / 夏 / 秋 / 冬 |
| 圣诞装饰 | 自动 | 冬季 12 月 1 日–1 月 6 日出现圣诞树与彩灯；可选开 / 关 / 自动 |
| 光照 | 自动 | 按北京时间 18:00–06:00 切黄昏；访客可按 `L` 手动切换 |
| 音效 | 开 | 啄击 / 扇翅 / 命中用 WebAudio 现场合成；访客可按 `M` 静音 |

</details>

## 兼容与降级

| 遇到的情况 | 主题怎么办 |
| --- | --- |
| **没有 WebGL2** | 3D 起不来时自动降级成探针列表（同一套数据层 + HUD，不下载 3D 引擎）；深链、`Tab` / `Esc` 与图表都还在 |
| **省流量** | `?lite=1` 或浏览器 Save-Data：DPR 锁 1、关阴影、跳过纯装饰模型（关键替换模型照旧），圣诞彩灯减半、不铺地面光池 |
| **减弱动效** | 跟随 `prefers-reduced-motion`：停羽毛、扬尘、鸭子 / 蝴蝶 / 鸟 / 云 / 风车与彩灯闪烁；玩家和鸡的动作不变 |
| **子路径** | 不支持反代到 `/monitor/`：`<base href="/">` 要求主题挂在站点根目录 |

> [!NOTE]
> 每次打开都会有一次 304 往返：hub 对外部主题的静态文件是 `no-cache` + ETag（hub 的策略，不是主题漏配）。

## 本地开发

```bash
npm run check        # 静态自检 + 脱敏 + 资产预算
npm run mock         # 假 hub：http://127.0.0.1:18099（可加 -- --season winter --xmas auto|on|off 固定季节 / 圣诞档）
npm run verify       # 浏览器验收（需 Chrome 开着 --remote-debugging-port=9333）
npm run check:nogl   # 无 WebGL 降级验收（自带禁 WebGL 的 headless Chrome）
npm run bump 1.0.23  # 版本号一次改齐，改完自动跑 check
npm run package      # release/*.tar.gz
```

载入动画专项要另起一个静态服务（`tools/ld-preview.html` 不在 `dist/` 里）：

```bash
npx --yes serve -l 5210 .    # 或 python -m http.server 5210
CDP_PORT=9333 BASE=http://127.0.0.1:18099 \
  PREVIEW=http://127.0.0.1:5210/tools/ld-preview.html npm run check:loading
```

脱敏自检会扫工作区与全部提交信息；仓库根放 `.leaklist`（已 gitignore）可以额外扫私有域名。
Chrome 不要加 `--use-angle=swiftshader`：本机实测它会让截图随机卡死。

## 结构

```
theme.json    Monitor 主题清单与设置
dist/         页面、3D 农场、模型、国旗
scripts/      mock hub、打包、自检、CDP 验证
.github/      CI 与 tag 触发的草稿 release
shots/        截图
```

## 许可

- 主题代码 MIT，见 [LICENSE](LICENSE)；上游 [cyber-probe](https://github.com/akanotanin/cyber-probe) 同为 MIT
- three.js r169（MIT）、国旗（flagcdn，取自 Wikimedia Commons 公有领域）：完整许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)
- 精细模型 CC BY 4.0：署名与来源写在每个 GLB 的 `asset.copyright` / `asset.extras` 里，分发时请勿剥离
