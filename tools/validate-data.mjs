// 数据完整性校验：schema 规则 + 基线口径 + TSV 快照比对。
// 退出码 0 通过；1 有错误。警告不阻断，但会打印。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateDataset, LEVELS, TYPES } from '../src/js/core/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const payload = JSON.parse(readFileSync(path.join(root, 'data', 'competitions.json'), 'utf8'));
const result = validateDataset(payload);

const errors = result.errors;
const warnings = result.warnings;

// 基线口径核对（来自 artifacts/baseline 实测）
const expectedLevels = { 国家级: 70, 省级: 20, 校内: 15, 行业级: 6, 待核实: 3 };
const expectedTypes = { 考试: 5, 竞赛: 109 };
const summary = {
  total: payload.items.length,
  byLevel: Object.fromEntries(LEVELS.map((l) => [l, payload.items.filter((i) => i.level === l).length])),
  byType: Object.fromEntries(TYPES.map((t) => [t, payload.items.filter((i) => i.type === t).length]))
};

for (const [level, n] of Object.entries(expectedLevels)) {
  if (summary.byLevel[level] !== n) errors.push(`级别「${level}」数量 ${summary.byLevel[level]}，基线为 ${n}`);
}
for (const [type, n] of Object.entries(expectedTypes)) {
  if (summary.byType[type] !== n) errors.push(`类型「${type}」数量 ${summary.byType[type]}，基线为 ${n}`);
}

// seq 必须覆盖 1..114
const seqs = payload.items.map((i) => i.seq).sort((a, b) => a - b);
for (let i = 1; i <= 114; i++) {
  if (seqs[i - 1] !== i) errors.push(`seq 缺失或乱序：应为 ${i}，实际 ${seqs[i - 1]}`);
}

console.log('=== 数据集校验 ===');
console.log('条目总数:', summary.total);
console.log('级别分布:', JSON.stringify(summary.byLevel));
console.log('类型分布:', JSON.stringify(summary.byType));
console.log('链接状态:', JSON.stringify(payload.meta.counts.byLinkStatus));

if (warnings.length) {
  console.log(`\n⚠ 警告 ${warnings.length} 条:`);
  warnings.forEach((w) => console.log('  - ' + w));
}
if (errors.length) {
  console.log(`\n✖ 错误 ${errors.length} 条:`);
  errors.forEach((e) => console.log('  - ' + e));
  process.exit(1);
}
console.log('\n✓ 校验通过');
