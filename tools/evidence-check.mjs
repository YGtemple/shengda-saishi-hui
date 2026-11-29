// 证据清单 / 轮次一致性校验（零依赖）：
// 核对仓库内 artifacts/ 门禁快照与 evidence-manifest.json 记录的数据集哈希、
// 计数、Node/E2E/a11y 结果、性能预算与 www 体积一致；APK 二进制可选核对。
// 用法：node tools/evidence-check.mjs ；任一硬不一致退出码 1。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'artifacts/evidence-manifest.json'), 'utf8'));

const failures = [];
const warnings = [];
const ok = [];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const readJson = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
function check(name, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) ok.push(`${name}: ${JSON.stringify(actual)}`);
  else failures.push(`${name}: 期望 ${JSON.stringify(expected)}，实测 ${JSON.stringify(actual)}`);
}

// 1. 数据集哈希 / 体积 / 条目数 / 状态与级别分布
const datasetBuf = readFileSync(path.join(root, manifest.dataset.path));
const dataset = JSON.parse(datasetBuf.toString('utf8'));
const items = Array.isArray(dataset.items) ? dataset.items : [];
const statusCounts = {};
const levelCounts = {};
for (const it of items) {
  const s = it.link && it.link.status;
  statusCounts[s] = (statusCounts[s] || 0) + 1;
  levelCounts[it.level] = (levelCounts[it.level] || 0) + 1;
}
check('数据集 SHA-256', sha256(datasetBuf), manifest.dataset.sha256);
check('数据集字节数', datasetBuf.length, manifest.dataset.bytes);
check('数据集条目数', items.length, manifest.dataset.items);
check('链接状态分布', statusCounts, manifest.dataset.counts);
check('级别分布', levelCounts, manifest.dataset.levelDistribution);

// 2. Node 测试计数（按 tests/*.test.js 内 `test(` 行统计）
const testsDir = path.join(root, 'tests');
let nodeTests = 0;
for (const f of readdirSync(testsDir).filter((x) => x.endsWith('.test.js'))) {
  const src = readFileSync(path.join(testsDir, f), 'utf8');
  nodeTests += (src.match(/^test\(/gm) || []).length;
}
check('Node 测试用例数', nodeTests, manifest.gates.node.tests);

// 3. E2E 快照
const e2e = readJson(manifest.gates.e2e.json);
check('E2E pass', e2e.pass, manifest.gates.e2e.pass);
check('E2E fail', e2e.fail, manifest.gates.e2e.fail);
check('E2E total', e2e.total, manifest.gates.e2e.total);

// 4. a11y 快照
const a11y = readJson(manifest.gates.a11y.json);
check('a11y 控件数', a11y.controls, manifest.gates.a11y.controls);
check('a11y 可聚焦数', a11y.raw && a11y.raw.focusableCount, manifest.gates.a11y.focusable);
check('a11y fails', (a11y.fails || []).length, manifest.gates.a11y.fails);
check('a11y warns', (a11y.warns || []).length, manifest.gates.a11y.warns);

// 5. 性能预算与 www 体积
const perfNode = readJson('artifacts/perf-node.json');
check('Node 预算通过', perfNode.budget && perfNode.budget.passed, manifest.gates.budget.node);
check('www 字节数', perfNode.wwwTotalBytes, manifest.gates.wwwTotalBytes);
check('www 文件数', (perfNode.wwwAssets || []).length, manifest.gates.wwwAssets);
check('Node 数据集字节数', perfNode.datasetBytes, manifest.dataset.bytes);
check('Node 条目数', perfNode.itemCount, manifest.dataset.items);

const perfBrowser = readJson('artifacts/perf-browser.json');
check('浏览器预算通过', perfBrowser.budget && perfBrowser.budget.passed, manifest.gates.budget.browser);
const perfNetwork = readJson('artifacts/perf-network.json');
check('弱网预算通过', perfNetwork.budget && perfNetwork.budget.passed, manifest.gates.budget.network);

// 6. APK（可选：二进制不随仓库分发；存在才核对哈希与体积）
const apkRel = manifest.apk.file;
const apkPath = path.join(root, apkRel);
if (existsSync(apkPath)) {
  const apkBuf = readFileSync(apkPath);
  check('APK SHA-256', sha256(apkBuf), manifest.apk.sha256);
  check('APK 字节数', apkBuf.length, manifest.apk.bytes);
} else {
  warnings.push(`APK 未随仓库分发（${apkRel} 不存在）；哈希以实现方 artifacts 归档为准：${manifest.apk.sha256}`);
}

const snapshotNote = manifest.snapshotRound ? `；门禁快照对应第 ${manifest.snapshotRound} 轮终态` : '';
console.log(`证据清单校验 · 第 ${manifest.round} 轮（${manifest.reviewDate}${snapshotNote}）`);
for (const line of ok) console.log(`  ✓ ${line}`);
for (const w of warnings) console.log(`  ⚠ ${w}`);
if (failures.length) {
  console.error(`\n✗ 不一致 ${failures.length} 项：`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`\n全部硬一致通过（${ok.length} 项）。`);
