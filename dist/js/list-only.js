// 无 3D 降级：主程序（three + 农场）起不来时，仍然把监控数据做成一份能用的列表。
//
// 触发路径：theme-boot.js 的 import('./main.js') 失败 —— 没有 WebGL2、显卡驱动异常、
// three 模块被裁掉/缓存损坏。这时候访客来这个站的目的（这台服务器在不在、负载多少）
// 并不需要 3D：数据层（data.js）与 HUD（hud.js）都不依赖 three，直接复用。
//
// 与主题自己的 /nodes 路由相比，这里不做地址栏同步：降级模式是兜底，不是第二个产品，
// 少一层 History API 就少一处可能出错的地方。Tab / Esc / 🖥 仍然照常用。
import { Farm } from './data.js?v=1.0.23';
import { Hud } from './hud.js?v=1.0.23';

const $ = (id) => document.getElementById(id);

/**
 * @param {string} reason 失败原因（会写进说明卡，方便用户反馈）
 * @returns {Promise<{farm: import('./data.js').Farm, hud: any}>}
 */
export async function bootListOnly(reason = '') {
  const farm = new Farm();
  const hud = new Hud(farm);

  document.body.classList.add('ready', 'no-3d');
  // 玩法相关的卡片在列表模式下没有意义：访客数 / 血量卡 / 啄倒榜 / 操作提示 / 触屏按钮。
  // 「暴躁鸡」留着 —— 它仍然是数据（CPU / 内存超阈值的机器数）。
  $('visitors')?.closest('.stat')?.classList.add('hidden');
  $('me')?.classList.add('hidden');
  $('board')?.classList.add('hidden');
  $('hint')?.classList.add('hidden');
  $('touch')?.classList.add('hidden');

  // 说明卡：只在列表关着的时候出现，别挡着数据。
  const note = document.createElement('div');
  note.id = 'no3d';
  note.innerHTML = '<b>3D 农场没有启动</b><p></p><button type="button">打开探针列表</button>';
  const why = String(reason || '').slice(0, 160);
  note.querySelector('p').textContent = why
    ? `浏览器没能创建 3D 场景（${why}）。下面这份列表读的是同一套监控数据。`
    : '浏览器没能创建 3D 场景。下面这份列表读的是同一套监控数据。';
  note.querySelector('button').addEventListener('click', () => hud.showProbes());
  document.body.appendChild(note);

  const syncNote = () => note.classList.toggle('hidden', hud.probesOpen);
  const showProbes = hud.showProbes.bind(hud);
  const hideProbes = hud.hideProbes.bind(hud);
  hud.showProbes = (...a) => { showProbes(...a); syncNote(); };
  hud.hideProbes = (...a) => { hideProbes(...a); syncNote(); };

  farm.onChange(() => hud.updateCounters());
  hud.updateCounters();
  farm.start();

  // main.js 里的 Tab / Esc 处理器不在：这里补一份同样的语义（Tab 开关列表，Esc 详情→列表）。
  addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (hud.probesOpen) hud.hideProbes();
      else hud.showProbes();
    } else if (e.key === 'Escape' && hud.probesOpen) {
      hud.escProbes();
    }
  });

  hud.showProbes();
  syncNote();
  hud.banner('没有可用的 WebGL2：已切换到列表模式', 3600);
  document.title = `${(window.CP_THEME && window.CP_THEME.siteName) || 'Monitor'} · 探针列表`;

  // 深链 /node/<id>：列表先摆出来，等第一轮节点数据回来再换成详情（别停在空白上）。
  const m = location.pathname.match(/^\/node\/([^/]+)$/);
  if (m) {
    let key = m[1];
    try { key = decodeURIComponent(key); } catch { /* 保留原样 */ }
    const open = () => {
      const n = farm.nodes.find((x) => String(x.id) === key || (x.uuid && String(x.uuid) === key));
      if (n) hud.showDetail({ kind: 'probe', nodeId: n.id });
    };
    if (farm.nodes.length) open();
    else {
      const off = farm.onChange(() => {
        if (!farm.nodes.length) return;
        off();
        open();
      });
      setTimeout(() => { off(); open(); }, 9000);
    }
  }

  return { farm, hud };
}
