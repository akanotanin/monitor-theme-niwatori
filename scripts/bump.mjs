// 版本号一次改齐：theme.json / package.json / theme-boot 的 V / 所有 ?v= ……（25+ 个文件）。
//
//   node scripts/bump.mjs 1.0.23
//
// 为什么需要它：版本号散在 20 多个模块的 import 后缀、index.html 的样式/脚本查询串、
// theme-boot.js 的 `const V`、theme.json、package.json、README 的包名里。check.mjs 只会
// **发现**不一致，不会帮你改齐；手工改 20 多处，漏一个就是「升级后浏览器混用新旧模块」。
//
// 只替换「当前版本」这一串：注释里写「旧版是 ?v=1.0.15」不会被误伤。
// 改完自动跑一遍 check，把「改漏/改多」交给已有的门禁兜底。
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

const next = String(process.argv[2] || '').trim().replace(/^v/, '');
if (!/^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.]+)?$/.test(next)) {
  console.error('用法: node scripts/bump.mjs <x.y.z>\n  例: node scripts/bump.mjs 1.0.23');
  process.exit(2);
}

const manifest = JSON.parse(await readFile(join(ROOT, 'theme.json'), 'utf8'));
const prev = String(manifest.version || '');
if (!/^\d+\.\d+\.\d+/.test(prev)) {
  console.error(`theme.json 的 version 不是语义化版本：${prev}`);
  process.exit(2);
}
if (prev === next) {
  console.log(`已经是 ${next}，无需改动`);
  process.exit(0);
}

const changed = [];
/** 把某个文件里所有「当前版本串」换成新版本；只在该文件确实出现时才写回。 */
async function rewrite(rel, transform) {
  const path = join(ROOT, rel);
  if (!existsSync(path)) return;
  const before = await readFile(path, 'utf8');
  const after = transform(before);
  if (after === before) return;
  await writeFile(path, after);
  if (!changed.includes(rel)) changed.push(rel);    // theme-boot 会被 ?v= 与 const V 各改一次，只报一遍
}

// 1) 清单
await rewrite('theme.json', (s) => s.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${next}"`));
await rewrite('package.json', (s) => s.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${next}"`));

// 2) dist 下所有模块 + index.html 的 ?v=
const walk = async (dir) => {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p));
    else if (/\.(js|mjs|html|css)$/i.test(e.name)) out.push(relative(ROOT, p).split('\\').join('/'));
  }
  return out;
};
const esc = prev.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const qv = new RegExp(`\\?v=${esc}(?![0-9A-Za-z.\\-])`, 'g');
for (const rel of await walk(DIST)) {
  await rewrite(rel, (s) => s.replace(qv, `?v=${next}`));
}

// 3) theme-boot 的 `const V = 'x.y.z'`（动态 import 用它拼查询串）
await rewrite('dist/js/theme-boot.js', (s) => s.replace(/const V = '[^']*'/, `const V = '${next}'`));

// 4) README 里的发布包名
await rewrite('README.md', (s) => s.replace(
  new RegExp(`monitor-theme-niwatori-${esc}\\.tar\\.gz`, 'g'),
  `monitor-theme-niwatori-${next}.tar.gz`,
));

console.log(`版本 ${prev} → ${next}`);
console.log(changed.length ? changed.map((f) => `  · ${f}`).join('\n') : '  （没有文件需要改）');
if (!changed.length) process.exit(1);

// 让 check.mjs 兜底：漏改的 ?v= / 清单不一致会直接报错
console.log('\n跑一遍自检确认没漏 …');
try {
  execFileSync(process.execPath, [join(ROOT, 'scripts/check.mjs')], { stdio: 'inherit' });
} catch {
  console.error('\n✗ 自检没通过：上面的文件里还有版本串没改齐');
  process.exit(1);
}
