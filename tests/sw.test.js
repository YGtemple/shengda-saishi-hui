import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const swSrc = readFileSync(path.join(root, 'src', 'sw.js'), 'utf8');

// 提取 PRECACHE 数组字面量
const match = swSrc.match(/const PRECACHE = \[([\s\S]*?)\];/);
assert.ok(match, 'sw.js 中应存在 PRECACHE 清单');
const PRECACHE = [...match[1].matchAll(/'(\.\/[^']+)'/g)].map((m) => m[1]);

// 预缓存条目 → 仓库内实际文件路径
function resolveLocal(entry) {
  const rel = entry.replace(/^\.\//, '');
  if (rel === '') return path.join(root, 'src', 'index.html');
  if (rel === 'data/competitions.json') return path.join(root, 'data', 'competitions.json');
  // dataset.js 由构建从 data/competitions.json 生成到 www/js/，源数据在此核对
  if (rel === 'js/dataset.js') return path.join(root, 'data', 'competitions.json');
  if (rel.startsWith('icons/')) return path.join(root, 'src', rel);
  return path.join(root, 'src', rel);
}

test('PRECACHE 每条资源在仓库内真实存在', () => {
  for (const entry of PRECACHE) {
    const p = resolveLocal(entry);
    assert.ok(existsSync(p), `预缓存条目缺失文件：${entry} → ${path.relative(root, p)}`);
  }
});

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

test('src/ 下全部本地核心资源都在预缓存清单内', () => {
  const listed = new Set(PRECACHE);
  const candidates = [
    ...walk(path.join(root, 'src', 'js')),
    ...walk(path.join(root, 'src', 'css')),
    ...walk(path.join(root, 'src', 'icons')),
    path.join(root, 'src', 'index.html'),
    path.join(root, 'src', 'manifest.webmanifest')
  ];
  for (const file of candidates) {
    const rel = path.relative(root, file).replace(/^src\//, './');
    // dataset.js 由构建生成到 www/js，源目录不存在，不列入断言
    if (path.basename(file) === 'dataset.js') continue;
    assert.ok(listed.has('./' + rel) || listed.has(rel), `本地资源未预缓存：${rel}`);
  }
});

test('预缓存包含应用壳、数据集、全部 core 模块、视图与图标', () => {
  const must = [
    './index.html', './css/styles.css', './manifest.webmanifest', './data/competitions.json',
    './js/config.js', './js/app.js', './js/dataset.js',
    './js/core/rules.js', './js/core/filter.js', './js/core/status.js',
    './js/core/store.js', './js/core/exporter.js', './js/views/render.js',
    './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
  ];
  for (const m of must) assert.ok(PRECACHE.includes(m), `缺少预缓存：${m}`);
});

test('SW 缓存名带版本号，激活时清理旧缓存', () => {
  assert.match(swSrc, /const CACHE = 'sd-saishi-v[\d.]+';/);
  assert.ok(swSrc.includes('caches.delete'));
});
