// 视图渲染：输出经转义的 HTML 字符串；不直接拼接未转义数据。
import { escapeHtml, LEVELS, isSafeUrl } from '../core/rules.js';
import { linkMeta, deadlineState, introText } from '../core/status.js';
import { STATUS_VALUES } from '../core/store.js';

const ICON = {
  org: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5"/></svg>',
  exam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>',
  empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  fav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20s-7-4.5-9-8.5C1.5 8 4 5 7 5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 3 0 5.5 3 4 6.5C19 15.5 12 20 12 20z"/></svg>'
};

export function levelClass(level) {
  return { '国家级': 'lv-nat', '省级': 'lv-prov', '校内': 'lv-school', '行业级': 'lv-industry', '待核实': 'lv-pending' }[level] || 'lv-pending';
}

export function linkBadge(item) {
  const meta = linkMeta(item.link.status);
  if (item.link.status === 'ok') return ''; // 正常归档不额外打标，避免噪音
  return `<span class="badge link-${meta.tone}">${escapeHtml(meta.label)}</span>`;
}

export function cardHtml(item, opts = {}) {
  const isExam = item.type === '考试';
  const favBadge = opts.fav ? '<span class="badge fav">已收藏</span>' : '';
  const status = (opts.statuses && opts.statuses[item.id]) || '';
  const statusBadge = status ? `<span class="badge status">${escapeHtml(status)}</span>` : '';
  const orgIcon = isExam ? ICON.exam : ICON.org;
  return `<button type="button" class="card${isExam ? ' exam' : ''}" data-id="${escapeHtml(item.id)}" data-lv="${escapeHtml(item.level)}" aria-label="${escapeHtml(item.name)}">
    <span class="row1">
      <span class="badge ${levelClass(item.level)}">${escapeHtml(item.level)}</span>
      <span class="badge cat">${escapeHtml(item.category)}</span>
      ${linkBadge(item)}
      ${favBadge}
      ${statusBadge}
    </span>
    <h2>${escapeHtml(item.name)}</h2>
    <span class="org">${orgIcon}<span>${escapeHtml(item.organizer)}</span></span>
    <span class="go">${ICON.arrow}</span>
  </button>`;
}

export function emptyHtml(title, desc) {
  return `<div class="empty">${ICON.empty}<div class="t">${escapeHtml(title)}</div><div class="d">${escapeHtml(desc)}</div></div>`;
}

export function statsHtml(summary) {
  return `<span>收录 <b>${summary.total}</b> 项</span>
    <span>考试 <b>${summary.exams}</b></span>
    <span>国家级 <b>${summary.byLevel['国家级'] || 0}</b></span>
    <span>省级 <b>${summary.byLevel['省级'] || 0}</b></span>`;
}

export function levelSegHtml(active) {
  const levels = ['全部', ...LEVELS];
  return levels.map((lv) =>
    `<button type="button" data-lv="${escapeHtml(lv)}" class="${active === lv ? 'on' : ''}" aria-pressed="${active === lv}">${escapeHtml(lv)}</button>`
  ).join('');
}

export function chipsHtml(cats, active) {
  const all = `<button type="button" class="chip${active === '全部' ? ' on' : ''}" data-cat="全部">全部<span class="n">${cats.total}</span></button>`;
  const rest = cats.list.map((c) =>
    `<button type="button" class="chip${active === c.name ? ' on' : ''}" data-cat="${escapeHtml(c.name)}">${escapeHtml(c.name)}<span class="n">${c.n}</span></button>`
  ).join('');
  return all + rest;
}

function valueListHtml(item) {
  const items = [
    '<li>可作为<b>学科竞赛经历</b>写入简历、求职材料与升学自述。</li>',
    '<li>获奖情况由主办方颁发证书，可作为<b>个人能力证明</b>。</li>'
  ];
  if (item.level === '国家级') items.push('<li>国家级赛事在校内评优、推免、就业中通常认可度更高。</li>');
  if (item.level === '省级') items.push('<li>省级赛事适合作为参加国家级赛事的前置积累。</li>');
  if (item.level === '校内') items.push('<li>校内赛事门槛较低，适合作为首次参赛的起点。</li>');
  items.push('<li class="muted-line">是否折算创新创业学分、综合测评加分，<b>以学校教务处与学院当年规定为准</b>，本站不作承诺。</li>');
  return `<div class="panel"><h3>参加这个比赛有什么用</h3><ul class="value-list">${items.join('')}</ul></div>`;
}

export function detailHtml(item, opts = {}) {
  const isExam = item.type === '考试';
  const meta = linkMeta(item.link.status);
  const dl = deadlineState(item);
  const stagesHtml = item.stages && item.stages.length
    ? `<div class="panel"><h3>晋级路径</h3>
        <div class="stage-row">${item.stages.map((s, i) =>
          `<span class="badge ${levelClass(s)}">${escapeHtml(s)}</span>${i < item.stages.length - 1 ? '<span class="stage-arw">→</span>' : ''}`
        ).join('')}</div>
        <p class="stage-note">${escapeHtml(item.stageBasis || '')}。本条为「${escapeHtml(item.level)}」环节，上级赛事为「${escapeHtml(item.topLevel || '—')}」。</p>
      </div>`
    : '';

  const evidenceHtml = item.evidence
    ? `<p class="basis-text evidence-text"><b>收录证据：</b>${escapeHtml(item.evidence)}。</p>` : '';

  const noteField = opts.note
    ? `<div class="panel note-box"><h3>本机备注（仅保存在此设备）</h3><textarea id="noteInput" aria-label="本机备注">${escapeHtml(opts.note)}</textarea></div>`
    : `<div class="panel note-box"><h3>本机备注（仅保存在此设备）</h3><textarea id="noteInput" aria-label="本机备注" placeholder="记一下参赛准备、队友、材料清单…">${escapeHtml(opts.note || '')}</textarea></div>`;

  const statusOptions = ['', ...STATUS_VALUES].map((v) =>
    `<option value="${escapeHtml(v)}"${opts.status === v ? ' selected' : ''}>${v ? escapeHtml(v) : '未设置跟进状态'}</option>`
  ).join('');
  const statusField = `<div class="panel note-box"><h3>本机跟进状态（仅保存在此设备）</h3>
    <select id="statusSelect" aria-label="本机跟进状态">${statusOptions}</select>
    <p class="stage-note">状态仅为本机个人标记：想参加 / 准备中 / 已报名 / 已参赛；本站不登记报名动作、不设截止提醒，报名以官方通知为准。</p>
  </div>`;

  // 渲染期二次护栏：即使数据集层漏过非 http/https 链接，也不生成可点击外链。
  const safeUrl = isSafeUrl(item.url) ? item.url : '';
  const cta = safeUrl
    ? `<a class="cta" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow">${isExam ? '打开官方考试网站' : '打开官方通知'}${ICON.ext}</a>`
    : `<div class="cta sec" aria-disabled="true">暂无官方链接</div>`;

  return `<div class="dtop">
      <button class="back" id="backBtn" type="button">${ICON.back}返回列表</button>
      <div class="badges">
        <span class="badge ${levelClass(item.level)}">${escapeHtml(item.level)}</span>
        <span class="badge">${escapeHtml(item.category)}</span>
        <span class="badge link-${meta.tone}">${escapeHtml(meta.label)}</span>
        ${opts.fav ? '<span class="badge fav">已收藏</span>' : ''}
        ${opts.status ? `<span class="badge status">${escapeHtml(opts.status)}</span>` : ''}
      </div>
      <h2>${escapeHtml(item.name)}</h2>
    </div>
    <div class="dbody">
      <div class="panel"><h3>基本信息</h3>
        <div class="kv">
          <div class="r"><div class="k">主办单位</div><div class="v">${escapeHtml(item.organizer)}</div></div>
          <div class="r"><div class="k">${isExam ? '考试级别' : '赛事级别'}</div><div class="v">${escapeHtml(item.level)}</div></div>
          <div class="r"><div class="k">所属分区</div><div class="v">${escapeHtml(item.category)}</div></div>
          <div class="r"><div class="k">主办性质</div><div class="v">${escapeHtml(item.orgType)}</div></div>
          ${item.orgTier ? `<div class="r"><div class="k">主办层级</div><div class="v">${escapeHtml(item.orgTier)}</div></div>` : ''}
          ${item.short ? `<div class="r"><div class="k">${isExam ? '常用简称' : '赛事简称'}</div><div class="v">${escapeHtml(item.short)}</div></div>` : ''}
        </div>
      </div>

      <div class="panel"><h3>${isExam ? '考试简介' : '赛事简介'}</h3><p class="intro">${escapeHtml(introText(item))}</p></div>

      ${stagesHtml}
      ${valueListHtml(item)}

      <div class="panel"><h3>级别判定依据</h3>
        <p class="basis-text">${escapeHtml(item.levelBasis)}。</p>
        ${evidenceHtml}
        <p class="basis-note">依据《郑州升达经贸管理学院学生参加校外学科、技能竞赛获奖奖励办法》（达院字〔2017〕111号）第五条：国家级为「教育部等国家行政部门、国家一级行业学会、各学科专业教学指导委员会等组织举办的全国性竞赛」；省级为「省教育厅等省级行政管理部门组织举办的各类学科竞赛」。参赛获奖级别的最终认定以主办单位文件和获奖证书为依据。</p>
      </div>

      <div class="panel"><h3>来源与核验状态</h3>
        <div class="kv">
          <div class="r"><div class="k">收录来源</div><div class="v">${escapeHtml(item.link.source)}</div></div>
          <div class="r"><div class="k">核验状态</div><div class="v">${escapeHtml(meta.label)} — ${escapeHtml(meta.hint)}</div></div>
          <div class="r"><div class="k">复核时间</div><div class="v">${item.link.checkedAt ? escapeHtml(item.link.checkedAt) : '本轮未联网复核（基线采集于 2026-10-10）'}</div></div>
        </div>
      </div>

      <div class="notice">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>
        <div class="tx"><b>${escapeHtml(dl.label)}。</b><ul><li>${escapeHtml(dl.note)}</li><li>如发现与官方信息不符，请联系所在学院联络员。</li></ul></div>
      </div>

      ${cta}
      <button class="cta sec" id="favToggle" type="button" aria-pressed="${opts.fav}">${opts.fav ? '★ 取消收藏' : '☆ 收藏本条'}</button>
      ${noteField}
      ${statusField}
      <button class="cta sec" id="backBtn2" type="button">返回列表</button>
      <p class="dfoot">数据来源：${escapeHtml(item.link.source)}（2026-10-10 采集）<br>本站为校内公益汇总，不替代主办方与教务处官方发布。</p>
    </div>`;
}

export function teamHtml(config) {
  const formHref = isSafeUrl(config.formUrl) ? config.formUrl : '';
  const sheetHref = isSafeUrl(config.sheetUrl) ? config.sheetUrl : '';
  const form = formHref
    ? `<a class="cta" href="${escapeHtml(formHref)}" target="_blank" rel="noopener noreferrer">发布组队需求</a>`
    : `<div class="cta sec" aria-disabled="true">发布组队需求（收集表尚未配置）</div>`;
  const sheet = sheetHref
    ? `<a class="cta" href="${escapeHtml(sheetHref)}" target="_blank" rel="noopener noreferrer">查看组队留言</a>`
    : `<div class="cta sec" aria-disabled="true">查看组队留言（汇总表尚未配置）</div>`;
  return `<div class="sec"><h3>组队入口</h3><div class="fav-actions">${form}${sheet}</div>
    <p class="dfoot">信息只应通过校内既有渠道流转；本站不采集联系方式、不做身份核验承诺。</p></div>`;
}

export function helpHtml() {
  return `
  <div class="sec"><h3>1. 这些比赛从哪来</h3>
    <p>全部来自《郑州升达经贸管理学院 100 项竞赛官方文件汇编》及校团委、学院公开通知，逐项取自主办方官网或官方主办单位页面，基线采集日期 2026-10-10。本站只收录校级以上、有官方文件可查证的赛事与公共考试。</p></div>
  <div class="sec"><h3>2. 为什么没有写截止时间</h3>
    <p>每届赛事的报名时间由主办方当年通知决定，常会调整、延期或改期。写死日期容易误导，所以本站只提供官方通知入口，报名时间、条件与费用以官方页面为准。</p></div>
  <div class="sec"><h3>3. 级别怎么分</h3>
    <p>按主办单位层级划分，不按比赛难度：国家级为部委、全国性学会/教指委主办；省级为省级厅局主办；校内为本校或院级；行业级为企业/商业机构主办；待核实为主办单位不明。最终获奖级别认定以主办单位文件和获奖证书为准。</p></div>
  <div class="sec"><h3>4. 收藏、备注与跟进状态存在哪</h3>
    <p>收藏、本机备注与跟进状态只写入当前设备的本地存储，不上传服务器、不要求登录。<b>跟进状态</b>（想参加 / 准备中 / 已报名 / 已参赛）在赛事详情页选择；列表工具栏的「按本机跟进状态筛选」与「只看有备注」可按本机标记回看条目。<b>备份入口</b>在「收藏」页：导出 JSON 备份，换设备时手动导入。导入分「合并」（保留本机数据，仅补充缺失条目）与「覆盖」（替换本机全部收藏、备注与状态，需两次确认）两种方式。跟进状态只是个人标记，本站不登记报名动作、不设截止提醒。本机存储为明文、未加密，能访问本机浏览器或设备的人都可读取备注与状态，请勿在备注里写身份证号、手机号、账号密码等敏感信息；清除浏览器数据会删除本机收藏、备注与状态。若本地存储写入失败，页面会显示非阻断的「本机保存失败」提示（见 §7），恢复可写后可重试保存。</p></div>
  <div class="sec"><h3>5. 数据维护（维护者看）</h3>
    <p>目录数据在 <code>data/competitions.json</code>，结构见 <code>data/schema.json</code>；改动后运行 <code>npm run validate</code> 做完整性校验，<code>npm run build</code> 生成 <code>www/</code>。新增条目必须回溯官方来源，并如实标注链接核验状态，不把失败/待核实条目标记为可用。</p></div>
  <div class="sec"><h3>6. 边界声明</h3>
    <p>本站不做在线报名、材料上传、学分认定或证书核验，不搬运全国平台海量赛事，不运营 UGC 社区。是否计入第二课堂或双创学分，以学校教务处与学院当年规定为准。</p></div>
  <div class="sec"><h3>7. 故障排查</h3>
    <ul class="value-list">
      <li><b>导入备份被中止：</b>提示含未知或非法条目时，说明备份里有本站目录之外的赛事 id、非文字备注或非法状态值；为避免半合法备份清掉本机数据，导入在确认窗前中止，本机收藏、备注与状态未改动。请确认 JSON 由本站「导出收藏备份」生成。</li>
      <li><b>本机标记找不到了：</b>收藏、备注、状态存在浏览器 / WebView 本地存储，清除浏览器数据、卸载应用或换浏览器后会丢失；只能从之前导出的 JSON 备份手动恢复。</li>
      <li><b>页面空白或提示数据加载失败：</b>先重新加载页面；若持续出现，可能是离线缓存损坏，清除本站站点数据后再联网打开。</li>
      <li><b>离线打不开：</b>Service Worker 预缓存需要首次联网打开一次后才生效；之后断网可重载应用壳与目录。</li>
      <li><b>浏览器存储配额不足：</b>本地标记保存失败时，页面底部会出现「本机保存失败」状态提示（非阻断，不影响浏览目录），说明未保存风险与恢复方式；释放部分站点存储后点提示中的「重试保存」，探针写入成功后提示自动消除；重要条目先用 JSON 备份导出。</li>
    </ul></div>`;
}
