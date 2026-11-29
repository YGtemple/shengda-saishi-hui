// 注入 / 畸形输入 fuzz：保证转义、校验与存储在 hostile 输入下不抛异常、不写入非法条目、
// 不生成可执行 HTML。覆盖转义函数、备份解析、存储导入、筛选查询、视图渲染与状态派生。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, isSafeUrl } from '../src/js/core/rules.js';
import { parseFavoriteBackup } from '../src/js/core/exporter.js';
import { createStore, createMemoryAdapter } from '../src/js/core/store.js';
import { applyFilter, emptyFilter, summarize } from '../src/js/core/filter.js';
import { linkMeta, deadlineState, introText } from '../src/js/core/status.js';
import { cardHtml, detailHtml, teamHtml } from '../src/js/views/render.js';

const XSS_CORPUS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)>',
  '"\' onmouseover="alert(1)"',
  '"><script>alert(2)</script>',
  '&lt;b&gt;实体绕一次',
  '<iframe src=javascript:alert(1)>',
  'javascript:alert(1)',
  '<a href="data:text/html,x">x</a>'
];

test('escapeHtml：XSS 语料全部转义，不保留裸标签尖括号', () => {
  for (const raw of XSS_CORPUS) {
    const out = escapeHtml(raw);
    assert.equal(out.includes('<script'), false, `残留脚本标签：${raw}`);
    assert.equal(/<img|<svg|<iframe/.test(out), false, `残留标签：${raw}`);
    assert.ok(out.includes('&lt;') || out.includes('&quot;') || out.includes('&#39;') || !/[<>]/.test(raw), raw);
  }
});

test('parseFavoriteBackup：各类畸形输入不抛异常，合法条目保留、非法条目被剔除', () => {
  const hostileTexts = [
    '', 'null', 'undefined', '123', '"string"', '[1,2,3]', '{', '}{',
    '{"favorites": "sd-001"}', '{"favorites": 123}', '{"notes": "n"}',
    '{"favorites": [{}], "notes": []}', '{"favorites": [true, false, null, 3.14], "notes": {"sd-001": [1]}}',
    '{"__proto__": {"polluted": true}, "constructor": {"x": 1}}'
  ];
  for (const text of hostileTexts) {
    let r;
    assert.doesNotThrow(() => { r = parseFavoriteBackup(text, ['sd-001']); });
    assert.equal(typeof r.ok, 'boolean');
    assert.ok(Array.isArray(r.favorites));
    assert.ok(r.notes && typeof r.notes === 'object' && !Array.isArray(r.notes));
    // 收藏 id 必须全是字符串且在合法集合内
    for (const id of r.favorites) assert.equal(typeof id, 'string');
    for (const [id, t] of Object.entries(r.notes)) {
      assert.equal(typeof id, 'string');
      assert.equal(typeof t, 'string');
    }
  }
  // 混合：合法条目保留，未知 id 与非法类型进入 errors，不进清洗结果
  const mixed = parseFavoriteBackup(
    JSON.stringify({ favorites: ['sd-001', 'sd-999', 7, { id: 'x' }], notes: { 'sd-001': 'ok', 'sd-999': 'n', 'sd-002': 42 } }),
    ['sd-001']
  );
  assert.equal(mixed.ok, false);
  assert.deepEqual(mixed.favorites, ['sd-001']);
  assert.deepEqual(mixed.notes, { 'sd-001': 'ok' });
});

function fuzzStore() { return createStore(createMemoryAdapter()); }

test('store.importLocal：垃圾 payload 不写入非法 id，覆盖遇非法条目中止且本机不变', () => {
  const garbage = [null, undefined, 'str', 123, [1, 2], true];
  for (const payload of garbage) {
    const s = fuzzStore();
    s.toggleFavorite('sd-001');
    s.setNote('sd-001', '本机备注');
    assert.doesNotThrow(() => s.importLocal(payload, ['sd-001'], 'overwrite'));
    assert.deepEqual(s.getFavoriteIds(), ['sd-001']);
    assert.deepEqual(s.getNotes(), { 'sd-001': '本机备注' });
  }
  // 类型非法的收藏 / 备注：合并模式剔除；覆盖模式整体中止
  const badPayload = { favorites: [1, true, {}, 'sd-999'], notes: { 'sd-001': ['x'], 'sd-999': 'n' } };
  const s1 = fuzzStore();
  s1.toggleFavorite('sd-old');
  const merged = s1.importLocal(badPayload, ['sd-old', 'sd-001'], 'merge');
  assert.equal(merged.ok, false);
  assert.deepEqual(s1.getFavoriteIds(), ['sd-old']);

  const s2 = fuzzStore();
  s2.toggleFavorite('sd-old');
  s2.setNote('sd-old', '本机');
  const aborted = s2.importLocal(badPayload, ['sd-old', 'sd-001'], 'overwrite');
  assert.equal(aborted.ok, false);
  assert.equal(aborted.aborted, true);
  assert.deepEqual(s2.getFavoriteIds(), ['sd-old']);
  assert.deepEqual(s2.getNotes(), { 'sd-old': '本机' });
});

test('applyFilter： hostile 查询串不抛异常，结果始终为数组', () => {
  const items = [
    { id: 'sd-001', type: '竞赛', name: 'A', short: '', organizer: 'X', category: '会计学院', level: '国家级', link: { status: 'ok' } },
    { id: 'sd-002', type: '考试', name: 'B', short: '', organizer: 'Y', category: '公共考试', level: '省级', link: { status: 'broken' } }
  ];
  const queries = ['', '   ', '<>"&\'', '.*+?()[]{}|\\', '😀😃😄', 'a'.repeat(5000), '中 文  多 词', null, undefined, {}, []];
  for (const q of queries) {
    const filter = { ...emptyFilter(), q };
    let out;
    assert.doesNotThrow(() => { out = applyFilter(items, filter, []); });
    assert.ok(Array.isArray(out));
    assert.equal(out.length <= items.length, true);
    assert.doesNotThrow(() => summarize(items));
  }
});

function fuzzItem(over = {}) {
  return {
    id: 'sd-001', seq: 1, type: '竞赛',
    name: '<script>alert(1)</script>大赛', short: '"><img src=x>',
    category: '会计学院', organizer: '<b>evil</b>学会', level: '国家级', orgType: 'x',
    orgTier: '<svg onload=alert(1)>', url: 'javascript:alert(1)',
    link: { status: 'listed', source: '" onmouseover="x', checkedAt: null },
    levelBasis: '<iframe src=javascript:alert(1)>', note: null, stages: null,
    stageBasis: null, topLevel: null, evidence: 'data:text/html,x', ...over
  };
}

test('视图渲染：注入字段全部转义，不生成裸脚本节点，外链协议仍被白名单约束', () => {
  const item = fuzzItem();
  let card, detail;
  assert.doesNotThrow(() => { card = cardHtml(item, { fav: true }); });
  assert.doesNotThrow(() => { detail = detailHtml(item, { fav: true, note: '<script>x</script>' }); });

  for (const html of [card, detail]) {
    assert.equal(/<script[\s>]/.test(html), false, '输出含 script 标签');
    // 事件属性必须带裸引号才能生效；转义后引号为 &quot;/&#39;，下列正则不应命中。
    assert.equal(/\son(?:error|mouseover|load|click|focus|blur)\s*=\s*["']/.test(html), false, '输出含可执行事件属性');
    assert.ok(html.includes('&lt;script') || !html.includes('<script>'), html.slice(0, 200));
  }
  // 备注同样经转义进入 textarea
  assert.ok(detail.includes('&lt;script&gt;x&lt;/script&gt;'));
  // javascript: 链接即使出现在字段里，属性引号被转义，不能跳出 href 属性
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(/href="javascript:alert\(1\)"><script/.test(detail), false);
});

test('渲染期 URL 护栏：非 http/https 与属性突破串不生成可点击外链', () => {
  const malicious = [
    'javascript:alert(1)',
    'data:text/html,<script>x</script>',
    'ftp://example.com/x',
    '//evil.com/path',
    'vbscript:msgbox(1)',
    '"><script>alert(2)</script>',
    'javascript:alert(1)//"'
  ];
  for (const url of malicious) {
    const item = fuzzItem({ url });
    let detail;
    assert.doesNotThrow(() => { detail = detailHtml(item, {}); });
    assert.equal(/href="javascript:/i.test(detail), false, `javascript 外链未拦截：${url}`);
    assert.equal(/href="data:/i.test(detail), false, `data 外链未拦截：${url}`);
    assert.equal(/href="ftp:/i.test(detail), false, `ftp 外链未拦截：${url}`);
    assert.ok(detail.includes('暂无官方链接'), `未回退到禁用占位：${url}`);
  }
  const team = teamHtml({ formUrl: 'javascript:alert(1)', sheetUrl: 'data:text/html,x' });
  assert.equal(/href="javascript:/i.test(team), false);
  assert.equal(/href="data:/i.test(team), false);
  assert.ok(team.includes('尚未配置'));
});

test('isSafeUrl：协议白名单 + 属性突破 / 控制字符全部判否，正常 http/https 放行', () => {
  const unsafe = [
    'javascript:alert(1)', 'JavaScript:alert(2)', 'JAVASCRIPT:void(0)',
    'data:text/html,<script>x</script>', 'data:,x',
    'vbscript:msgbox(1)', 'blob:https://evil/a', 'file:///etc/passwd',
    'ftp://example.com/x', 'mailto:a@b.com', 'tel:10086', 'about:blank',
    '//evil.com/path', '//evil.com', 'javascript:alert(1)//',
    '" onmouseover="alert(1)', "' onload='alert(1)",
    'http://evil.com/x" onfocus="alert(1)', 'http://evil.com/`x`',
    'http://evil.com/a b', 'http://evil.com/a\tb', 'http://evil.com/a\nb',
    'http://evil.com/a\r\nb', 'http://evil.com/a\x00b', 'http://evil.com/a\u007fb',
    '<script>x</script>', 'java\tscript:alert(1)', 'DATA:text/html,x'
  ];
  for (const u of unsafe) assert.equal(isSafeUrl(u), false, `应判否：${JSON.stringify(u)}`);
  const safe = [
    'https://example.com/path?q=1', 'http://example.com/',
    'https://example.com/a-b_c.d/%20x', 'HTTP://example.com/x'
  ];
  for (const u of safe) assert.equal(isSafeUrl(u), true, `应放行：${u}`);
  assert.equal(isSafeUrl(''), true);
  assert.equal(isSafeUrl(null), true);
  assert.equal(isSafeUrl(undefined), true);
  assert.equal(isSafeUrl(123), false);
});

test('渲染期外链护栏：深度恶意 URL 不生成可点击外链，回退禁用占位', () => {
  const deepMalicious = [
    'javascript:alert(1)', '" autofocus onmouseover="alert(1)',
    'http://evil.com/x" onclick="alert(1)', 'data:text/html;base64,PHNjcmlwdD4=',
    '  javascript:alert(1)  ', 'http://evil.com/\t<script>x</script>'
  ];
  for (const url of deepMalicious) {
    const item = fuzzItem({ url });
    let detail;
    assert.doesNotThrow(() => { detail = detailHtml(item, {}); });
    assert.equal(/href="(?:javascript|data|vbscript|blob|file|ftp|mailto|tel):/i.test(detail), false, `危险协议外链：${url}`);
    assert.equal(/\son(?:error|mouseover|load|click|focus|blur|mouseenter)\s*=\s*["']/.test(detail), false, `可执行事件属性：${url}`);
    assert.ok(detail.includes('暂无官方链接'), `未回退禁用占位：${url}`);
  }
  const team = teamHtml({ formUrl: 'javascript:alert(1)', sheetUrl: '" onload="x' });
  assert.equal(/href="(?:javascript|data|vbscript|blob|file|ftp):/i.test(team), false);
  assert.ok(team.includes('尚未配置'));
});

test('存储层：localStorage 残留损坏 JSON 时回退空值，不抛异常、不污染数据', () => {
  const garbageAdapter = {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null; },
    setItem(k, v) { this.store.set(k, String(v)); },
    removeItem(k) { this.store.delete(k); }
  };
  garbageAdapter.store.set('sd_favorites_v1', '{broken-json');
  garbageAdapter.store.set('sd_notes_v1', 'not-an-object');
  garbageAdapter.store.set('sd_prefs_v1', '[1,2,3]');
  garbageAdapter.store.set('sd_status_v1', '{"sd-001": "非法状态"}');
  const s = createStore(garbageAdapter);
  assert.doesNotThrow(() => {
    assert.deepEqual(s.getFavoriteIds(), []);
    assert.deepEqual(s.getNotes(), {});
    assert.deepEqual(s.getPrefs(), {});
    assert.deepEqual(s.getStatuses(), {});
  });
  // 损坏状态下仍可正常写入并覆盖回合法结构
  s.toggleFavorite('sd-001');
  s.setNote('sd-001', '备注');
  s.setStatus('sd-001', '想参加');
  assert.deepEqual(s.getFavoriteIds(), ['sd-001']);
  assert.deepEqual(s.getNotes(), { 'sd-001': '备注' });
  assert.deepEqual(s.getStatuses(), { 'sd-001': '想参加' });
});

test('跟进状态 fuzz：原型污染 / 数组 / 标量 / 超长取值不写入非法状态', () => {
  const hostile = [
    { statuses: 'not-an-object' },
    { statuses: [1, 2, 3] },
    { statuses: 123 },
    { statuses: null },
    { statuses: { '__proto__': { polluted: true } } },
    { statuses: { 'sd-001': 'x'.repeat(5000) } },
    { statuses: { 'sd-001': '<img src=x onerror=alert(1)>' } },
    { statuses: { 'sd-001': 42, 'sd-002': true, 'sd-003': {} } }
  ];
  for (const payload of hostile) {
    let r;
    assert.doesNotThrow(() => { r = parseFavoriteBackup(JSON.stringify(payload), ['sd-001', 'sd-002', 'sd-003']); });
    assert.ok(r.statuses && typeof r.statuses === 'object' && !Array.isArray(r.statuses));
    for (const [id, v] of Object.entries(r.statuses)) {
      assert.equal(['想参加', '准备中', '已报名', '已参赛'].includes(v), true, `非法状态值：${v}`);
      assert.equal(id.startsWith('sd-'), true);
    }
  }
  // 存储层：损坏状态 JSON 回退后可重新写入合法状态
  const adapter = {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null; },
    setItem(k, v) { this.store.set(k, String(v)); },
    removeItem(k) { this.store.delete(k); }
  };
  adapter.store.set('sd_status_v1', '[1,2,3]');
  const s = createStore(adapter);
  assert.deepEqual(s.getStatuses(), {});
  s.setStatus('sd-001', '准备中');
  assert.deepEqual(s.getStatuses(), { 'sd-001': '准备中' });
});

test('渲染：详情页状态选择器只渲染固定枚举， hostile 备注 / 状态串经转义', () => {
  const item = fuzzItem();
  const detail = detailHtml(item, { fav: true, note: '<script>x</script>', status: '准备中' });
  assert.equal(/<script[\s>]/.test(detail), false);
  const options = [...detail.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
  for (const v of options) assert.equal(['', '想参加', '准备中', '已报名', '已参赛'].includes(v), true, `非法枚举：${v}`);
});

test('状态备份 schema 深度变异：对象 / 数组 / 标量 / null / 超长 / 原型污染取值全部被剔除', () => {
  const hostile = [
    { statuses: { 'sd-001': { nested: { a: 1 } } } },
    { statuses: { 'sd-001': ['想参加'] } },
    { statuses: { 'sd-001': 42 } },
    { statuses: { 'sd-001': true } },
    { statuses: { 'sd-001': null } },
    { statuses: { 'sd-001': undefined } },
    { statuses: { 'sd-001': NaN } },
    { statuses: { 'sd-001': '' } },
    { statuses: { 'sd-001': '   ' } },
    { statuses: { 'sd-001': '想参加'.repeat(200) } },
    { statuses: { '__proto__': { polluted: true }, 'sd-001': '准备中' } }
  ];
  for (const payload of hostile) {
    let r;
    assert.doesNotThrow(() => { r = parseFavoriteBackup(JSON.stringify(payload), ['sd-001']); });
    for (const [id, v] of Object.entries(r.statuses)) {
      assert.equal(id, 'sd-001');
      assert.equal(v, '准备中');
    }
  }
});

test('存储适配器抛写失败异常时，store 各写入路径不抛出，已有内存视图保持可读', () => {
  const mem = new Map();
  const throwing = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: () => { throw new Error('QuotaExceededError: localStorage full'); },
    removeItem: () => {}
  };
  const s = createStore(throwing);
  assert.doesNotThrow(() => {
    s.toggleFavorite('sd-001');
    s.setNote('sd-001', '备注');
    s.setStatus('sd-001', '想参加');
    s.importLocal({ favorites: ['sd-001'], notes: { 'sd-001': 'n' }, statuses: { 'sd-001': '准备中' } }, ['sd-001'], 'merge');
  });
  // 写失败未落库；读取回退默认空集，不抛出、不残留半截数据
  assert.deepEqual(s.getFavoriteIds(), []);
  assert.deepEqual(s.getNotes(), {});
  assert.deepEqual(s.getStatuses(), {});
  assert.equal(s.getStorageStatus().failed, true);
});

test('状态派生：畸形 / 缺字段条目不抛异常，回退到安全默认文案', () => {
  const minimal = { link: { status: 'broken' } };
  assert.doesNotThrow(() => linkMeta('weird-status'));
  assert.doesNotThrow(() => deadlineState(minimal));
  assert.doesNotThrow(() => deadlineState({ link: { status: 'ok' }, url: '' }));
  assert.doesNotThrow(() => introText({ type: '考试', note: '<script>n</script>' }));
  assert.doesNotThrow(() => introText({ type: '竞赛', organizer: '', level: '', category: '', link: { status: 'listed' } }));
});
