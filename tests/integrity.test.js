import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDataset, isSafeUrl } from '../src/js/core/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const payload = JSON.parse(readFileSync(path.join(root, 'data', 'competitions.json'), 'utf8'));

test('数据集整体校验通过', () => {
  const r = validateDataset(payload);
  assert.equal(r.ok, true, r.errors.join('\n'));
});

test('条目 114，id 与 seq 唯一，seq 覆盖 1..114', () => {
  assert.equal(payload.items.length, 114);
  const ids = payload.items.map((i) => i.id);
  const seqs = payload.items.map((i) => i.seq);
  assert.equal(new Set(ids).size, 114);
  assert.equal(new Set(seqs).size, 114);
  assert.deepEqual([...seqs].sort((a, b) => a - b), Array.from({ length: 114 }, (_, i) => i + 1));
});

test('基线口径：级别 70/20/15/6/3，类型 5/109', () => {
  const byLevel = {};
  const byType = {};
  for (const i of payload.items) {
    byLevel[i.level] = (byLevel[i.level] || 0) + 1;
    byType[i.type] = (byType[i.type] || 0) + 1;
  }
  assert.deepEqual(byLevel, { 国家级: 70, 省级: 20, 校内: 15, 行业级: 6, 待核实: 3 });
  assert.deepEqual(byType, { 考试: 5, 竞赛: 109 });
});

test('所有外链为 http/https 或空串', () => {
  for (const i of payload.items) assert.equal(isSafeUrl(i.url), true, `${i.id} ${i.url}`);
});

test('stages / stageBasis / topLevel 一致', () => {
  for (const i of payload.items) {
    if (i.stages && i.stages.length) {
      assert.ok(i.stageBasis, `${i.id} 缺 stageBasis`);
      assert.ok(i.topLevel && i.stages.includes(i.topLevel), `${i.id} topLevel 不一致`);
    } else {
      assert.equal(i.stageBasis, null);
      assert.equal(i.topLevel, null);
    }
  }
});

test('与基线 TSV 逐条一致：身份字段不变；链接仅在回填复核日期并有证据时允许修订', () => {
  const tsvText = readFileSync(path.join(root, 'data', 'baseline', '分类核对表.tsv'), 'utf8');
  const lines = tsvText.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const header = lines[0].split('\t');
  const tsv = new Map();
  for (const line of lines.slice(1)) {
    const cells = line.split('\t');
    const row = Object.fromEntries(header.map((h, idx) => [h, (cells[idx] || '').trim()]));
    tsv.set(Number(row['序号']), row);
  }
  assert.equal(tsv.size, 114);
  for (const item of payload.items) {
    const row = tsv.get(item.seq);
    assert.ok(row, `seq ${item.seq} 在 TSV 缺失`);
    assert.equal(item.name, row['条目全称']);
    assert.equal(item.level, row['级别']);
    assert.equal(item.category, row['归入分区']);
    assert.equal(item.organizer, row['主办单位']);
    const expectUrl = row['官方链接'] === '（无）' ? '' : row['官方链接'];
    if (item.link.checkedAt !== null) {
      // 第五轮起：经联网复核回填日期的条目允许修订链接，但必须挂证据台账
      assert.ok(typeof item.evidence === 'string' && item.evidence.trim(), `${item.id} 已复核但缺 evidence`);
      assert.match(item.link.checkedAt, /^\d{4}-\d{2}-\d{2}$/, `${item.id} checkedAt 格式非法`);
    } else {
      assert.equal(item.url, expectUrl, `${item.id} 未复核条目链接不应改动`);
    }
  }
});

test('未发现密钥 / 邮箱 / 手机号类敏感串', () => {
  const text = JSON.stringify(payload);
  assert.match(text, /^[^]*$/, 'scan');
  assert.equal(/sk-[A-Za-z0-9]{16,}/.test(text), false);
  assert.equal(/api[_-]?key\s*[:=]\s*\S+/i.test(text), false);
  assert.equal(/1[3-9]\d{9}/.test(text), false);
  // 邮箱仅在赛事主办方公开域名语境下才允许；基线审计记录无个人邮箱
  assert.equal(/[A-Za-z0-9._%+-]+@(?!neea|example)/.test(text), false);
});
