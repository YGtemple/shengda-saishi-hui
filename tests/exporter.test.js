import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directoryCSV, directoryJSON, parseFavoriteBackup } from '../src/js/core/exporter.js';

function item(over = {}) {
  return {
    id: 'sd-001', seq: 1, type: '竞赛', name: '测试, 大赛"引号"', short: '测试',
    category: '会计学院', organizer: '测试学会', level: '国家级', orgType: 'x', orgTier: '部委',
    url: 'https://example.com', link: { status: 'ok', source: '成功', checkedAt: null, note: '' },
    levelBasis: '依据', note: null, stages: ['校级', '省级'], stageBasis: 'b', topLevel: '省级', evidence: 'e', ...over
  };
}

test('CSV 含表头且转义逗号/引号', () => {
  const csv = directoryCSV([item()]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0].split(',').length, 15);
  assert.ok(lines[1].includes('"测试, 大赛""引号"""'));
  assert.ok(lines[1].includes('校级 → 省级'));
});

test('directoryJSON 可回解析', () => {
  const payload = { meta: { schemaVersion: '1.0.0' }, items: [item()] };
  const back = JSON.parse(directoryJSON(payload));
  assert.equal(back.items.length, 1);
});

test('parseFavoriteBackup 合法备份', () => {
  const text = JSON.stringify({ version: 1, favorites: ['sd-001'], notes: { 'sd-001': 'n' } });
  const r = parseFavoriteBackup(text, ['sd-001']);
  assert.equal(r.ok, true);
  assert.deepEqual(r.favorites, ['sd-001']);
  assert.deepEqual(r.notes, { 'sd-001': 'n' });
});

test('parseFavoriteBackup 拒绝非法 JSON 与未知 id', () => {
  const bad = parseFavoriteBackup('not-json', ['sd-001']);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors[0].includes('JSON'));

  const unknown = parseFavoriteBackup(JSON.stringify({ favorites: ['sd-999'], notes: {} }), ['sd-001']);
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.some((e) => e.includes('sd-999')));
});

test('parseFavoriteBackup 拒绝数组与标量备份（非对象）', () => {
  const arr = parseFavoriteBackup('[1,2,3]', ['sd-001']);
  assert.equal(arr.ok, false);
  assert.deepEqual(arr.favorites, []);
  assert.deepEqual(arr.notes, {});
  const scalar = parseFavoriteBackup('"str"', ['sd-001']);
  assert.equal(scalar.ok, false);
  const num = parseFavoriteBackup('42', ['sd-001']);
  assert.equal(num.ok, false);
});

test('parseFavoriteBackup 过滤非字符串备注', () => {
  const r = parseFavoriteBackup(JSON.stringify({ favorites: [], notes: { 'sd-001': 123 } }), ['sd-001']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.notes, {});
});

test('parseFavoriteBackup 拒绝对象 / 数组 / 布尔 / 数字型状态取值', () => {
  const r = parseFavoriteBackup(
    JSON.stringify({ favorites: [], notes: {}, statuses: { 'sd-001': { v: '准备中' }, 'sd-002': ['想参加'], 'sd-003': 1, 'sd-004': true } }),
    ['sd-001', 'sd-002', 'sd-003', 'sd-004']
  );
  assert.equal(r.ok, false);
  assert.deepEqual(r.statuses, {});
  assert.equal(r.errors.length, 4);
});

test('parseFavoriteBackup 解析合法状态、拒绝未知 id 与非法取值', () => {
  const ok = parseFavoriteBackup(
    JSON.stringify({ favorites: [], notes: {}, statuses: { 'sd-001': '准备中' } }),
    ['sd-001']
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.statuses, { 'sd-001': '准备中' });

  const bad = parseFavoriteBackup(
    JSON.stringify({ favorites: [], notes: {}, statuses: { 'sd-001': '准备中', 'sd-999': '想参加', 'sd-002': '黑客状态' } }),
    ['sd-001', 'sd-002']
  );
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.statuses, { 'sd-001': '准备中' });
});
