// 浏览器验收：用 CDP 打开主题的真实路由，截图 + 读页面状态，顺便收集控制台/网络错误。
//
//   node scripts/cdp-verify.mjs                 # 默认连 127.0.0.1:9333，站点 http://127.0.0.1:18099
//   CDP_PORT=9333 BASE=http://127.0.0.1:18099 SHOTS=./shots node scripts/cdp-verify.mjs
//
// 前提：一个开着 --remote-debugging-port 的 Chrome（headless 也行），和一个跑着主题的静态站
// （本地用 scripts/mock-hub.mjs）。脚本不开浏览器 —— 浏览器由调用方起，见 README「本地开发」。

import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = Number(process.env.CDP_PORT || 9333);
const BASE = process.env.BASE || 'http://127.0.0.1:18099';
const SHOTS = process.env.SHOTS || './shots';

async function newTarget(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (!r.ok) throw new Error(`CDP /json/new ${r.status}`);
  return r.json();
}

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(JSON.stringify(m.error)));
        else resolve(m.result);
      } else if (m.method) {
        this.events.push(m);
        if (this.onEvent) this.onEvent(m);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }
      }, 20000);
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'evaluate failed');
    return r.result?.value;
  }
  async waitFor(expr, ms = 15000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      try { if (await this.eval(expr)) return true; } catch { /* 页面还没就绪 */ }
      await sleep(250);
    }
    return false;
  }
}

async function openPage(path, { width = 1440, height = 900, dpr = 1 } = {}, base = BASE) {
  const target = await newTarget('about:blank');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const s = new Session(ws);
  const problems = { console: [], exceptions: [], http: [] };
  s.onEvent = (m) => {
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.console.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      problems.exceptions.push(String(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 400));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      problems.console.push(`[log] ${m.params.entry.text}`.slice(0, 300));
    }
    if (m.method === 'Network.responseReceived') {
      const r = m.params.response;
      if (r.status >= 400) problems.http.push(`${r.status} ${r.url}`);
    }
    if (m.method === 'Network.loadingFailed' && !m.params.canceled) {
      problems.http.push(`FAILED ${m.params.errorText} ${m.params.requestId}`);
    }
  };

  await s.send('Page.enable');
  await s.send('Runtime.enable');
  await s.send('Log.enable');
  await s.send('Network.enable');
  await s.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: width < 600 });
  // 窄屏还必须是**真触屏**（pointer: coarse）：只设 mobile:true 时 body 不带 .touch、提示条还是键鼠版、
  // 摇杆/动作键也不出现 —— 那样测的只是「被压窄的桌面页」，不是手机界面。
  if (width < 600) await s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await s.send('Page.navigate', { url: base + path });
  await s.waitFor('document.readyState === "complete"', 20000);
  return { s, ws, target, problems };
}

async function shot(s, name) {
  mkdirSync(SHOTS, { recursive: true });
  const r = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = `${SHOTS}/${name}.png`;
  writeFileSync(file, Buffer.from(r.data, 'base64'));
  // 报告里只写仓库相对路径：绝对路径会带出本机用户名/目录结构（会被脱敏自检拦下）
  const rel = relative(process.cwd(), file).split('\\').join('/');
  return rel.startsWith('..') ? basename(file) : rel;
}

const results = [];
async function record(name, path, opts, checks) {
  const { s, ws, target, problems } = await openPage(path, opts);
  const ok = await s.waitFor('!!window.__probeTheme && window.__probeTheme.farm.nodes.length > 0', 15000);
  // 等模型到位再读状态：decorate 单个模型的超时是 7s，固定 sleep 会读到 pfTotal=0 假红。
  // ★ 1.0.21 起「关键换装」与「纯装饰」分两段完成：先等关键段（pfTotal），
  //   再等装饰段收尾（pfDecorDone 达到总数），否则会在装饰还没摆完时读到半成品。
  if (opts.waitModels) {
    await s.waitFor('window.__pfTotal > 0', 15000);
    await s.waitFor('!window.__pfDecorTotal || (window.__pfDecorDone || 0) >= window.__pfDecorTotal', 15000);
  }
  // 等两帧，让首屏淡入 / NPC 出生跑完
  await sleep(opts.wait ?? 1800);
  const state = ok ? await s.eval(`(() => {
    const p = window.__probeTheme;
    const body = document.body;
    return {
      path: location.pathname,
      body: body.className,
      paused: p.paused,
      nodes: p.farm.nodes.length,
      online: p.farm.onlineCount,
      npcs: p.npcs ? p.npcs.size : -1,
      kinds: p.npcs ? [...new Set([...p.npcs.values()].map(n => n.kind))].sort() : [],
      solo: !!p.solo,
      hudOpen: p.hud.probesOpen,
      detail: !document.getElementById('plist-detail')?.classList.contains('hidden'),
      cards: document.querySelectorAll('.pcard').length,
      canvases: document.querySelectorAll('#plist canvas').length,
      // 三网那一行：每个运营商一格（电信/联通/移动）；列表本身不能有横向溢出
      net: [...document.querySelectorAll('.pcard .pnet')].slice(0, 3)
        .map((n) => [...n.querySelectorAll('.net b')].map((b) => b.textContent)),
      overflow: (() => {
        const b = document.getElementById('plist-body');
        return b ? b.scrollWidth - b.clientWidth : null;
      })(),
      // 折线图必须按「CSS 宽 × dpr」出图（旧版位图写死 760px，被拉到面板宽度就是糊的）
      chart: (() => {
        const c = document.querySelector('#plist-detail canvas');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
        return { cssW: Math.round(r.width), bmpW: c.width, dpr, want: Math.round(r.width * dpr) };
      })(),
      title: document.title,
      models: !!(window.CP_THEME && window.CP_THEME.models),
      // 每只狗必须各自挂着自己的模型（共用同一个缓存 scene 时，后一只 add() 会把前一只的模型
      // 从它身上摘走 —— 后台把看门狗设成 2 只后，先建的那只只剩名牌，审查 H1）。
      // 1.4.3 起看门狗换回随包 GLB：核对「GLB 挂在 bodyG 上 + 骨架齐全 + 方块兜底已隐藏」，
      // 只看 fallback 不够 —— GLB 静默加载失败时 fallback 也会留着，狗会变成方块。
      dogs: p.npcs ? [...p.npcs.values()].filter((n) => n.kind === 'dog')
        .map((d) => ({
          model: !!d.chicken?.model,
          inBody: !!(d.chicken?.model && d.chicken.model.parent === d.chicken.bodyG),
          bones: d.chicken?.bones ? Object.values(d.chicken.bones).filter(Boolean).length : 0,
          fallbackHidden: !!(d.chicken?.fallback && d.chicken.fallback.visible === false),
        })) : [],
      dogCfg: (window.CP_THEME && Number(window.CP_THEME.dogs)) || 0,
      geese: p.npcs ? [...p.npcs.values()].filter((n) => n.kind === 'goose').length : 0,
      pfModels: window.__pfModels || 0,
      pfDecor: window.__pfDecor || 0,
      pfTotal: window.__pfTotal || 0,
      pfLog: (window.__pfLog || []).length,
      pfDecorTotal: window.__pfDecorTotal || 0,
      pfDecorDone: window.__pfDecorDone || 0,
      // 圣诞版冬季（1.10.0）：world.xmas 与 <html data-xmas> 一致（?xmas=1|0 > 后台 > 12/1–1/6）
      xmas: !!(p.world && p.world.xmas),
      xmasFlag: document.documentElement.dataset.xmas || '',
      // 雪盖：会摇摆的模型（树/向日葵/松树）各自挂局部雪盖子网格（userData.snowCap==='local'），
      // 否则树一晃叶子从静止的全局雪层里穿进穿出 → 雪一闪一闪（1.10.2 修的 bug）
      snow: (() => {
        let sway = 0, local = 0, global = 0;
        p.scene.traverse((o) => {
          if (o.userData && o.userData.sways) {
            sway++;
            if (o.children.some((c) => c.userData && c.userData.snowCap === 'local')) local++;
          }
          if (o.userData && o.userData.snowCap === 'global') global++;
        });
        return { sway, local, global };
      })(),
      // 果园木梯顶端到苹果树模型最近顶点的距离（必须插进树冠；1.6.0 换 GLB 树后曾虚接到 0.31m）
      ladderGap: (() => {
        const tip = p.world && p.world.ladderTip;
        if (!tip) return null;
        let tree = null;
        for (const o of p.scene.children) {
          if (o.type === 'Group' && Math.abs(o.position.x + 17.93) < 0.25 && Math.abs(o.position.z - 15.52) < 0.25) { tree = o; break; }
        }
        if (!tree) return -1;
        const v = new p.three.Vector3();
        let best = 1e9;
        tree.traverse((m) => {
          if (!m.isMesh || !m.geometry || !m.geometry.attributes || !m.geometry.attributes.position) return;
          const pos = m.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
            const d = Math.hypot(v.x - tip[0], v.y - tip[1], v.z - tip[2]);
            if (d < best) best = d;
          }
        });
        return +best.toFixed(2);
      })(),
      // HUD / 触屏控件实时盒子：用来卡宽度相关的重叠回归（1.10.3：窄桌面底部提示条压左下卡片、
      // 极窄手机动作键压摇杆；移动端还得确实是 .touch + 摇杆/动作键都露出）
      hud: (() => {
        const vis = (id) => {
          const e = document.getElementById(id);
          if (!e) return null;
          const cs = getComputedStyle(e);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n)) : null;
        };
        return {
          touch: document.body.classList.contains('touch'),
          topbar: vis('topbar'), board: vis('board'), me: vis('me'), hint: vis('hint'),
          footer: vis('theme-footer'), stick: vis('stick'), tbtns: vis('tbtns'),
        };
      })(),
      // 名牌避让（1.9.1 起）：可见名牌的屏幕矩形两两不许重叠（1px 容差），张数 ≤ K+1
      plates: (() => {
        const cam = p.camera;
        if (!cam) return null;
        const W = innerWidth, H = innerHeight;
        cam.updateMatrixWorld();
        const V = p.three.Vector3, wp = new V();
        const tanHalf = Math.tan(cam.fov * Math.PI / 360);
        const rs = [];
        const add = (s) => {
          if (!s || !s.visible || s.material.opacity < 0.6) return;
          s.getWorldPosition(wp);
          const cs = wp.clone().applyMatrix4(cam.matrixWorldInverse);
          const depth = -cs.z;
          if (depth <= 0.3) return;
          const ndc = wp.clone().project(cam);
          const cx = (ndc.x * 0.5 + 0.5) * W, cy = (-ndc.y * 0.5 + 0.5) * H;
          const ppu = (H * 0.5) / (depth * tanHalf);
          const hw = s.scale.x * ppu * 0.5, hh = s.scale.y * ppu * 0.5;
          rs.push({ cx, cy, x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh });
        };
        add(p.playerChicken && p.playerChicken.sprite);
        for (const n of p.npcs.values()) add(n.chicken && n.chicken.sprite);
        let overlaps = 0, clipped = 0;
        for (let i = 0; i < rs.length; i++) {
          // 贴边被屏幕切掉半截的名牌也算缺陷（1.10.3：整张名牌都必须留在屏内才给名额）
          if (rs[i].x0 < -1 || rs[i].x1 > W + 1 || rs[i].y0 < -1 || rs[i].y1 > H + 1) clipped++;
          for (let j = i + 1; j < rs.length; j++) {
            const a = rs[i], b = rs[j];
            if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1
              && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1) overlaps++;
          }
        }
        return { visible: rs.length, overlaps, clipped, offscreen: rs.filter((r) => r.cx < 0 || r.cx > W || r.cy < 0 || r.cy > H).length };
      })(),
    };
  })()`) : { error: 'theme never initialised' };
  const file = await shot(s, name);
  ws.close();
  fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
  const row = { name, path, ok, ...state, shot: file, problems };
  results.push(row);
  return row;
}

async function main() {
  const farm = await record('farm-desktop', '/', { width: 1440, height: 900, wait: 2500, waitModels: true });
  const farmDay = await record('farm-day', '/?light=day', { width: 1440, height: 900, wait: 2500, waitModels: true });
  const nodes = await record('nodes-desktop', '/nodes', { width: 1440, height: 900 });
  // 详情页按 2x 屏跑：折线图必须按 dpr 出图（1x 下「位图 760 被拉宽」也能蒙混过关）
  const detail = await record('detail-desktop', '/node/1', { width: 1440, height: 900, dpr: 2 });
  const mobile = await record('farm-mobile', '/', { width: 390, height: 844, dpr: 2, waitModels: true });
  // 手机上真的把列表打开：卡片文字不能被挤出去（长名字/长备注也不能把列表撑出横向滚动）
  const nodesMobile = await record('nodes-mobile', '/nodes', { width: 375, height: 780, dpr: 3 });
  // 圣诞版冬季：?xmas=1 必须在冬季出；?xmas=0 与春/夏/秋（哪怕 ?xmas=1）都不出
  const xmasOn = await record('xmas-winter', '/?season=winter&xmas=1&light=day', { width: 1440, height: 900, wait: 1800, waitModels: true });
  const snowWinter = await record('snow-winter', '/?season=winter&xmas=0&light=day', { width: 1440, height: 900, wait: 1600, waitModels: true });
  const xmasOff = await record('xmas-off', '/?season=winter&xmas=0&light=day', { width: 1440, height: 900, wait: 1200, waitModels: true });
  const xmasSpring = await record('xmas-spring', '/?season=spring&xmas=1&light=day', { width: 1440, height: 900, wait: 1200, waitModels: true });
  // 布局回归：1024×600 笔记本（提示条压左下卡片 / 署名）与 320×568 老手机（动作键压摇杆）
  const layout1024 = await record('layout-1024', '/?season=winter&xmas=1&light=day', { width: 1024, height: 600, wait: 1500 });
  const layout320 = await record('layout-320', '/?season=winter&xmas=1&light=day', { width: 320, height: 568, dpr: 2, wait: 1500 });

  // Tab 在农场 ⇄ 列表之间切地址
  {
    const { s, ws, target, problems } = await openPage('/', { width: 1440, height: 900 });
    await s.waitFor('!!window.__probeTheme', 15000);
    await sleep(1200);
    const diag0 = await s.eval(`(() => {
      window.__tabSeen = 0;
      addEventListener('keydown', (e) => { window.__tabSeen++; window.__tabCode = e.code; }, true);
      return { wrapped: String(window.__probeTheme.hud.showProbes).includes('native') === false, path: location.pathname };
    })()`);
    // 真键盘事件（CDP 注入的是可信事件，和用户按 Tab 等价）
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await sleep(900);
    const toNodes = await s.eval('({path: location.pathname, open: window.__probeTheme.hud.probesOpen, paused: window.__probeTheme.paused, seen: window.__tabSeen, code: window.__tabCode})');
    // 浏览器后退：应该回到农场（popstate → apply farm：恢复渲染、关面板）
    await s.eval('history.back()');
    await sleep(1200);
    const afterBack = await s.eval('({path: location.pathname, open: window.__probeTheme.hud.probesOpen, paused: window.__probeTheme.paused, body: document.body.className})');
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await sleep(900);
    const back = await s.eval('({path: location.pathname, open: window.__probeTheme.hud.probesOpen, paused: window.__probeTheme.paused, seen: window.__tabSeen})');
    const file = await shot(s, 'tab-toggle');
    ws.close();
    fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
    results.push({ name: 'tab-toggle', diag0, toNodes, afterBack, back, shot: file, problems });
  }

  // 详情里按 Tab → 回列表；再按浏览器后退 → 回农场
  {
    const { s, ws, target, problems } = await openPage('/node/1', { width: 1440, height: 900 });
    await s.waitFor('!!window.__probeTheme && !!document.querySelector("#plist-detail canvas")', 15000);
    await sleep(600);
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await sleep(700);
    const afterTab = await s.eval('({path: location.pathname, detail: !document.getElementById("plist-detail").classList.contains("hidden"), open: window.__probeTheme.hud.probesOpen})');
    const file = await shot(s, 'detail-tab-back');
    ws.close();
    fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
    results.push({ name: 'detail-tab-back', afterTab, shot: file, problems });
  }

  // 私有站点：引导层应该直接出锁屏，不去加载 3D
  let privateSite = null;
  if (process.env.PRIVATE_BASE) {
    const { s, ws, target, problems } = await openPage('/', { width: 1280, height: 800 }, process.env.PRIVATE_BASE);
    await sleep(2500);
    const state = await s.eval(`(() => {
      const lock = document.getElementById('theme-lock');
      return {
        lock: !!lock,
        title: lock ? lock.querySelector('h1')?.textContent : '',
        login: !!lock?.querySelector('a[href^="/admin"]'),
        theme: !!window.__probeTheme,
      };
    })()`);
    const file = await shot(s, 'private-lock');
    ws.close();
    fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
    privateSite = { ...state, shot: file, problems };
    results.push({ name: 'private-lock', ...privateSite });
  }

  const threeNet = (r) => Array.isArray(r.net) && r.net.length > 0
    && r.net.every((row) => Array.isArray(row) && row.join('/') === '电信/联通/移动');
  // 两个屏幕矩形是否重叠（都取 [x0,y0,x1,y1]；任一方不存在/隐藏算不重叠）
  const area = (a, b) => {
    if (!a || !b) return 0;
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    return w > 1 && h > 1 ? Math.round(w * h) : 0;
  };
  const noHudHit = (r) => {
    const h = r && r.hud;
    if (!h) return false;
    return area(h.topbar, h.board) === 0
      && area(h.me, h.hint) === 0 && area(h.me, h.footer) === 0
      && area(h.me, h.stick) === 0 && area(h.me, h.tbtns) === 0
      && area(h.stick, h.tbtns) === 0
      && area(h.hint, h.footer) === 0 && area(h.hint, h.me) === 0;
  };

  // 控制台异常 / 例外 / HTTP>=400 以前只写进 report.json，**不参与最终判定** ——
  // 任意 .glb、国旗 404，只要主题还能初始化，ok 仍是 true（坏资产能发布，审查 M13）。
  // 这里把预期内的噪音白名单掉（未登录时 /admin 的 401、图标探测的 404），其余一条都不放过。
  const EXPECT_HTTP = [/\/admin\b/, /\/favicon/i, /apple-touch-icon/i,
    // 真关了公开页的 hub：/api/me 与 /api/themes/<short>/config 本来就回 401（theme-boot 会渲染登录卡）
    /401 .*\/api\/me(?:\?|$)/, /401 .*\/api\/themes\/[^/]+\/config(?:\?|$)/];
  const EXPECT_LOG = [/Failed to load resource: the server responded with a status of 40[14]/i];
  const hunt = (r) => {
    const pr = r.problems || {};
    return {
      name: r.name,
      http: (pr.http || []).filter((u) => !EXPECT_HTTP.some((re) => re.test(u))),
      console: (pr.console || []).filter((t) => !EXPECT_LOG.some((re) => re.test(t))),
      exceptions: pr.exceptions || [],
    };
  };
  const noise = results.map(hunt).filter((x) => x.http.length || x.console.length || x.exceptions.length);

  const report = {
    base: BASE,
    farm, farmDay, nodes, detail, mobile, nodesMobile, xmasOn, xmasOff, xmasSpring, snowWinter, layout1024, layout320, privateSite,
    checks: results,
    errors: noise,
    ok: results.every((r) => r.ok !== false)
      && noise.length === 0
      // 模型必须一个不少：__pfModels 是「成功摆上去的数量」，以前只断言 > 10，
      // 而实际有 29 个模型 × 多处摆放 —— 24 个 404 也能通过（审查 M13）。
      // ★ 1.0.21 起 decorate 只等「关键换装」（PLAN）就揭幕，__pfTotal 是这批的数量；
      //   DECOR 纯装饰在后台继续，用 __pfDecorTotal/__pfDecorDone 单独核对。
      && farm.pfTotal > 0 && farm.pfDecor === farm.pfTotal && farm.pfLog === farm.pfTotal
      && (farm.pfDecorTotal === 0 || farm.pfDecorDone === farm.pfDecorTotal)
      // 狗：数量要对得上配置，且每只都必须挂着自己的 GLB 模型、骨架齐全、方块兜底已隐藏
      && farm.dogs.length === farm.dogCfg
      && farm.dogs.every((d) => d.model && d.inBody && d.fallbackHidden && d.bones >= 6)
      && farm.npcs > 0 && nodes.paused === true && detail.detail === true
      // 果园木梯：顶端必须插进苹果树冠（<=0.25m），0/-1 表示树没加载到或没暴露 tip
      && farm.ladderGap !== null && farm.ladderGap >= 0 && farm.ladderGap <= 0.25
      // 名牌：桌面最多 K(5)+玩家 = 6 张；可见名牌在屏幕上两两不重叠（1.9.1 屏幕空间避让）
      && farm.plates && farm.plates.overlaps === 0 && farm.plates.clipped === 0 && farm.plates.visible <= 6 && farm.plates.visible >= 1
      && farmDay.plates && farmDay.plates.overlaps === 0 && farmDay.plates.clipped === 0 && farmDay.plates.visible <= 6
      && mobile.plates && mobile.plates.overlaps === 0 && mobile.plates.clipped === 0 && mobile.plates.visible <= 6
      // 三网：一格一个运营商（以前三个任务全是电信时这里会是 电信/电信/电信）
      // 冬季雪盖：每棵会摆的树/松树都得有自己的局部雪盖（全成了静止全局雪层就会被摆动的叶子穿出）
      && snowWinter.snow.sway > 0 && snowWinter.snow.local === snowWinter.snow.sway && snowWinter.snow.global >= 1
      // 非冬季不该有雪盖
      && xmasSpring.snow.local === 0 && xmasSpring.snow.global === 0
      // 触屏手机：确实是 .touch（pointer: coarse）+ 摇杆/动作键都露出 + 提示条不显示，且互不压住
      && mobile.hud && mobile.hud.touch === true && !!mobile.hud.stick && !!mobile.hud.tbtns && mobile.hud.hint === null
      && noHudHit(mobile)
      // 布局回归：1024×600 提示条抬到左下卡片上方、不压署名；320×568 动作键不压摇杆；顶栏不压榜单
      && noHudHit(farm) && noHudHit(layout1024) && noHudHit(layout320)
      && layout320.hud && layout320.hud.touch === true && !!layout320.hud.stick && !!layout320.hud.tbtns
      // 圣诞版冬季：状态 + dataset 标记都要对；只有冬季才开
      && xmasOn.xmas === true && xmasOn.xmasFlag === '1'
      && xmasOff.xmas === false && xmasOff.xmasFlag === '0'
      && xmasSpring.xmas === false && xmasSpring.xmasFlag === '0'
      && threeNet(nodes) && threeNet(nodesMobile)
      // 列表不能横向溢出（长名字卡片曾把手机端卡片挤出面板）
      && nodes.overflow === 0 && nodesMobile.overflow === 0
      // 图表按 dpr 出图（留 5% 余量给取整）
      && detail.chart && detail.chart.bmpW >= detail.chart.want * 0.95
      && results.find((r) => r.name === 'tab-toggle')?.toNodes?.path === '/nodes'
      && results.find((r) => r.name === 'tab-toggle')?.afterBack?.path === '/'
      && results.find((r) => r.name === 'detail-tab-back')?.afterTab?.path === '/nodes'
      && (!privateSite || (privateSite.lock && privateSite.login && !privateSite.theme
        && /未对访客开放|需要登录/.test(privateSite.title || '')))
,
  };
  // 防御：报告里出现 Windows 用户目录就直接失败（以前 report 里带了本机路径）
  if (/[A-Za-z]:[\\/]{1,2}Users[\\/]/.test(JSON.stringify(report))) {
    console.error('✗ 报告里出现本机绝对路径（检查 SHOTS 与 shot() 的返回值）');
    process.exitCode = 1;
  }
  writeFileSync(`${SHOTS}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
