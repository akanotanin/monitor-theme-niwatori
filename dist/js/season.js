// 季节判定（纯函数，不碰 DOM / three —— 所以 check.mjs 能在 Node 里直接 import 验）。
//
// 只影响观感：地面基色、草簇、作物、灌木/山色、秋天的落叶与南瓜、冬天菜园休耕与冷光。
// 监控数据、HUD、玩法都不受季节影响。
//
// 优先级（高 → 低）：
//   1. 网址 ?season=spring|summer|autumn|winter —— 调试、截图、临时给某个季节用；
//   2. 后台「主题设置 → 季节」的固定档（theme.json 的 config，存 hub 的 /api/themes/<short>/config）；
//   3. 自动：按**访客浏览器本地月份**（3~5 春 / 6~8 夏 / 9~11 秋 / 12~2 冬）。
//
// 为什么独立成一个模块：world.js 需要它，check.mjs 需要在不加载 three/DOM 的前提下验它；
// 而且「?season=constructor 这种原型键」的坑只在一个地方挡一次就够。

/** 四个季节键（与 theme.json 的 select 选项、SEASON_PALETTE 的键一致）。 */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

/**
 * 月份（0–11，来自 Date#getMonth）→ 季节。
 * 12、1、2 月 = 冬；3、4、5 = 春；6、7、8 = 夏；9、10、11 = 秋。
 * 于是换季时刻是本地时间每月 1 日 00:00（12 月 1 日入冬、3 月 1 日回春）。
 */
export function seasonOfMonth(m) {
  const month = Number.isInteger(m) ? m : Number(m);
  if (!Number.isFinite(month)) return 'autumn';
  return (month <= 1 || month >= 11) ? 'winter' : month <= 4 ? 'spring' : month <= 7 ? 'summer' : 'autumn';
}

/** 只认四个季节键；其它值（含 'auto'、中文、'constructor' 这类原型键、非字符串）→ '' */
export function asSeason(v) {
  return typeof v === 'string' && SEASONS.includes(v) ? v : '';
}

/**
 * 解析最终季节：?season= > 后台设置 > 按月份自动。
 * @param {{query?: string, setting?: string, month?: number, now?: Date}} [opts]
 *   query   ?season= 的原始值（可为空）
 *   setting 后台设置的值（'auto' 或四个季节之一）
 *   month   0–11；不传则用 now 的本地月份
 *   now     便于测试注入的“当前时间”
 * @returns {'spring'|'summer'|'autumn'|'winter'}
 */
export function resolveSeason({ query, setting, month, now = new Date() } = {}) {
  const m = Number.isInteger(month) ? month : now.getMonth();
  return asSeason(query) || asSeason(setting) || seasonOfMonth(m);
}

/**
 * 圣诞档期：访客本地 12 月 1 日 – 1 月 6 日（含 1 月 6 日，三王节）。
 * 不传 now 时用浏览器本地时间。坏 Date（NaN）一律返回 false，不误开圣诞档。
 */
export function isXmasDate(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const m = d.getMonth(), day = d.getDate();
  if (!Number.isFinite(m) || !Number.isFinite(day)) return false;
  return m === 11 || (m === 0 && day <= 6);
}

/** 圣诞装饰的三档设置（与 theme.json 的 select 选项、theme-boot 的 pickSettings 一致）。 */
export const XMAS_SETTINGS = ['auto', 'on', 'off'];

/**
 * 解析圣诞装饰是否开启：
 *   1. 只在冬季（见 resolveSeason）出现 —— 春/夏/秋一律 false；
 *   2. 网址 ?xmas=1|on|true 或 ?xmas=0|off|false —— 临时覆盖（调试 / 截图 / 分享）；
 *   3. 后台「圣诞装饰」的 on / off 固定档；
 *   4. auto（默认）：按访客本地日期 12 月 1 日 – 1 月 6 日。
 * @param {{query?: string, setting?: string, season?: string, now?: Date}} [opts]
 * @returns {boolean}
 */
export function resolveXmas({ query, setting, season, now = new Date() } = {}) {
  if (season !== 'winter') return false;
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (q === '1' || q === 'on' || q === 'true') return true;
  if (q === '0' || q === 'off' || q === 'false') return false;
  const s = typeof setting === 'string' ? setting.trim().toLowerCase() : '';
  if (s === 'on' || s === 'true' || s === '1') return true;
  if (s === 'off' || s === 'false' || s === '0') return false;
  return isXmasDate(now);
}
