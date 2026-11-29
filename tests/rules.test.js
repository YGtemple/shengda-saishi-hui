import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml, isSafeUrl, validateItem, validateDataset, LEVELS } from '../src/js/core/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('escapeHtml 转义 HTML 特殊字符', () => {
  assert.equal(escapeHtml('<b>"x"\'y\'&z</b>'), '&lt;b&gt;&quot;x&quot;&#39;y&#39;&amp;z&lt;/b&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(123), '123');
});

test('isSafeUrl 仅允许 http/https，空串视为无链接', () => {
  assert.equal(isSafeUrl(''), true);
  assert.equal(isSafeUrl('https://example.com/a'), true);
  assert.equal(isSafeUrl('http://example.com/'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('data:text/html,x'), false);
  assert.equal(isSafeUrl('ftp://example.com'), false);
  assert.equal(isSafeUrl('not a url'), false);
});

const goodItem = {
  id: 'sd-001', seq: 1, type: '考试', name: '测试考试', short: '测试',
  category: '公共考试', organizer: '测试主办', level: '国家级', orgType: '国家行政部门',
  orgTier: '部委', url: 'https://example.com',
  link: { status: 'ok', source: '官方考试项目页', checkedAt: null, note: 'x' },
  levelBasis: '依据', note: null, stages: null, stageBasis: null, topLevel: null, evidence: null
};

test('validateItem 合法条目无错误', () => {
  assert.deepEqual(validateItem(goodItem, 0), []);
});

test('validateItem 拦截非法枚举与不安全 URL', () => {
  const bad = { ...goodItem, level: '国际级', type: '比赛', url: 'javascript:evil' };
  const errs = validateItem(bad, 1);
  assert.ok(errs.some((e) => e.includes('level')));
  assert.ok(errs.some((e) => e.includes('type')));
  assert.ok(errs.some((e) => e.includes('url')));
});

test('validateItem 校验 stages 一致性', () => {
  const bad = { ...goodItem, stages: ['校级', '省级'], stageBasis: null, topLevel: '国家级' };
  const errs = validateItem(bad, 2);
  assert.ok(errs.some((e) => e.includes('stageBasis')));
  assert.ok(errs.some((e) => e.includes('topLevel')));
});

test('validateItem 无链接条目状态必须为 broken', () => {
  const bad = { ...goodItem, url: '', link: { ...goodItem.link, status: 'ok' } };
  assert.ok(validateItem(bad, 3).some((e) => e.includes('无官网链接')));
});

test('validateDataset 真实数据集通过且数量为 114', () => {
  const payload = JSON.parse(readFileSync(path.join(root, 'data', 'competitions.json'), 'utf8'));
  const result = validateDataset(payload);
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(payload.items.length, 114);
  for (const lv of LEVELS) {
    assert.ok(payload.items.some((i) => i.level === lv) || lv === '行业级' || lv === '待核实');
  }
});
