// 无 3D 降级验收：浏览器没有 WebGL2 时，主题仍然要给出一份可用的探针列表。
//
//   npm run mock                       # 另一个终端：假 hub :18099
//   npm run check:nogl                 # 自己起一个禁掉 WebGL 的 headless Chrome
//
// 断言的是真实行为，不是截图：
//   1. 页面进的是「列表降级」（body.no-3d），不是锁屏；
//   2. 列表里有卡片，且**没有**下载 three（降级路径不该把人没用的 671 KB 也拉下来）；
//   3. 列表关掉时出现说明卡，点按钮能再打开；
//   4. 点卡片能进详情，Esc 能回列表；
//   5. 全程无 console error / 未捕获异常。
//
// 前提与 check-loading 相同：BASE 上跑着 mock hub；不需要 GPU（本来就禁了 WebGL）。

import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, openSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CDP_PORT = Number(process.env.CDP_PORT || 9334);
const BASE = process.env.BASE || 'http://127.0.0.1:18099';
const OUT = process.env.OUT || join(tmpdir(), 'niwatori-nogl-check');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, pass, extra) {
  results.push(pass);
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${name}${extra === undefined ? '' : '  ' + JSON.stringify(extra)}`);
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.p = new Map(); this.h = new Map();
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) {
        const { resolve, reject } = this.p.get(m.id);
        this.p.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      } else if (m.method && this.h.has(m.method)) this.h.get(m.method)(m.params);
    });
  }
  on(k, f) { this.h.set(k, f); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.p.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.p.delete(id)) rej(new Error('timeout ' + method)); }, 30000);
    });
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const profile = join(OUT, 'prof-' + Date.now());
  const log = openSync(join(OUT, 'chrome.log'), 'w');
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox',
    // 禁掉硬件/软件两条 3D 路径：留下的才是「这台机器真的没有 WebGL2」
    '--disable-webgl', '--disable-webgl2', '--disable-3d-apis', '--disable-software-rasterizer',
    // 系统代理会把 127.0.0.1 也接走 → chrome-error://，所有断言一起变 null（踩过）
    '--no-proxy-server',
    '--window-size=1440,900', '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', log, log], windowsHide: true });
  closeSync(log);
  const cleanup = () => {
    try { chrome.kill(); } catch {}
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  process.on('exit', cleanup);
  setTimeout(() => { console.log('!! 超时'); cleanup(); process.exit(9); }, 120000);

  let targets = null;
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    try {
      const j = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      if (j?.length) { targets = j; break; }
    } catch { /* 还没起来 */ }
  }
  if (!targets) { console.log('!! Chrome 未启动'); process.exit(8); }
  const page = targets.find((t) => t.type === 'page') || targets[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  const cdp = new CDP(ws);

  const errors = [];
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') errors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    errors.push('EX: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 200));
  });

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });

  const ev = async (expr) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  };
  const nav = async (url) => { await cdp.send('Page.navigate', { url }).catch(() => {}); };

  // 0) 确认这套 Chrome 真的没有 WebGL2（否则后面的断言测的是正常路径）
  await nav(`${BASE}/?t=${Date.now()}`);
  await sleep(600);
  const noGL = await ev(`(() => { try { const c = document.createElement('canvas'); return !c.getContext('webgl2'); } catch { return true; } })()`);
  check('这套 Chrome 确实没有 WebGL2（测试前提）', noGL === true);

  // 1) 进入列表降级
  // ★ 分两步等：body.no-3d 是 theme-boot 立刻置上的，但卡片要等第一轮 /api/nodes 回来
  //   （Hub 的 CI runner 比本机慢，100 ms 时列表还是空的 —— 只等 no-3d 会把「数据没到」
  //   误判成「降级没渲染列表」）。
  let state = null;
  let seenNo3d = false;
  for (let i = 0; i < 160; i++) {
    await sleep(100);
    state = await ev(`(() => ({
      no3d: document.body.classList.contains('no-3d'),
      ready: document.body.classList.contains('ready'),
      lock: !!document.getElementById('theme-lock'),
      cards: document.querySelectorAll('#plist-body .pcard').length,
      open: !!document.querySelector('#plist:not(.hidden)'),
      title: document.title,
    }))()`).catch(() => null);
    if (state && state.no3d) seenNo3d = true;
    if (seenNo3d && state && state.open && state.cards > 0) break;
  }
  check('没有 WebGL2 时进的是列表降级，不是锁屏', seenNo3d && !state.lock, state && { no3d: state.no3d, lock: state.lock });
  check('列表自动打开且有卡片', !!state && state.open && state.cards > 0, state && { open: state.open, cards: state.cards });
  check('标题改成了探针列表', !!state && /探针列表/.test(state.title), state && state.title);

  // 2) 降级路径不该下载 three
  const three = await ev(`performance.getEntriesByType('resource').filter((r) => /three\\.module\\.min\\.js/.test(r.name)).length`);
  check('降级路径没有下载 three（不需要 671 KB 引擎）', three === 0, { three });

  // 3) 关掉列表 → 说明卡出现；按钮能再打开
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))`);
  await sleep(300);
  const closed = await ev(`(() => ({
    open: !!document.querySelector('#plist:not(.hidden)'),
    note: !!document.getElementById('no3d') && !document.getElementById('no3d').classList.contains('hidden'),
    btn: !!document.querySelector('#no3d button'),
  }))()`);
  check('Tab 关掉列表后出现说明卡', closed.open === false && closed.note && closed.btn, closed);
  await ev(`document.querySelector('#no3d button')?.click()`);
  await sleep(300);
  const reopened = await ev(`!!document.querySelector('#plist:not(.hidden)')`);
  check('说明卡上的按钮能把列表打开', reopened === true);

  // 4) 点卡片进详情，Esc 回列表
  await ev(`document.querySelector('#plist-body .pcard')?.click()`);
  let detail = null;
  for (let i = 0; i < 60; i++) {
    await sleep(100);
    detail = await ev(`(() => ({
      isDetail: document.getElementById('plist').classList.contains('is-detail'),
      visible: !!document.querySelector('#plist-detail:not(.hidden)'),
      title: document.getElementById('plist-title').textContent,
    }))()`).catch(() => null);
    if (detail && detail.isDetail && detail.visible) break;
  }
  check('点卡片能进详情', !!detail && detail.isDetail && detail.visible, detail && { title: detail.title });
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(300);
  const back = await ev(`(() => ({
    isDetail: document.getElementById('plist').classList.contains('is-detail'),
    cards: document.querySelectorAll('#plist-body .pcard').length,
  }))()`);
  check('Esc 从详情回列表', back.isDetail === false && back.cards > 0, back);

  // 5) 全程无 console error / 异常
  check('无 console error / 未捕获异常', errors.length === 0, errors.slice(0, 3));

  cleanup();
  const ok = results.every(Boolean);
  console.log(ok ? `\n✓ ${results.length}/${results.length} 通过` : `\n✗ ${results.filter((r) => !r).length} 项失败`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
