import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFilter, matchItem, applyFilter, summarize, sortItems } from '../src/js/core/filter.js';

function make(over = {}) {
  return {
    id: 'sd-x', seq: 1, type: '竞赛', name: '全国大学生测试大赛', short: '测试杯',
    category: '会计学院', organizer: '测试学会', level: '国家级', orgType: '全国性行业组织',
    url: 'https://example.com', link: { status: 'ok', source: '成功', checkedAt: null, note: '' },
    levelBasis: 'x', ...over
  };
}

test('空筛选返回全部', () => {
  const items = [make(), make({ id: 'sd-y', level: '省级' })];
  assert.equal(applyFilter(items, emptyFilter()).length, 2);
});

test('级别 / 类型 / 分区 / 链接状态筛选', () => {
  const items = [
    make({ id: 'a', level: '国家级', category: '会计学院', type: '竞赛' }),
    make({ id: 'b', level: '省级', category: '信息工程学院', type: '考试', link: { status: 'broken', source: '失败', checkedAt: null, note: '' } })
  ];
  assert.equal(applyFilter(items, { ...emptyFilter(), level: '省级' }).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), category: '信息工程学院' }).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), type: '考试' }).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), linkStatus: 'broken' }).length, 1);
});

test('搜索多关键词 AND 匹配，大小写与空白不敏感', () => {
  const items = [make({ name: '蓝桥杯软件大赛', organizer: '工信部人才交流中心' }), make({ name: '数学建模竞赛', organizer: '工业与应用数学学会' })];
  const f = { ...emptyFilter(), q: '  蓝桥  ' };
  assert.equal(applyFilter(items, f).length, 1);
  const f2 = { ...emptyFilter(), q: '数学 建模' };
  assert.equal(applyFilter(items, f2).length, 1);
  const f3 = { ...emptyFilter(), q: '不存在词' };
  assert.equal(applyFilter(items, f3).length, 0);
});

test('favoriteOnly 只保留收藏 id', () => {
  const items = [make({ id: 'a' }), make({ id: 'b' })];
  assert.equal(applyFilter(items, { ...emptyFilter(), favoriteOnly: true }, ['b']).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), favoriteOnly: false }, ['b']).length, 2);
});

test('summarize 汇总数量', () => {
  const items = [make({ type: '考试' }), make(), make({ level: '校内' })];
  const s = summarize(items);
  assert.equal(s.total, 3);
  assert.equal(s.exams, 1);
  assert.equal(s.competitions, 2);
  assert.equal(s.byLevel['国家级'], 2);
  assert.equal(s.byLevel['校内'], 1);
});

test('sortItems name 按中文排序，default 保持原序', () => {
  const items = [make({ id: '1', name: '乙赛事' }), make({ id: '2', name: '甲赛事' })];
  assert.deepEqual(sortItems(items, 'default').map((i) => i.id), ['1', '2']);
  assert.deepEqual(sortItems(items, 'name').map((i) => i.id), ['2', '1']);
});

test('matchItem 单条命中判定', () => {
  const item = make();
  assert.equal(matchItem(item, emptyFilter()), true);
  assert.equal(matchItem(item, { ...emptyFilter(), level: '省级' }), false);
});

test('跟进状态筛选与「只看有备注」', () => {
  const items = [make({ id: 'a' }), make({ id: 'b' }), make({ id: 'c' })];
  const ctx = {
    favoriteIds: [],
    notes: { a: '材料清单' },
    statuses: { a: '想参加', b: '准备中' }
  };
  assert.equal(applyFilter(items, { ...emptyFilter(), status: '准备中' }, ctx).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), status: '想参加' }, ctx)[0].id, 'a');
  assert.equal(applyFilter(items, { ...emptyFilter(), noteOnly: true }, ctx).length, 1);
  assert.equal(applyFilter(items, { ...emptyFilter(), status: '已参赛' }, ctx).length, 0);
});
