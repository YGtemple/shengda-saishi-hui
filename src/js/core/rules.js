// 纯规则模块：数据校验、枚举、转义、URL 规范化。
// 不依赖 DOM，可在 Node 测试与浏览器中复用。

export const LEVELS = ['国家级', '省级', '校内', '行业级', '待核实'];
export const TYPES = ['考试', '竞赛'];
export const LINK_STATUS = ['ok', 'archive', 'broken', 'listed'];
export const CATEGORIES = [
  '公共考试', '公共比赛', '会计学院', '信息工程学院', '外国语学院',
  '创新创业教育学院', '建筑工程学院', '体育学院', '机电学院',
  '文法学院', '艺术学院', '数学与信息科学学院'
];

export const LINK_META = {
  ok:       { label: '基线已归档官方文件', tone: 'ok',      hint: '采集时可访问；最新安排仍以主办方页面为准。' },
  archive:  { label: '官方页面存档',       tone: 'archive', hint: '依据官方页面存档收录，最新安排请以主办方发布为准。' },
  broken:   { label: '基线链接不可达',      tone: 'broken',   hint: '基线核对时该链接未能打开，未收录到可用官网；请通过学院或主办单位渠道核实。' },
  listed:   { label: '官方渠道收录',        tone: 'listed',   hint: '来自官方考试项目页或学院官网通知，未单独复核外链可达性。' }
};

/** HTML 转义：所有进入 innerHTML 的字段必须先经此函数。 */
export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 仅允许 http/https；其余协议（javascript:、data: 等）一律判为不安全外链。 */
export function isSafeUrl(url) {
  if (!url) return true; // 空链接表示「暂无官网」，由 UI 单独处理
  if (typeof url !== 'string') return false;
  // 拒绝属性突破与控制字符：引号、尖括号、反引号、空白、换行/制表、C0 控制符、DEL。
  // 即使上层已做 HTML 转义，URL 本身也不应携带可截断属性或脚本上下文的字符。
  if (/[\s"'<>`\u0000-\u001f\u007f]/.test(url)) return false;
  let u;
  try {
    u = new URL(url); // 不带 base：相对路径与非法串直接判失败
  } catch {
    return false;
  }
  return u.protocol === 'http:' || u.protocol === 'https:';
}

function nonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }

export function validateItem(item, index) {
  const errors = [];
  const where = `#${index} ${item?.id ?? '?'}`;

  if (!item || typeof item !== 'object') { errors.push(`${where}: 条目不是对象`); return errors; }
  if (!/^sd-\d{3}$/.test(item.id || '')) errors.push(`${where}: id 格式应为 sd-XXX`);
  if (!Number.isInteger(item.seq) || item.seq < 1) errors.push(`${where}: seq 非法`);
  if (!TYPES.includes(item.type)) errors.push(`${where}: type 非法「${item.type}」`);
  if (!nonEmptyString(item.name)) errors.push(`${where}: name 为空`);
  if (typeof item.short !== 'string') errors.push(`${where}: short 应为字符串`);
  if (!CATEGORIES.includes(item.category)) errors.push(`${where}: category 未登记「${item.category}」`);
  if (!nonEmptyString(item.organizer)) errors.push(`${where}: organizer 为空`);
  if (!LEVELS.includes(item.level)) errors.push(`${where}: level 非法「${item.level}」`);
  if (!nonEmptyString(item.orgType)) errors.push(`${where}: orgType 为空`);
  if (item.orgTier !== null && typeof item.orgTier !== 'string') errors.push(`${where}: orgTier 类型非法`);
  if (typeof item.url !== 'string') errors.push(`${where}: url 应为字符串`);
  if (!isSafeUrl(item.url)) errors.push(`${where}: url 非 http/https「${item.url}」`);
  if (!item.link || typeof item.link !== 'object') {
    errors.push(`${where}: link 缺失`);
  } else {
    if (!LINK_STATUS.includes(item.link.status)) errors.push(`${where}: link.status 非法「${item.link.status}」`);
    if (!nonEmptyString(item.link.source)) errors.push(`${where}: link.source 为空`);
    if (item.link.checkedAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(item.link.checkedAt)) errors.push(`${where}: link.checkedAt 必须为 null 或 YYYY-MM-DD`);
  }
  if (!nonEmptyString(item.levelBasis)) errors.push(`${where}: levelBasis 为空`);
  if (item.note !== null && typeof item.note !== 'string') errors.push(`${where}: note 类型非法`);
  if (item.stages !== null) {
    if (!Array.isArray(item.stages)) errors.push(`${where}: stages 应为数组或 null`);
    else for (const s of item.stages) if (!['校级', '省级', '国家级'].includes(s)) errors.push(`${where}: stages 含非法环节「${s}」`);
  }
  if (item.stageBasis !== null && typeof item.stageBasis !== 'string') errors.push(`${where}: stageBasis 类型非法`);
  if (item.topLevel !== null && typeof item.topLevel !== 'string') errors.push(`${where}: topLevel 类型非法`);
  if (item.evidence !== null && typeof item.evidence !== 'string') errors.push(`${where}: evidence 类型非法`);
  if (item.link && item.link.checkedAt !== null && !nonEmptyString(item.evidence)) errors.push(`${where}: 已回填复核日期但缺证据台账（evidence）`);

  // 一致性：有 stages 就要有 stageBasis；topLevel 应在 stages 内
  if (item.stages && item.stages.length) {
    if (!item.stageBasis) errors.push(`${where}: 有晋级路径但缺 stageBasis`);
    if (item.topLevel && !item.stages.includes(item.topLevel)) errors.push(`${where}: topLevel 不在 stages 内`);
  }
  // 无链接条目：链接状态必须为 broken
  if (!item.url && item.link.status !== 'broken') errors.push(`${where}: 无官网链接但状态不是 broken`);

  return errors;
}

export function validateDataset(payload) {
  const errors = [];
  const warnings = [];
  if (!payload || typeof payload !== 'object') return { ok: false, errors: ['数据集不是对象'], warnings };
  if (!payload.meta) errors.push('缺少 meta');
  if (!Array.isArray(payload.items)) { errors.push('items 不是数组'); return { ok: false, errors, warnings }; }

  const seenIds = new Set();
  const seenSeqs = new Set();
  const seenNames = new Set();

  payload.items.forEach((item, i) => {
    errors.push(...validateItem(item, i));
    if (seenIds.has(item.id)) errors.push(`id 重复：${item.id}`);
    seenIds.add(item.id);
    if (seenSeqs.has(item.seq)) errors.push(`seq 重复：${item.seq}`);
    seenSeqs.add(item.seq);
    const nameKey = (item.name || '').replace(/\s+/g, '');
    if (seenNames.has(nameKey)) warnings.push(`名称可能重复：${item.name}`);
    seenNames.add(nameKey);
  });

  // 基线口径：114 条；级别 70/20/15/6/3；类型 5/109
  const expected = { total: 114 };
  if (payload.items.length !== expected.total) warnings.push(`条目数 ${payload.items.length}，基线为 ${expected.total}`);

  return { ok: errors.length === 0, errors, warnings };
}
