// 导出 / 导入：目录 JSON、CSV；收藏本地备份。
// 纯函数，不依赖 DOM。

import { STATUS_VALUES } from './store.js';

function csvCell(value) {
  const s = String(value == null ? '' : value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function directoryCSV(items) {
  const header = ['序号', '类型', '赛事名称', '简称', '所属分区', '主办单位', '级别', '主办性质', '主办层级', '官网链接', '链接状态', '收录依据', '级别判定依据', '晋级路径', '收录证据'];
  const rows = items.map((item) => [
    item.seq,
    item.type,
    item.name,
    item.short,
    item.category,
    item.organizer,
    item.level,
    item.orgType,
    item.orgTier || '',
    item.url,
    item.link.status,
    item.link.source,
    item.levelBasis,
    (item.stages || []).join(' → '),
    item.evidence || ''
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function directoryJSON(payload) {
  return JSON.stringify(payload, null, 2);
}

/** 解析收藏备份文本；返回 { ok, favorites, notes, errors }。 */
export function parseFavoriteBackup(text, validIds) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ''));
  } catch (e) {
    return { ok: false, favorites: [], notes: {}, statuses: {}, errors: ['不是合法 JSON：' + e.message] };
  }
  const errors = [];
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, favorites: [], notes: {}, statuses: {}, errors: ['备份内容不是对象'] };
  const valid = new Set(validIds || []);

  const favorites = [];
  const rawFav = Array.isArray(parsed.favorites) ? parsed.favorites : [];
  for (const id of rawFav) {
    if (typeof id !== 'string') { errors.push('收藏 id 类型非法'); continue; }
    if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
    favorites.push(id);
  }

  const notes = {};
  const rawNotes = parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {};
  for (const [id, text] of Object.entries(rawNotes)) {
    if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
    if (typeof text !== 'string') { errors.push(`备注类型非法：${id}`); continue; }
    if (text.trim()) notes[id] = text.trim();
  }

  const statuses = {};
  const rawStatuses = parsed.statuses && typeof parsed.statuses === 'object' && !Array.isArray(parsed.statuses) ? parsed.statuses : {};
  for (const [id, value] of Object.entries(rawStatuses)) {
    if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
    if (typeof value !== 'string' || !STATUS_VALUES.includes(value)) { errors.push(`跟进状态类型或取值非法：${id}`); continue; }
    statuses[id] = value;
  }

  return { ok: errors.length === 0, favorites, notes, statuses, errors };
}
