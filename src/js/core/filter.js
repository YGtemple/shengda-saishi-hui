// 筛选 / 搜索 / 汇总纯逻辑，不依赖 DOM。

export function emptyFilter() {
  return { q: '', level: '全部', category: '全部', type: '全部', linkStatus: '全部', favoriteOnly: false, status: '全部', noteOnly: false };
}

function haystack(item) {
  return [item.name, item.short, item.organizer, item.category, item.orgType]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** 关键词：空格分隔多词，全部命中才算匹配；大小写不敏感。 */
function matchesQuery(item, q) {
  const tokens = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const hay = haystack(item);
  return tokens.every((t) => hay.includes(t));
}

export function matchItem(item, filter, ctx = {}) {
  if (filter.level && filter.level !== '全部' && item.level !== filter.level) return false;
  if (filter.category && filter.category !== '全部' && item.category !== filter.category) return false;
  if (filter.type && filter.type !== '全部' && item.type !== filter.type) return false;
  if (filter.linkStatus && filter.linkStatus !== '全部' && item.link.status !== filter.linkStatus) return false;
  const statuses = ctx.statuses || {};
  if (filter.status && filter.status !== '全部' && statuses[item.id] !== filter.status) return false;
  const notes = ctx.notes || {};
  if (filter.noteOnly && !String(notes[item.id] || '').trim()) return false;
  if (!matchesQuery(item, filter.q)) return false;
  return true;
}

export function applyFilter(items, filter, ctx) {
  // 兼容旧第三参：收藏 id 数组；新第三参为 { favoriteIds, notes, statuses } 上下文对象。
  const context = Array.isArray(ctx) ? { favoriteIds: ctx } : (ctx || {});
  const fav = new Set(context.favoriteIds || []);
  return items.filter((item) => {
    if (filter.favoriteOnly && !fav.has(item.id)) return false;
    return matchItem(item, filter, context);
  });
}

export function countBy(items, field) {
  const map = new Map();
  for (const item of items) {
    const k = item[field];
    map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

export function summarize(items) {
  return {
    total: items.length,
    exams: items.filter((i) => i.type === '考试').length,
    competitions: items.filter((i) => i.type === '竞赛').length,
    byLevel: Object.fromEntries(countBy(items, 'level')),
    byCategory: Object.fromEntries(countBy(items, 'category')),
    byLinkStatus: Object.fromEntries(countBy(items, 'link.status'))
  };
}

/** 排序：default 保持收录顺序；name 按拼音/ Unicode 排序。 */
export function sortItems(items, sortKey) {
  if (sortKey === 'name') {
    return [...items].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }
  return [...items];
}
