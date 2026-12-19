// 本地 Monitor hub 模拟服务：不上真站也能预览 / 验收这个主题。
//
//   node scripts/mock-hub.mjs                 # http://127.0.0.1:18099
//   node scripts/mock-hub.mjs --closed        # public_page=false（验收锁屏）
//   node scripts/mock-hub.mjs --sky dusk --season winter --xmas off --sound off
//
// 提供的接口（形状对齐极简探针 Monitor hub 的公开 API）：
//   GET /api/me                          站点名 / 登录状态 / public_page / history_days
//   GET /api/themes/niwatori/config    主题设置（后台「主题设置」存下来的值）
//   GET /api/nodes                       { nodes: [...] }
//   GET /api/nodes/<id>/metrics          历史曲线（?series=ping 时只回 ping）
//
// 静态文件从 dist/ 出；找不到的路径回 index.html（模拟 hub 的 SPA 回退）。

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const PORT = Number(arg('port', process.env.PORT || 18099));
const CLOSED = args.includes('--closed');
// 上游 v1.5.2 的 /api/me 恒返回 200（public_page 是个字段）；401 只出现在 nodes/config。
// --me-401 用来单独覆盖主题的「401 → 需要登录」分支。
const ME_401 = args.includes('--me-401');
const MOCK_429 = Number(arg('429', process.env.MOCK_429 || 0));   // 前 n 次 /api/nodes 回 429
let hits429 = 0;
const THEME_SKY = arg('sky', 'auto');             // auto | day | dusk
const THEME_SEASON = arg('season', 'auto');       // 默认与 theme.json 一致：auto（按访客月份）；可固定 spring|summer|autumn|winter
const THEME_XMAS = arg('xmas', 'auto');           // 圣诞装饰：auto（12/1–1/6）| on | off
const THEME_SOUND = arg('sound', 'on') !== 'off';
const THEME_DOGS = Number(arg('dogs', 1));        // 看门狗数量（≥2 用来验「多只狗共用同一个 GLB」的回归）
const SLOW_MS = Number(arg('slow', 0));           // /api/nodes 延迟多少毫秒回（验主题的请求超时）
const SLOW_TIMES = Number(arg('slow-times', 1));  // 前几次慢（默认只慢第一次：用来验「超时后能自恢复」）
let slowHits = 0;
const THEME_GEESE = Number(arg('geese', 2));
// pathname 是百分号编码的（仓库路径带空格/中文时全站 404）：必须用 fileURLToPath
const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// ---------- 假数据 ----------
const NODES = [
  { id: 1, name: '东京 · A1', region: 'JP', os: 'Debian GNU/Linux 12 (bookworm)', kernel: '6.1.0-54-amd64', arch: 'amd64', virt: 'kvm', cpu_name: 'AMD EPYC 7B13', cpu_cores: 4, mem_total: 8 * 1024 ** 3, swap_total: 2 * 1024 ** 3, disk_total: 80 * 1024 ** 3, public_remark: '月付 · 三网优化', price: 19.9, currency: 'CNY', billing_cycle: 'month', day_rx: 3.2 * 1024 ** 3, day_tx: 1.1 * 1024 ** 3 },
  { id: 2, name: '香港 · B2', region: 'HK', os: 'Ubuntu 24.04 LTS', kernel: '6.8.0-45-generic', arch: 'amd64', virt: 'kvm', cpu_name: 'Intel Xeon Platinum 8358', cpu_cores: 2, mem_total: 4 * 1024 ** 3, swap_total: 0, disk_total: 40 * 1024 ** 3, public_remark: '', price: 9.9, currency: 'CNY', billing_cycle: 'month', day_rx: 0.8 * 1024 ** 3, day_tx: 0.3 * 1024 ** 3 },
  { id: 3, name: '洛杉矶 · C3', region: 'US', os: 'AlmaLinux 9.4', kernel: '5.14.0-427', arch: 'amd64', virt: 'kvm', cpu_name: 'AMD EPYC 7763', cpu_cores: 8, mem_total: 16 * 1024 ** 3, swap_total: 4 * 1024 ** 3, disk_total: 160 * 1024 ** 3, public_remark: '大流量 · 回程 CN2', price: 49, currency: 'CNY', billing_cycle: 'year', day_rx: 12 * 1024 ** 3, day_tx: 4 * 1024 ** 3 },
  { id: 4, name: '法兰克福 · D4', region: 'DE', os: 'Debian GNU/Linux 11 (bullseye)', kernel: '5.10.0-32-amd64', arch: 'amd64', virt: 'none', cpu_name: 'Intel Xeon E5-2680 v4', cpu_cores: 2, mem_total: 2 * 1024 ** 3, swap_total: 1 * 1024 ** 3, disk_total: 20 * 1024 ** 3, public_remark: '年付 · 存储型', price: 12, currency: 'CNY', billing_cycle: 'year', day_rx: null, day_tx: null },
  { id: 5, name: '新加坡 · E5', region: 'SG', os: 'Rocky Linux 9.4', kernel: '5.14.0-427', arch: 'arm64', virt: 'kvm', cpu_name: 'Ampere Altra', cpu_cores: 4, mem_total: 8 * 1024 ** 3, swap_total: 0, disk_total: 60 * 1024 ** 3, public_remark: '', price: 22, currency: 'CNY', billing_cycle: 'month', day_rx: null, day_tx: null },
  { id: 6, name: '广州 · F6', region: 'CN', os: 'Debian GNU/Linux 12 (bookworm)', kernel: '6.1.0-30-amd64', arch: 'amd64', virt: 'none', cpu_name: 'Intel Xeon E3-1275 v6', cpu_cores: 8, mem_total: 32 * 1024 ** 3, swap_total: 2 * 1024 ** 3, disk_total: 500 * 1024 ** 3, public_remark: '家宽 · 大硬盘', price: 0, currency: 'CNY', billing_cycle: '', day_rx: 20 * 1024 ** 3, day_tx: 9 * 1024 ** 3 },
  // 超长名字：卡片名字必须省略号截断，不能把卡片/列表撑出横向滚动
  { id: 7, name: '达拉斯 · 一个名字特别特别长的节点用来测试截断', region: 'US', os: 'Debian GNU/Linux 13 (trixie)', kernel: '6.12.0-8-amd64', arch: 'amd64', virt: 'kvm', cpu_name: 'AMD EPYC 9654', cpu_cores: 4, mem_total: 16 * 1024 ** 3, swap_total: 0, disk_total: 200 * 1024 ** 3, public_remark: '名字很长很长很长很长很长很长很长很长很长很长很长很长很长', price: 30, currency: 'USD', billing_cycle: 'month', day_rx: 1.4 * 1024 ** 3, day_tx: 0.6 * 1024 ** 3 },
];

const ONLINE = new Set([1, 2, 3, 6, 7]);

function metricsFor(node, t = Date.now()) {
  const i = node.id - 1;
  const wave = Math.abs(Math.sin(t / 40000 + i * 1.7));
  const hot = node.id === 3;
  const cpu = hot ? 78 + 12 * Math.sin(t / 9000) : 4 + 40 * wave;
  const mem = node.mem_total * (0.28 + 0.45 * Math.abs(Math.sin(t / 60000 + i)));
  return {
    uptime: Math.round(86400 * (3 + i) + (t % 60000) / 1000),
    cpu: Math.round(cpu * 10) / 10,
    load: [0.4 + wave, 0.3 + wave * 0.8, 0.2 + wave * 0.6],
    mem_total: node.mem_total,
    mem_used: Math.round(mem),
    disk_total: node.disk_total,
    disk_used: Math.round(node.disk_total * (0.31 + i * 0.05)),
    net_rx: Math.round(900e3 + 500e3 * Math.abs(Math.cos(t / 27000 + i))),
    net_tx: Math.round(120e3 + 90e3 * Math.abs(Math.sin(t / 30000 + i))),
    total_rx: (12 + i * 3) * 1024 ** 3,
    total_tx: (3 + i) * 1024 ** 3,
    month_rx: (1.2 + i * 0.4) * 1024 ** 3,
    month_tx: (0.4 + i * 0.1) * 1024 ** 3,
    swap_total: node.swap_total,
    swap_used: node.swap_total ? Math.round(node.swap_total * 0.12) : 0,
    tcp: 120 + i * 40,
    udp: 20 + i * 7,
    procs: 90 + i * 17,
  };
}

const nowSec = () => Math.floor(Date.now() / 1000);

function nodeView(node) {
  const online = ONLINE.has(node.id);
  const m = online ? metricsFor(node) : null;
  return {
    id: node.id,
    name: node.name,
    sort: node.id,
    public: true,
    online,
    country: node.region,
    public_remark: node.public_remark,
    last_seen: online ? nowSec() : nowSec() - 3600 * 7,
    last_seen_ago: online ? 0 : 3600 * 7,
    metrics: m,
    os: node.os,
    kernel: node.kernel,
    arch: node.arch,
    virt: node.virt,
    cpu_name: node.cpu_name,
    cpu_cores: node.cpu_cores,
    mem_total: node.mem_total,
    swap_total: node.swap_total,
    disk_total: node.disk_total,
    price: node.price,
    currency: node.currency,
    billing_cycle: node.billing_cycle,
    expires_at: new Date(Date.now() + 86400e3 * (30 + node.id * 5)).toISOString(),
    expires_in: 30 + node.id * 5,
    traffic_limit: (node.id === 4 ? 0 : (node.id === 3 ? 4 : node.id === 6 ? 5 : 100)) * 1024 ** 3,
    traffic_mode: 'sum',
    traffic_base: 1024,
    traffic_reset_day: 1,
    total_rx: m ? m.total_rx : 0,
    total_tx: m ? m.total_tx : 0,
    month_rx: m ? m.month_rx : 0,
    month_tx: m ? m.month_tx : 0,
    month_used: m ? m.month_rx + m.month_tx : 0,
    day_rx: node.day_rx,
    day_tx: node.day_tx,
  };
}

// 九个探测任务：三个地区 × 三网 —— 和真实站点一样（每网不止一个任务），
// 用来验证「三网」那一行是按运营商归并、而不是把前三个任务原样铺开。
const PING_TASKS = [
  { id: 1, name: '北京电信' }, { id: 2, name: '北京联通' }, { id: 3, name: '北京移动' },
  { id: 4, name: '上海电信' }, { id: 5, name: '上海联通' }, { id: 6, name: '上海移动' },
  { id: 7, name: '广州电信' }, { id: 8, name: '广州联通' }, { id: 9, name: '广州移动' },
];

function pingSeries(nodeId, hours = 1, t = Date.now()) {
  const step = 60 * 1000;
  const since = t - hours * 3600 * 1000;
  const ping = [];
  const loss = {};
  for (const task of PING_TASKS) {
    let lost = 0, total = 0;
    const base = 60 + (task.id % 3) * 55 + (nodeId % 3) * 8;
    for (let ts = since; ts <= t; ts += step) {
      const wave = 30 * Math.sin(ts / 900000 + task.id + nodeId);
      let v = Math.round(base + wave + (Math.random() * 14 - 7));
      // 节点 2（香港）对联通丢包多一点；节点 3 偶尔掉一点；其余基本不丢
      const p = task.id === 8 && nodeId === 2 ? 0.08 : (nodeId === 3 && task.id % 3 === 2 ? 0.01 : 0);
      if (p && Math.random() < p) v = -1;
      total += 1;
      if (v < 0) { lost += 1; ping.push({ task_id: task.id, ts: Math.floor(ts / 1000), latency: null }); }
      else ping.push({ task_id: task.id, ts: Math.floor(ts / 1000), latency: v });
    }
    // 真实 hub 只把「有丢包」的任务放进 loss：0 丢包的任务这里根本没有键。
    // 卡片要能在这个前提下显示 0%，不能一律当成「没数据」。
    const pct = total ? Math.round(lost / total * 1000) / 10 : 0;
    if (pct > 0) loss[task.id] = pct;
  }
  return { ping, probes: Object.fromEntries(PING_TASKS.map((t2) => [t2.id, t2.name])), loss };
}

function loadRows(hours = 24, t = Date.now()) {
  const step = 5 * 60 * 1000;
  const rows = [];
  for (let ts = t - hours * 3600 * 1000; ts <= t; ts += step) {
    const k = Math.abs(Math.sin(ts / 500000));
    rows.push({
      ts: Math.floor(ts / 1000),
      cpu: 8 + 60 * k,
      load: [0.4 + 1.4 * k, 0.3 + 1.1 * k, 0.2 + 0.9 * k],
      mem_total: 8 * 1024 ** 3,
      mem_used: 2 * 1024 ** 3 + 3 * 1024 ** 3 * k,
      swap_total: 2 * 1024 ** 3,
      swap_used: 0.2 * 1024 ** 3,
      disk_total: 80 * 1024 ** 3,
      disk_used: 20 * 1024 ** 3,
      net_rx: 800e3 + 400e3 * k,
      net_tx: 200e3 + 100e3 * k,
      tcp: Math.round(100 + 40 * k),
      udp: 20,
      procs: 120,
    });
  }
  return rows;
}

const json = (res, body, status = 200) => {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store' });
  res.end(data);
};

function api(req, res, pathname, query) {
  if (pathname === '/api/me') {
    // 真 hub（v1.5.2）关了公开页时 /api/me 仍是 200，只是 public_page:false；
    // 主题的「401 → 需要登录」分支用 --me-401 单独覆盖。
    if (ME_401) return json(res, { error: 'unauthorized' }, 401);
    return json(res, {
      authed: false,
      github: false,
      site_name: '示例站点',
      public_page: !CLOSED,
      history_days: 30,
    });
  }
  if (pathname === '/api/themes/niwatori/config') {
    if (CLOSED) return json(res, { error: 'unauthorized' }, 401);
    return json(res, {
      showWeb: true,
      geese: THEME_GEESE,
      dogs: THEME_DOGS,
      hotCpu: 55,
      hotMem: 85,
      hotMax: 0,
      season: THEME_SEASON,
      xmas: THEME_XMAS,
      sky: THEME_SKY,
      sound: THEME_SOUND,
    });
  }
  if (pathname === '/api/nodes') {
    if (CLOSED) return json(res, { error: 'unauthorized' }, 401);
    // 慢响应：模拟「连接建好但迟迟不回包」的反代。主题必须在 8 秒后自己超时，然后还能恢复轮询。
    if (SLOW_MS > 0 && slowHits < SLOW_TIMES) {
      slowHits++;
      return void setTimeout(() => json(res, NODES.map(nodeView)), SLOW_MS);
    }
    // MOCK_429=n：前 n 次 /api/nodes 回 429，用来验证主题在站点限流时的退避重试
    if (MOCK_429 && hits429 < MOCK_429) { hits429++; return json(res, { error: 'rate limited' }, 429); }
    // ★ 真 hub 的 /api/nodes 是**数组**：主题的数组分支以前从没被 mock 验收过
    return json(res, NODES.map(nodeView));
  }
  const m = pathname.match(/^\/api\/nodes\/(\d+)\/metrics$/);
  if (m) {
    if (CLOSED) return json(res, { error: 'unauthorized' }, 401);
    const id = Number(m[1]);
    if (!NODES.some((n) => n.id === id)) return json(res, { error: 'not found' }, 404);
    const hours = Math.max(1, Math.min(30 * 24, Number(query.get('hours') || 1)));   // history_days=30
    // 真 hub 会按 points 抽稀：这里也做一遍，别让主题的「points 参数」在 mock 上永远无效
    const points = Math.max(10, Math.min(4000, Number(query.get('points') || 0) || 0));
    const every = (arr) => {
      if (!points || arr.length <= points) return arr;
      const step = Math.ceil(arr.length / points);
      return arr.filter((_, i) => i % step === 0);
    };
    const ping = pingSeries(id, Math.min(hours, 24));
    ping.ping = every(ping.ping);
    if (query.get('series') === 'ping') return json(res, ping);
    return json(res, { metrics: every(loadRows(hours)), ...ping });
  }
  return json(res, { error: `mock: 没有这个接口 ${pathname}` }, 404);
}

// ---------- 静态文件 ----------
const indexPath = join(ROOT, 'index.html');
async function serveStatic(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    // 畸形百分号编码（GET /%zz）：回 400，别让整个 mock 进程崩掉
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('bad request');
    return true;
  }
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const full = normalize(join(ROOT, rel));
  if (!full.startsWith(normalize(ROOT))) return null;
  try {
    const st = await stat(full);
    if (!st.isFile()) return null;
    const body = await readFile(full);
    res.writeHead(200, { 'content-type': MIME[extname(full).toLowerCase()] || 'application/octet-stream', 'content-length': body.length });
    res.end(body);
    return true;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  // ★ Host 头是客户端可控的：以前直接拼进 new URL 的 base，
  //   发一个 `Host: [` 就抛 ERR_INVALID_URL → async 回调里未捕获 → **整个进程退出**。
  //   本服务不需要绝对 URL，固定 base 即可（顺带少一个攻击面）。
  res.on('error', () => { /* 客户端提前断开：别让它变成未捕获异常 */ });
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) return api(req, res, url.pathname, url.searchParams);
    const hit = await serveStatic(res, url.pathname);
    if (hit) return;
    // SPA 回退：/nodes、/node/1 这类没有扩展名的路径都回 index.html
    if (!extname(url.pathname)) {
      const body = await readFile(indexPath);
      res.writeHead(200, { 'content-type': MIME['.html'], 'content-length': body.length, 'cache-control': 'no-store' });
      return res.end(body);
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (e) {
    // 兜底：单次请求的任何异常都不许打死本地验收服务
    try {
      if (!res.headersSent) res.writeHead(400, { 'content-type': MIME['.json'] });
      res.end(JSON.stringify({ error: 'mock: bad request' }));
    } catch { /* 连接已经没了 */ }
    console.warn('[mock-hub] 请求处理出错：', String((e && e.message) || e));
  }
});

// 端口占用之类也别抛裸栈；进程级兜底避免「一个坏请求打死服务」
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error(`✗ 端口 ${PORT} 已被占用（换 --port，或先关掉已运行的那个 mock-hub）`);
    process.exit(2);
  }
  console.error('[mock-hub] server error:', e);
  process.exit(1);
});
process.on('uncaughtException', (e) => console.error('[mock-hub] 未捕获异常（服务继续）：', e));
process.on('unhandledRejection', (e) => console.error('[mock-hub] 未处理的 Promise 拒绝（服务继续）：', e));

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock Monitor hub → http://127.0.0.1:${PORT}/  (dist: ${ROOT})`);
  console.log(`设置：sky=${THEME_SKY} season=${THEME_SEASON} xmas=${THEME_XMAS} sound=${THEME_SOUND ? 'on' : 'off'}${CLOSED ? ' public_page=false' : ''}${ME_401 ? ' /api/me=401' : ''}`);
});
