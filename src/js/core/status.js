// 状态派生：链接核验状态、截止时间状态。
// 设计约束（沿用基线）：静态目录不写死倒计时；是否延期/改期以主办方当年通知为准。

import { LINK_META } from './rules.js';

export function linkMeta(status) {
  return LINK_META[status] || LINK_META.listed;
}

/**
 * 截止状态派生。
 * 基线数据不含具体报名日期（避免过期误导），因此所有条目的截止状态统一为
 * 「以官方通知为准」；链接不可达条目额外提示渠道风险。
 */
export function deadlineState(item) {
  if (item.link.status === 'broken' || !item.url) {
    return {
      code: 'no-link',
      label: '暂无可达官网入口',
      note: '本条基线链接不可达或暂无官网，报名时间请咨询学院联络员或主办单位。'
    };
  }
  return {
    code: 'official-only',
    label: '报名截止以官方通知为准',
    note: '本站不写死截止日期：赛程可能调整、延期或改期，请在官方通知页查看当年安排。'
  };
}

/** 详情页简介拼装：只使用条目内已有事实，不编造赛制与学分承诺。 */
export function introText(item) {
  if (item.type === '考试') return item.note || '考试安排以主办方当年通知为准。';
  const parts = [];
  parts.push(`由${item.organizer}主办的${item.level}赛事。`);
  if (item.category && item.category !== '公共比赛') parts.push(`对应本校${item.category}。`);
  const meta = linkMeta(item.link.status);
  parts.push(meta.hint);
  return parts.join('');
}
