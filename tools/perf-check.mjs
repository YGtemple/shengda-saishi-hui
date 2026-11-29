// 性能实测（Node 侧）：数据集解析、筛选、排序耗时与产物体积。
// 浏览器侧渲染耗时由无头 Chromium 冒烟记录，见 artifacts/perf-report.md。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyFilter, summarize, emptyFilter, sortItems } from '../src/js/core/filter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function time(fn, repeats) {
  const samples = [];
  for (let i = 0; i < repeats; i++) {
    const t0 = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((a, b) => a - b);
  return {
    repeats,
    minMs: +samples[0].toFixed(3),
    medianMs: +samples[Math.floor(samples.length / 2)].toFixed(3),
    maxMs: +samples[samples.length - 1].toFixed(3)
  };
}

const raw = readFileSync(path.join(root, 'data', 'competitions.json'), 'utf8');
const payload = JSON.parse(raw);
const items = payload.items;

const report = {
  datasetBytes: Buffer.byteLength(raw, 'utf8'),
  itemCount: items.length,
  timing: {
    jsonParse: time(() => JSON.parse(raw), 50),
    filterAll: time(() => applyFilter(items, emptyFilter()), 50),
    filterQuery: time(() => applyFilter(items, { ...emptyFilter(), q: '大学' }), 50),
    summarize: time(() => summarize(items), 50),
    sortByName: time(() => sortItems(items, 'name'), 50)
  },
  wwwAssets: []
};

// 回归预算（中位耗时，非单次离群值）：超出即在 budget.checks 标 passed=false，供评审对照。
const BUDGET = {
  itemCount: 114,
  datasetBytesMax: 131072,
  wwwTotalBytesMax: 350000,
  medianMs: { jsonParse: 2.0, filterAll: 1.0, filterQuery: 2.0, summarize: 1.0, sortByName: 3.0 }
};

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else report.wwwAssets.push({ file: path.relative(root, full), bytes: statSync(full).size });
  }
}
walk(path.join(root, 'www'));
report.wwwTotalBytes = report.wwwAssets.reduce((s, a) => s + a.bytes, 0);

const budgetChecks = [
  { name: '条目数', actual: report.itemCount, limit: BUDGET.itemCount, unit: '条', passed: report.itemCount === BUDGET.itemCount },
  { name: '数据集体积', actual: report.datasetBytes, limit: BUDGET.datasetBytesMax, unit: 'B', passed: report.datasetBytes <= BUDGET.datasetBytesMax },
  { name: 'www 产物体积', actual: report.wwwTotalBytes, limit: BUDGET.wwwTotalBytesMax, unit: 'B', passed: report.wwwTotalBytes <= BUDGET.wwwTotalBytesMax },
  ...Object.entries(BUDGET.medianMs).map(([key, limit]) => ({
    name: `${key} 中位耗时`, actual: report.timing[key].medianMs, limit, unit: 'ms', passed: report.timing[key].medianMs <= limit
  }))
];
report.budget = { passed: budgetChecks.every((c) => c.passed), checks: budgetChecks };

console.log(JSON.stringify(report, null, 2));
