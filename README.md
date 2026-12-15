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

只读同源 Monitor 公开接口，没有第三方运行时请求；国旗与模型随包分发，离线可用。

## 安装

需要 **Monitor hub 1.5.2+**（`/api/me`、`/api/nodes`、`/api/nodes/{id}/metrics`、
`/api/themes/<short>/config` 与 SPA 回退都在这个版本里）。

1. 从 [Releases](https://github.com/akanotanin/monitor-theme-niwatori/releases/latest) 下载 `monitor-theme-niwatori-1.6.1.tar.gz`
2. 后台 → 主题 → 上传 tar.gz
3. 可选设置：网站鸡、大白鹅 / 看门狗数量、暴躁鸡阈值、季节（默认秋，可改自动 / 春 / 夏 / 秋 / 冬）、光照（白天 / 黄昏 / 自动）、音效

之后升级直接点主题卡片上的「从 GitHub 更新」。`/admin` 由 hub 接管；站点关闭公开页时，访客只会看到登录卡。

## 兼容与降级

| 遇到 | 主题怎么办 |
| --- | --- |
| 无&nbsp;WebGL2 | 3D 起不来时自动降级为探针列表（同一套数据层 + HUD，不下载 3D 引擎）；深链、`Tab` / `Esc`、图表都还在 |
| 省流量 | `?lite=1` 或 Save-Data：DPR 锁 1、关阴影、跳过纯装饰模型；关键替换模型照旧 |
| 减弱动效 | 停羽毛、扬尘、鸭子 / 蝴蝶 / 鸟 / 云 / 风车；玩家与鸡的动作不变 |
| 子路径 | 不支持反代到 `/monitor/`：`<base href="/">` 要求主题挂在站点根目录 |

> 每次打开都会有一次 304 往返：hub 对外部主题的静态文件是 `no-cache` + ETag（hub 的策略，不是主题漏配）。

## 季节

草色、地面、作物、秋天的落叶与南瓜、冬天的菜园休耕与冷光都跟着季节走。**默认固定「秋」**
（画面最亮、装饰最全，不会在 12 月 1 日整站变灰）；想按月份换季就在后台把「季节」改成「自动」。
判定优先级从高到低：

1. 网址 `?season=spring|summer|autumn|winter` —— 调试 / 截图 / 分享某季用，只影响这一次加载；
2. 后台「主题设置 → 季节」的固定档（存 hub 的 `/api/themes/niwatori/config`）；
3. 仅当后台选「自动」时：按**访客浏览器本地月份** —— 3–5 春 / 6–8 夏 / 9–11 秋 / 12–2 冬，
   即本地时间每月 1 日 0 点换季。

季节只影响观感，数据与玩法不变；判定在 `dist/js/season.js`，`npm run check` 会验映射表、优先级
与默认值。

## 画面

- **天空**：三段渐变 + 太阳方向色偏（朝阳侧地平线暖、背面冷）+ 低模云（二十面体簇，自发光顶点渐变、收小抬高）+ 太阳光晕；四季白天各有色温（春清亮 / 夏通透 / 秋金黄 / 冬冷蓝）。
- **后处理**：HDR + 轻 bloom + ACES + 色彩分级 + 暗角 + 极轻颗粒 + 深度环境光遮蔽 + 风格化描边（`js/post.js`，可 `?post=0` 关，`?lite=1` 自动降级）。
- **光照**：太阳压低拉长影子、阴影强度 0.72、ACES 曝光 0.98 / 对比 1.08；白天 / 黄昏两套预设，按 `L` 切换时 1.2s 插值（减弱动效时直接到位）；黄昏也有四季色温。
- **贴图清晰度**：地面 / 土路 / 场院 / 菜畦都开了各向异性过滤（上限 8），地面贴图 1024² 且无缝，掠射角不再糊成一片。
- **草地**：草丛成簇（不是一根根孤立的草棍），草叶 5 片扇形；花成簇分布在出生点前方、菜园与围栏边（每季 3–4 种花色）；冬天只留枯黄草穗；草与花有轻微**风吹摆动**（顶点着色器，减弱动效时静止）。
- **模型**：鸡 / 鹅 / 鸭是圆润低模（球体躯干 + 圆锥 + 圆柱 + 平面着色）；看门狗是随包的 GLB 模型（带骨架，走路摆腿、摇尾巴，加载失败退回方块狗）。精细道具全部来自 Polyfork 免费低模（Cozy Farm 为主，冬季件来自 Alpine and Snow），统一 Lambert 暖色；同角色换上了更精细的版本：石井、水槽、柴堆、苹果树 / 李树果园、敞棚草料棚、邻居农舍；并加入了饲料袋、浇水壶、路牌、树桩、蘑菇、夏日向日葵、秋日南瓜、雪人、积雪柴堆、雪松与矮松（作物与冬季件只在对应季节加载；看门狗与驴去掉未使用的动画轨道，41 件共约 4.4 MB）。环境叙事道具：晾衣绳、池塘栈桥、果园木梯与果篮、门廊矮凳/木桶/雨靴、菜园标牌与种子袋。
- **加载页**：像素农场动画（鸡舍按真实模型进度搭起来）与新色板同色系，远景带风车剪影。
- **相机**：默认朝西北看向鸡舍主景，距离 6.8、俯角 0.33（竖屏 8.6）；名牌按相机距离自动缩小、贴近时淡出，手机上整体再小一档。
- **四季**：春天有粉色花树与花灌木、夏天黄昏有萤火虫、秋天金叶与落叶南瓜、冬天雪地/枯树/雪帽与结冰的池塘（见「季节」一节）。
- **可读性**：名牌只显示离镜头最近的几张（桌面 5 / 手机 3）；常态是紧凑牌（国旗 + 名字 + 双环），走到 4m 内才展开整张数据牌，扎堆时不再叠成一面墙。
- **季节粒子**：冬天飘雪、春天花瓣、秋天落叶（`js/weather.js`；减弱动效或省流量档自动关闭）。
- **冬天**：地面覆雪、阔叶树转枯、松树留绿带雪帽，屋顶 / 栅栏 / 草垛 / 石头 / 树冠盖雪、菜园覆雪休耕、菜园边有干草垛；精细雪人 / 积雪柴堆 / 雪松 / 矮松只在冬天加载（省流量档保留自建雪人）。
- **远景**：雾 46–142 + 双层远山脊 + 中景树线（针叶 / 阔叶混种，三层锥冠不再是一排单锥）+ 地平线云带；风车立在围栏外的山丘上，有石台基、八角塔身、平台栏杆、格栅帆叶与尾杆，叶片慢转（减弱动效时静止）；池塘水面有缓慢流动的波纹（冬天结冰）。

## 本地开发

```bash
npm run check        # 静态自检 + 脱敏 + 资产预算
npm run mock         # 假 hub：http://127.0.0.1:18099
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
