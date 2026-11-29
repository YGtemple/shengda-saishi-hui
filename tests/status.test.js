import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkMeta, deadlineState, introText } from '../src/js/core/status.js';

function item(over = {}) {
  return {
    id: 'sd-001', type: '竞赛', name: '测试大赛', organizer: '测试学会', level: '国家级',
    category: '会计学院', url: 'https://example.com', link: { status: 'ok', source: '成功', checkedAt: null, note: '' }, ...over
  };
}

test('linkMeta 四种状态都有标签与提示', () => {
  for (const status of ['ok', 'archive', 'broken', 'listed']) {
    const m = linkMeta(status);
    assert.ok(m.label && m.hint);
  }
  assert.equal(linkMeta('broken').tone, 'broken');
});

test('deadlineState：不可达链接走 no-link，其余走 official-only', () => {
  assert.equal(deadlineState(item({ link: { status: 'broken', source: '失败', checkedAt: null, note: '' } })).code, 'no-link');
  assert.equal(deadlineState(item({ url: '' })).code, 'no-link');
  assert.equal(deadlineState(item()).code, 'official-only');
});

test('introText 只使用条目事实，不含具体日期或学分承诺', () => {
  const text = introText(item());
  assert.ok(text.includes('测试学会'));
  assert.equal(/\d{1,2}月\d{1,2}日/.test(text), false);
  assert.equal(/学分|加分|推免保证/.test(text), false);
});

test('考试简介回退到 note 或默认提示', () => {
  assert.ok(introText(item({ type: '考试', note: '一年两次' })).includes('一年两次'));
  assert.ok(introText(item({ type: '考试', note: null })).includes('以主办方当年通知为准'));
});
