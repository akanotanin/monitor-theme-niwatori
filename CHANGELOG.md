# 变更记录

完整的发布说明（每个版本的「变更 / 验证 / 安装」三段，以及回滚用的历史包）在
[GitHub Releases](https://github.com/akanotanin/monitor-theme-niwatori/releases)。

本文件从 1.0.23 起记录「改了什么、为什么」；更早的版本以 Releases 为准。

## 1.0.23 · 弱机与分发

### 可用性

- **没有 WebGL2 也能看数据**：3D 起不来时（无 WebGL2 / main.js 崩溃）不再只给一张锁屏，
  自动降级为探针列表 —— 复用数据层与 HUD，`/node/<id>` 深链、Tab/Esc、详情图表都还能用；
  降级路径不下载 three（`modulepreload` 改成有 WebGL2 才注入）。
- **`prefers-reduced-motion`**：停掉羽毛、扬尘、鸭子/蝴蝶/鸟/云/风车等装饰动效；
  玩家与鸡的动作不变。
- **省流量档**：`?lite=1`，或浏览器 Save-Data / `prefers-reduced-data` → DPR 锁 1、关阴影、
  跳过纯装饰模型（关键替换模型照旧）。
- **上下文丢失播报**：three 自己会恢复 GL 状态，但页面在丢失期间只是定格；现在补一条
  「正在恢复 / 已恢复」的播报，恢复时把帧时钟拨正。
- HUD 不再为几个数字 import 建模型的大白鹅/看门狗模块（抽出 `creatures.js`），
  无 3D 降级因此完全不依赖 three。

### 工程

- `.github/workflows/ci.yml`：`check` + 脱敏 + 打包可复现（两次 SHA-256 一致）+
  无 WebGL 降级（headless Chrome，10 项）。
- `.github/workflows/release-draft.yml`：打 `v*` tag 自动打包并开**草稿** release；
  发布说明仍由人补，打错 tag 只删草稿。
- `check.mjs` 增加资产预算：模型合计 / 单模型 / three / 国旗，把 1.0.22 的体积锁住
  （1.0.20 好不容易省下的 1.1 MB，之前没有任何门禁防回去）。
- `package.mjs` 把 gzip 头的 OS 字节固定为 255：Windows 本机与 Linux CI 打出的包
  内容一样、哈希却不同（zlib 按平台写 0/3），跨平台对账从此成立。
- `npm run bump <版本>`：一次改齐 theme.json / package.json / theme-boot 的 `V` /
  全部模块的 `?v=` / README 包名，改完自动跑 check。
- `npm run check:nogl`：新增的无 3D 降级验收（10 项，自带禁 WebGL 的 headless Chrome）。

### 文档

- README 补「兼容与降级」：根目录部署、无 WebGL、lite、reduced-motion、
  hub 对外部主题的 `no-cache` + ETag 策略。
- `index.html` 增加 `og:title` / `og:description` / `twitter:card`（分享卡片，不带图）。
