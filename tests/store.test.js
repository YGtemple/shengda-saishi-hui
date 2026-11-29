import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createMemoryAdapter } from '../src/js/core/store.js';

function setup() { return createStore(createMemoryAdapter()); }

test('收藏 toggle 往返', () => {
  const s = setup();
  assert.equal(s.isFavorite('sd-001'), false);
  assert.equal(s.toggleFavorite('sd-001'), true);
  assert.equal(s.isFavorite('sd-001'), true);
  assert.deepEqual(s.getFavoriteIds(), ['sd-001']);
  assert.equal(s.toggleFavorite('sd-001'), false);
  assert.deepEqual(s.getFavoriteIds(), []);
});

test('备注写入、清空与读取', () => {
  const s = setup();
  s.setNote('sd-001', '  准备简历材料  ');
  assert.equal(s.getNote('sd-001'), '准备简历材料');
  s.setNote('sd-001', '');
  assert.equal(s.getNote('sd-001'), '');
});

test('导出结构含版本、收藏、备注与跟进状态', () => {
  const s = setup();
  s.toggleFavorite('sd-001');
  s.setNote('sd-001', '备注');
  s.setStatus('sd-001', '准备中');
  const out = s.exportLocal();
  assert.equal(out.version, 2);
  assert.deepEqual(out.favorites, ['sd-001']);
  assert.deepEqual(out.notes, { 'sd-001': '备注' });
  assert.deepEqual(out.statuses, { 'sd-001': '准备中' });
});

test('跟进状态写入、清除与读取；非法取值被丢弃', () => {
  const s = setup();
  s.setStatus('sd-001', '想参加');
  assert.equal(s.getStatus('sd-001'), '想参加');
  s.setStatus('sd-001', '已报名');
  assert.equal(s.getStatus('sd-001'), '已报名');
  s.setStatus('sd-001', '作弊状态');
  assert.equal(s.getStatus('sd-001'), '已报名');
  s.setStatus('sd-001', '');
  assert.equal(s.getStatus('sd-001'), '');
  assert.deepEqual(s.getStatuses(), {});
});

test('损坏的状态 JSON 存储不抛异常，回退空集合', () => {
  const adapter = createMemoryAdapter();
  adapter.setItem('sd_status_v1', '{broken');
  const s = createStore(adapter);
  assert.deepEqual(s.getStatuses(), {});
});

test('状态条目含未知 id / 非法取值时被拒绝且不写入', () => {
  const s = setup();
  const result = s.importLocal(
    { favorites: [], notes: {}, statuses: { 'sd-001': '已参赛', 'sd-999': '想参加', 'sd-002': '黑客状态' } },
    ['sd-001', 'sd-002']
  );
  assert.equal(result.ok, false);
  assert.deepEqual(s.getStatuses(), { 'sd-001': '已参赛' });
});

test('合并模式保留本机状态，仅补缺失；覆盖模式替换状态', () => {
  const s = setup();
  s.setStatus('sd-old', '想参加');
  const merge = s.importLocal(
    { favorites: [], notes: {}, statuses: { 'sd-old': '已参赛', 'sd-002': '准备中' } },
    ['sd-old', 'sd-002'],
    'merge'
  );
  assert.equal(merge.ok, true);
  assert.deepEqual(s.getStatuses(), { 'sd-old': '想参加', 'sd-002': '准备中' });

  const over = s.importLocal(
    { favorites: [], notes: {}, statuses: { 'sd-003': '已报名' } },
    ['sd-old', 'sd-002', 'sd-003'],
    'overwrite'
  );
  assert.equal(over.ok, true);
  assert.deepEqual(s.getStatuses(), { 'sd-003': '已报名' });
});

test('clearLocal 同时清空收藏、备注与跟进状态', () => {
  const s = setup();
  s.toggleFavorite('sd-001');
  s.setNote('sd-001', 'n');
  s.setStatus('sd-001', '想参加');
  s.clearLocal();
  assert.deepEqual(s.getFavoriteIds(), []);
  assert.deepEqual(s.getNotes(), {});
  assert.deepEqual(s.getStatuses(), {});
});

test('导入校验未知 id 并拒绝', () => {
  const s = setup();
  const result = s.importLocal(
    { favorites: ['sd-001', 'sd-999'], notes: { 'sd-001': 'ok', 'sd-999': 'x' } },
    ['sd-001']
  );
  assert.equal(result.ok, false);
  assert.equal(result.count, 1);
  assert.deepEqual(s.getFavoriteIds(), ['sd-001']);
  assert.deepEqual(s.getNotes(), { 'sd-001': 'ok' });
});

test('合并模式：保留本机收藏与备注，仅追加缺失条目', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', '本机备注');
  const result = s.importLocal(
    { favorites: ['sd-old', 'sd-002'], notes: { 'sd-002': '备份备注', 'sd-old': '不应覆盖本机备注' } },
    ['sd-old', 'sd-002'],
    'merge'
  );
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'merge');
  assert.equal(result.added, 1);
  // 本机收藏保留，新收藏追加在末尾
  assert.deepEqual(s.getFavoriteIds(), ['sd-old', 'sd-002']);
  // 本机备注不被备份覆盖；备份备注仅补缺失条目
  assert.deepEqual(s.getNotes(), { 'sd-old': '本机备注', 'sd-002': '备份备注' });
});

test('合并模式不会清空本机收藏（防误清）', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', 'n');
  // 备份为空：合并后本机数据原样保留
  const result = s.importLocal({ favorites: [], notes: {} }, ['sd-old'], 'merge');
  assert.equal(result.ok, true);
  assert.deepEqual(s.getFavoriteIds(), ['sd-old']);
  assert.deepEqual(s.getNotes(), { 'sd-old': 'n' });
});

test('覆盖模式：替换本机全部收藏与备注', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', '旧备注');
  const result = s.importLocal(
    { favorites: ['sd-002'], notes: { 'sd-002': 'n' } },
    ['sd-002'],
    'overwrite'
  );
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'overwrite');
  assert.deepEqual(s.getFavoriteIds(), ['sd-002']);
  assert.deepEqual(s.getNotes(), { 'sd-002': 'n' });
});

test('覆盖模式下空备份会清空本机收藏与备注（破坏性，需 UI 二次确认）', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', '旧备注');
  s.importLocal({ favorites: [], notes: {} }, ['sd-old'], 'overwrite');
  assert.deepEqual(s.getFavoriteIds(), []);
  assert.deepEqual(s.getNotes(), {});
});

test('覆盖模式遇未知/非法条目时中止写入，本机数据原样保留（防误清）', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', '本机备注');
  const result = s.importLocal(
    { favorites: ['sd-002', 'sd-999'], notes: { 'sd-002': 'n' } },
    ['sd-old', 'sd-002'],
    'overwrite'
  );
  assert.equal(result.ok, false);
  assert.equal(result.aborted, true);
  assert.deepEqual(s.getFavoriteIds(), ['sd-old']);
  assert.deepEqual(s.getNotes(), { 'sd-old': '本机备注' });
});

test('合并模式下备份缺失的备注不会被删，本机备注全部保留', () => {
  const s = setup();
  s.toggleFavorite('sd-old');
  s.setNote('sd-old', '本机备注');
  s.setNote('sd-003', '另一条本机备注');
  const result = s.importLocal(
    { favorites: [], notes: { 'sd-002': '备份备注' } },
    ['sd-old', 'sd-002', 'sd-003'],
    'merge'
  );
  assert.equal(result.ok, true);
  assert.deepEqual(s.getNotes(), { 'sd-old': '本机备注', 'sd-003': '另一条本机备注', 'sd-002': '备份备注' });
});

test('clearLocal 清空收藏与备注', () => {
  const s = setup();
  s.toggleFavorite('sd-001');
  s.setNote('sd-001', 'n');
  s.clearLocal();
  assert.deepEqual(s.getFavoriteIds(), []);
  assert.deepEqual(s.getNotes(), {});
});

test('损坏的 JSON 存储不抛异常，回退默认值', () => {
  const adapter = createMemoryAdapter();
  adapter.setItem('sd_favorites_v1', '{broken');
  const s = createStore(adapter);
  assert.deepEqual(s.getFavoriteIds(), []);
});

test('存储写入失败（配额超限 / 隐私模式）不抛异常，浏览不受影响；恢复后可写入', () => {
  const mem = new Map();
  let writable = false;
  const adapter = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => {
      if (!writable) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      mem.set(k, String(v));
    },
    removeItem: (k) => mem.delete(k)
  };
  const s = createStore(adapter);
  assert.doesNotThrow(() => {
    s.toggleFavorite('sd-001');
    s.setNote('sd-001', '配额期间的备注');
    s.setStatus('sd-001', '准备中');
  });
  // 写入失败时内存侧不落库；下次读取仍回退默认空集
  assert.deepEqual(s.getFavoriteIds(), []);
  assert.deepEqual(s.getNotes(), {});
  assert.deepEqual(s.getStatuses(), {});
  // 存储恢复可写后，常规写入可持久化并读回
  writable = true;
  s.toggleFavorite('sd-001');
  s.setNote('sd-001', '恢复后的备注');
  s.setStatus('sd-001', '想参加');
  assert.deepEqual(s.getFavoriteIds(), ['sd-001']);
  assert.equal(s.getNote('sd-001'), '恢复后的备注');
  assert.deepEqual(s.getStatuses(), { 'sd-001': '想参加' });
});

test('状态值为对象 / 数组 / 标量 / null 等非法 schema 时回退空集，不污染本机状态', () => {
  const shapes = [
    '{"sd-001": {"x": 1}}',
    '{"sd-001": [1, 2]}',
    '{"sd-001": 42}',
    '{"sd-001": true}',
    '{"sd-001": null}',
    '{"sd-001": ""}',
    '{"sd-001": "   "}',
    '{"sd-001": "已报"}'
  ];
  for (const raw of shapes) {
    const adapter = createMemoryAdapter();
    adapter.setItem('sd_status_v1', raw);
    const s = createStore(adapter);
    assert.deepEqual(s.getStatuses(), {}, `残留非法状态：${raw}`);
  }
});

test('覆盖导入的重复收藏 id 去重；合并模式也不产生重复', () => {
  const s = setup();
  const over = s.importLocal(
    { favorites: ['sd-001', 'sd-001', 'sd-002'], notes: {}, statuses: {} },
    ['sd-001', 'sd-002'],
    'overwrite'
  );
  assert.equal(over.ok, true);
  assert.deepEqual(s.getFavoriteIds(), ['sd-001', 'sd-002']);

  const m = setup();
  m.importLocal({ favorites: ['sd-001', 'sd-001'], notes: {}, statuses: {} }, ['sd-001'], 'merge');
  assert.deepEqual(m.getFavoriteIds(), ['sd-001']);
});

test('损坏状态存储回退后可重新写入合法状态并保留', () => {
  const adapter = createMemoryAdapter();
  adapter.setItem('sd_status_v1', '[1,2,3]');
  const s = createStore(adapter);
  assert.deepEqual(s.getStatuses(), {});
  s.setStatus('sd-002', '已参赛');
  s.setStatus('sd-002', '');
  s.setStatus('sd-003', '准备中');
  assert.deepEqual(s.getStatuses(), { 'sd-003': '准备中' });
});

test('写失败置本机存储失败标记；恢复可写后探针清除标记并可持久化', () => {
  const mem = new Map();
  let writable = false;
  const adapter = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => {
      if (!writable) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      mem.set(k, String(v));
    },
    removeItem: (k) => mem.delete(k)
  };
  const s = createStore(adapter);
  assert.equal(s.getStorageStatus().failed, false);
  s.toggleFavorite('sd-001');
  assert.equal(s.getStorageStatus().failed, true);
  assert.equal(s.retryPersist(), false); // 仍不可写：探针返回 false，标记保留
  writable = true;
  assert.equal(s.retryPersist(), true);   // 恢复可写：探针成功，标记清除
  assert.equal(s.getStorageStatus().failed, false);
  s.setStatus('sd-001', '准备中');
  assert.deepEqual(s.getStatuses(), { 'sd-001': '准备中' });
});

test('存储不可用时覆盖导入遇非法条目中止：收藏 / 备注 / 状态原样保留且不抛异常', () => {
  const mem = new Map();
  mem.set('sd_favorites_v1', JSON.stringify(['sd-old']));
  mem.set('sd_notes_v1', JSON.stringify({ 'sd-old': '本机备注' }));
  mem.set('sd_status_v1', JSON.stringify({ 'sd-old': '想参加' }));
  const adapter = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: () => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); },
    removeItem: (k) => mem.delete(k)
  };
  const s = createStore(adapter);
  let result;
  assert.doesNotThrow(() => {
    result = s.importLocal(
      { favorites: ['sd-002', 'sd-999'], notes: { 'sd-002': 'x' }, statuses: {} },
      ['sd-old', 'sd-002'],
      'overwrite'
    );
  });
  assert.equal(result.aborted, true);
  assert.deepEqual(s.getFavoriteIds(), ['sd-old']);
  assert.deepEqual(s.getNotes(), { 'sd-old': '本机备注' });
  assert.deepEqual(s.getStatuses(), { 'sd-old': '想参加' });
});
