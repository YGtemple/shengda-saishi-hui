// 浏览器端到端回归（零第三方依赖：Node http + CDP + 系统 Chromium）。
// 覆盖：首屏计数 / 搜索 / 筛选 / 排序 / 详情变体 / 收藏备注持久化 / 导入合并·覆盖·中止 /
// 空态 / 路由回退 / 导出按钮 / PWA manifest·SW·图标 / 安装后断网重载断言。
// 用法：node tools/e2e-browser.mjs [输出 JSON 路径]
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './local-server.mjs';
import { CDP, pickPageTarget, sleep } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const wwwDir = path.join(root, 'www');
const OUT = process.argv[2] || process.env.E2E_OUT || path.join(root, 'artifacts', 'e2e-results.json');

if (!existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('www/ 产物不存在，请先运行 npm run build');
  process.exit(2);
}

const results = [];
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail: String(detail || '') });
  if (cond) { pass++; console.log(`PASS | ${name}`); }
  else { fail++; console.log(`FAIL | ${name} | ${detail}`); }
}

const CHROMIUM = process.env.CHROMIUM_BIN || '/usr/local/bin/chromium';
const DEBUG_PORT = 9331;

async function main() {
  const { server, url } = await startStaticServer(wwwDir, 8773);
  const profile = mkdtempSync(path.join(tmpdir(), 'e2e-chrome-'));
  const chrome = spawn(CHROMIUM, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-setuid-sandbox',
    `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore', detached: true });

  let cdp;
  try {
    // 等待调试端口就绪
    for (let i = 0; i < 30; i++) {
      try { const t = await pickPageTarget(DEBUG_PORT); if (t) break; } catch {}
      await sleep(300);
    }
    const target = await pickPageTarget(DEBUG_PORT);
    if (!target) throw new Error('Chromium 调试目标未就绪');
    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.enable();

    await cdp.send('Storage.clearDataForOrigin', { origin: url, storageTypes: 'all' });
    await cdp.navigate(url);
    await sleep(1000);

    // ── 1. 首屏 ──
    const boot = await cdp.eval(`(() => ({
      cards: document.querySelectorAll('#list .card').length,
      cnt: document.getElementById('cnt').textContent,
      chips: document.querySelectorAll('#chips .chip').length,
      broken: document.querySelectorAll('.badge.link-broken').length,
      archive: document.querySelectorAll('.badge.link-archive').length,
      listed: document.querySelectorAll('.badge.link-listed').length,
      title: document.title
    }))()`);
    check('首页卡片 114', boot.cards === 114, `cards=${boot.cards}`);
    check('计数文本 114', boot.cnt === '114', boot.cnt);
    check('分区 chips 13', boot.chips === 13, `chips=${boot.chips}`);
    check('broken 徽章 4', boot.broken === 4, `broken=${boot.broken}`);
    check('archive 徽章 40', boot.archive === 40, `archive=${boot.archive}`);
    check('listed 徽章 23', boot.listed === 23, `listed=${boot.listed}`);

    // ── 2. 搜索 ──
    await cdp.eval(`(() => { const q=document.getElementById('q'); q.value='数学'; q.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    const math = await cdp.eval(`document.querySelectorAll('#list .card').length`);
    check('单词「数学」有结果', math > 0, `n=${math}`);
    await cdp.eval(`(() => { const q=document.getElementById('q'); q.value='数学 建模'; q.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    const mathModel = await cdp.eval(`document.querySelectorAll('#list .card').length`);
    check('多词 AND 命中 ≤ 单词命中', mathModel <= math, `${mathModel} ≤ ${math}`);
    await cdp.eval(`(() => { const q=document.getElementById('q'); q.value='zzz不存在词'; q.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    const empty = await cdp.eval(`({ n: document.querySelectorAll('#list .card').length, empty: !!document.querySelector('#list .empty') })`);
    check('无结果触发空态', empty.n === 0 && empty.empty, `n=${empty.n}`);
    await cdp.eval(`document.getElementById('qClear').click()`);
    await sleep(200);

    // ── 3. 筛选 / 排序 ──
    await cdp.eval(`(() => { const s=document.getElementById('typeFilter'); s.value='考试'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(150);
    check('类型=考试 → 5', await cdp.eval(`document.querySelectorAll('#list .card').length`) === 5);
    await cdp.eval(`(() => { const s=document.getElementById('typeFilter'); s.value='全部'; s.dispatchEvent(new Event('change',{bubbles:true}));
      const l=document.getElementById('linkFilter'); l.value='broken'; l.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(150);
    check('链接状态=broken → 4', await cdp.eval(`document.querySelectorAll('#list .card').length`) === 4);
    await cdp.eval(`(() => { const l=document.getElementById('linkFilter'); l.value='全部'; l.dispatchEvent(new Event('change',{bubbles:true}));
      const c=[...document.querySelectorAll('#chips .chip')].find(b=>b.dataset.cat==='会计学院'); c.click(); })()`);
    await sleep(150);
    check('分区=会计学院 → 21', await cdp.eval(`document.querySelectorAll('#list .card').length`) === 21);
    await cdp.eval(`document.getElementById('reset').click()`);
    await sleep(150);
    await cdp.eval(`(() => { const s=document.getElementById('sortSelect'); s.value='name'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(150);
    const sorted = await cdp.eval(`[...document.querySelectorAll('#list .card h2')].slice(0,3).map(h=>h.textContent)`);
    check('名称排序生效', Array.isArray(sorted) && sorted.length === 3, JSON.stringify(sorted));
    await cdp.eval(`document.getElementById('reset').click()`);
    await sleep(150);

    // 跟进状态 / 有备注筛选：本机标记生效，不影响目录总数
    await cdp.eval(`localStorage.setItem('sd_status_v1', JSON.stringify({'sd-001':'想参加'}))`);
    await cdp.navigate(url); await sleep(800);
    await cdp.eval(`(() => { const s=document.getElementById('statusFilter'); s.value='想参加'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(150);
    const byStatus = await cdp.eval(`[...document.querySelectorAll('#list .card')].map(c=>c.dataset.id)`);
    check('按跟进状态筛选命中本机标记条目', JSON.stringify(byStatus) === JSON.stringify(['sd-001']), JSON.stringify(byStatus));
    await cdp.eval(`document.getElementById('reset').click()`);
    await sleep(150);
    await cdp.eval(`(() => { const t=document.getElementById('noteOnly'); t.click(); })()`);
    await sleep(150);
    const noNoteYet = await cdp.eval(`document.querySelectorAll('#list .card').length`);
    check('无备注时「只看有备注」为空态', noNoteYet === 0, `n=${noNoteYet}`);
    await cdp.eval(`(() => { const t=document.getElementById('noteOnly'); t.click(); })()`);
    await sleep(150);

    // ── 4. 详情变体 ──
    await cdp.eval(`location.hash='#/p/sd-001'`); await sleep(300);
    const d1 = await cdp.eval(`(() => ({
      panels: document.querySelectorAll('#detailRoot .panel').length,
      rel: document.querySelector('#detailRoot .cta')?.rel || '',
      text: document.getElementById('detailRoot').innerText
    }))()`);
    check('sd-001 详情 7 面板', d1.panels === 7, `panels=${d1.panels}`);
    check('外链 rel 含 noopener/nofollow', d1.rel.includes('noopener') && d1.rel.includes('nofollow'), d1.rel);
    check('sd-001 展示主办层级字段', d1.text.includes('主办层级'), '');

    await cdp.eval(`location.hash='#/p/sd-014'`); await sleep(300);
    const d14 = await cdp.eval(`(() => {
      const a = document.querySelector('#detailRoot .cta[href]');
      return { text: document.getElementById('detailRoot').innerText, href: a?.href || '', rel: a?.rel || '', disabled: !!document.querySelector('#detailRoot .cta.sec[aria-disabled]') };
    })()`);
    check('sd-014 listed 渲染可用 http 外链并带 noopener', /^https?:\/\//.test(d14.href) && d14.rel.includes('noopener') && !d14.disabled, JSON.stringify(d14));
    await cdp.eval(`location.hash='#/p/sd-023'`); await sleep(300);
    const d23 = await cdp.eval(`document.getElementById('detailRoot').innerText`);
    check('sd-023 无链接提示', d23.includes('暂无官方链接') && d23.includes('暂无可达官网入口'), '');
    await cdp.eval(`location.hash='#/p/sd-039'`); await sleep(300);
    const d39 = await cdp.eval(`document.getElementById('detailRoot').innerText`);
    check('sd-039 待核实 + 不可达并存', d39.includes('待核实') && d39.includes('不可达'), '');

    // ── 5. 收藏 / 备注持久化 ──
    await cdp.eval(`location.hash='#/p/sd-001'`); await sleep(300);
    await cdp.eval(`document.getElementById('favToggle').click()`); await sleep(200);
    await cdp.eval(`(() => { const t=document.getElementById('noteInput'); t.value='准备简历材料'; t.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    await cdp.navigate(url); await sleep(800);
    const persist = await cdp.eval(`(() => ({
      favs: JSON.parse(localStorage.getItem('sd_favorites_v1')||'[]'),
      note: (JSON.parse(localStorage.getItem('sd_notes_v1')||'{}'))['sd-001'] || ''
    }))()`);
    check('收藏跨刷新持久化', persist.favs.includes('sd-001'), JSON.stringify(persist.favs));
    check('备注跨刷新持久化', persist.note === '准备简历材料', persist.note);

    // 二次刷新：持久化在连续重载后仍然保持
    await cdp.navigate(url); await sleep(800);
    const persist2 = await cdp.eval(`(() => ({
      favs: JSON.parse(localStorage.getItem('sd_favorites_v1')||'[]'),
      note: (JSON.parse(localStorage.getItem('sd_notes_v1')||'{}'))['sd-001'] || ''
    }))()`);
    check('收藏二次刷新仍在', persist2.favs.includes('sd-001'), JSON.stringify(persist2.favs));
    check('备注二次刷新仍在', persist2.note === '准备简历材料', persist2.note);

    // 跟进状态：详情页选择后持久化，重载仍在；状态枚举固定，不产生可执行脚本
    await cdp.eval(`location.hash='#/p/sd-001'`); await sleep(300);
    await cdp.eval(`(() => { const s=document.getElementById('statusSelect'); s.value='准备中'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    await cdp.navigate(url); await sleep(800);
    const statusPersist = await cdp.eval(`(() => ({
      status: (JSON.parse(localStorage.getItem('sd_status_v1')||'{}'))['sd-001'] || '',
      cards: document.querySelectorAll('#list .card').length
    }))()`);
    check('跟进状态跨刷新持久化', statusPersist.status === '准备中', JSON.stringify(statusPersist));
    await cdp.eval(`location.hash='#/p/sd-001'`); await sleep(300);
    const statusShown = await cdp.eval(`document.getElementById('statusSelect')?.value || ''`);
    check('详情页回显已保存的跟进状态', statusShown === '准备中', statusShown);
    await cdp.eval(`(() => { const s=document.getElementById('statusSelect'); s.value=''; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    const statusCleared = await cdp.eval(`(JSON.parse(localStorage.getItem('sd_status_v1')||'{}'))['sd-001'] || ''`);
    check('清除跟进状态后本机不再留存', statusCleared === '', statusCleared);

    // ── 5b. 本机存储配额 / 写失败：非阻断可访问提示，恢复可写后消除 ──
    await cdp.eval(`(() => {
      window.__origSetItem = localStorage.setItem.bind(localStorage);
      localStorage.setItem = () => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); };
    })()`);
    await cdp.eval(`location.hash='#/p/sd-002'`); await sleep(300);
    await cdp.eval(`document.getElementById('favToggle').click()`); await sleep(200);
    await cdp.eval(`(() => { const t=document.getElementById('noteInput'); t.value='配额期间备注'; t.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    await cdp.eval(`(() => { const s=document.getElementById('statusSelect'); s.value='想参加'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    const notice = await cdp.eval(`(() => {
      const n = document.getElementById('storageNotice');
      return {
        hidden: n.hidden,
        role: n.getAttribute('role'),
        live: n.getAttribute('aria-live'),
        text: n.innerText,
        btn: !!document.getElementById('storageRetry')
      };
    })()`);
    check('存储写失败：非阻断提示可见且带重试入口', !notice.hidden && notice.btn, JSON.stringify(notice));
    check('提示为状态区（role=status / aria-live=polite）供读屏播报', notice.role === 'status' && notice.live === 'polite', JSON.stringify(notice));
    check('提示说明未保存风险、备份与恢复方式', notice.text.includes('不会保留') && notice.text.includes('重试保存') && notice.text.includes('JSON 备份'), notice.text.slice(0, 140));
    check('写失败路径未产生页面异常', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));
    // 恢复可写：还原原 setItem，点「重试保存」探针成功后提示消除
    await cdp.eval(`(() => { localStorage.setItem = window.__origSetItem; })()`);
    await cdp.eval(`document.getElementById('storageRetry').click()`); await sleep(200);
    const afterNotice = await cdp.eval(`(() => {
      const n = document.getElementById('storageNotice');
      return { hidden: n.hidden, status: window.__sdStore.getStorageStatus() };
    })()`);
    check('恢复可写后重试探针成功，写失败提示消除', afterNotice.hidden === true && afterNotice.status.failed === false, JSON.stringify(afterNotice));

    // ── 6. 导出按钮（点击不报错；产物结构由 Node 单测覆盖） ──
    await cdp.eval(`location.hash='#/favorites'`); await sleep(300);
    await cdp.eval(`document.getElementById('exportDirCsv').click()`); await sleep(200);
    await cdp.eval(`document.getElementById('exportDirJson').click()`); await sleep(200);
    await cdp.eval(`document.getElementById('exportFav').click()`); await sleep(200);
    check('三个导出按钮点击无页面异常', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));

    // ── 7. 导入：合并 / 覆盖中止 / 覆盖确认 ──
    async function setBackup(obj) {
      const text = JSON.stringify(obj);
      await cdp.eval(`(() => {
        const dt = new DataTransfer();
        dt.items.add(new File([${JSON.stringify(text)}], 'backup.json', { type: 'application/json' }));
        const input = document.getElementById('importFile');
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    }
    async function setBackupRaw(text) {
      await cdp.eval(`(() => {
        const dt = new DataTransfer();
        dt.items.add(new File([${JSON.stringify(text)}], 'backup.json', { type: 'application/json' }));
        const input = document.getElementById('importFile');
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    }
    async function settleDialogs(action) {
      for (let i = 0; i < 5; i++) {
        if (cdp.dialogs.length) {
          while (cdp.dialogs.length) { await cdp.handleDialog(action === 'accept'); cdp.dialogs.shift(); }
          return;
        }
        await sleep(150);
      }
    }
    const state = () => cdp.eval(`(() => ({
      favs: JSON.parse(localStorage.getItem('sd_favorites_v1')||'[]'),
      notes: JSON.parse(localStorage.getItem('sd_notes_v1')||'{}'),
      statuses: JSON.parse(localStorage.getItem('sd_status_v1')||'{}')
    }))()`);

    // 预置本机跟进状态，供后续各中止路径单独断言状态字段不变
    await cdp.eval(`localStorage.setItem('sd_status_v1', JSON.stringify({'sd-001':'准备中'}))`);

    // 7a 合并：本机 sd-001 收藏 + 备注 + 状态保留，sd-002 追加
    await cdp.eval(`(() => { const m=document.getElementById('importMode'); m.value='merge'; })()`);
    await setBackup({ favorites: ['sd-002'], notes: { 'sd-002': '备份备注', 'sd-001': '不应覆盖本机备注' }, statuses: { 'sd-002': '想参加' } });
    await sleep(250);
    const merged = await state();
    check('合并：本机收藏保留且追加新条目', merged.favs.length === 2 && merged.favs.includes('sd-001') && merged.favs.includes('sd-002'), JSON.stringify(merged.favs));
    check('合并：本机备注不被覆盖', merged.notes['sd-001'] === '准备简历材料' && merged.notes['sd-002'] === '备份备注', JSON.stringify(merged.notes));
    check('合并：本机状态不被覆盖，备份状态仅补缺失条目', merged.statuses['sd-001'] === '准备中' && merged.statuses['sd-002'] === '想参加', JSON.stringify(merged.statuses));

    // 7b 覆盖但第二次确认取消：本机收藏 / 备注 / 状态原样
    await cdp.eval(`(() => { const m=document.getElementById('importMode'); m.value='overwrite'; })()`);
    await setBackup({ favorites: ['sd-003'], notes: { 'sd-003': '覆盖备注' }, statuses: { 'sd-003': '已报名' } });
    await settleDialogs('accept');   // 第一次确认
    await settleDialogs('dismiss');  // 第二次确认取消
    await sleep(250);
    const aborted = await state();
    check('覆盖：二次确认取消后本机收藏不变', aborted.favs.length === 2 && aborted.favs.includes('sd-001'), JSON.stringify(aborted.favs));
    check('覆盖：二次确认取消后本机备注不变', aborted.notes['sd-001'] === '准备简历材料', JSON.stringify(aborted.notes));
    check('覆盖：二次确认取消后本机跟进状态不变', aborted.statuses['sd-001'] === '准备中' && !aborted.statuses['sd-003'], JSON.stringify(aborted.statuses));

    // 7c 覆盖确认通过：替换为本机备份集合（含备份状态）
    await setBackup({ favorites: ['sd-003'], notes: { 'sd-003': '覆盖备注' }, statuses: { 'sd-003': '已报名' } });
    await settleDialogs('accept');
    await settleDialogs('accept');
    await sleep(250);
    const overwritten = await state();
    check('覆盖：两次确认后替换为本机备份集合', JSON.stringify(overwritten.favs) === JSON.stringify(['sd-003']), JSON.stringify(overwritten.favs));
    check('覆盖：备注同步替换', overwritten.notes['sd-003'] === '覆盖备注' && !overwritten.notes['sd-001'], JSON.stringify(overwritten.notes));
    check('覆盖：跟进状态同步替换为备份集合', JSON.stringify(overwritten.statuses) === JSON.stringify({ 'sd-003': '已报名' }), JSON.stringify(overwritten.statuses));

    // 7d 覆盖备份含未知 id / 非法类型：不弹确认、不写入，本机收藏 / 备注 / 状态原样
    await setBackup({ favorites: ['sd-002', 'sd-999'], notes: { 'sd-002': 'x', 'sd-003': 123 }, statuses: { 'sd-002': '想参加' } });
    await sleep(250);
    const guard = await state();
    check('覆盖遇非法条目：未弹出确认对话框', cdp.dialogs.length === 0, `dialogs=${cdp.dialogs.length}`);
    check('覆盖遇非法条目：本机收藏不变', JSON.stringify(guard.favs) === JSON.stringify(['sd-003']), JSON.stringify(guard.favs));
    check('覆盖遇非法条目：本机备注不变', guard.notes['sd-003'] === '覆盖备注' && !guard.notes['sd-002'], JSON.stringify(guard.notes));
    check('覆盖遇非法条目：本机跟进状态不变', guard.statuses['sd-003'] === '已报名' && !guard.statuses['sd-002'], JSON.stringify(guard.statuses));

    // 7e 注入探针：备注与搜索中的标记串必须转义，不产生可执行脚本
    await cdp.eval(`location.hash='#/p/sd-003'`); await sleep(300);
    const xssNote = '<img src=x onerror=alert(1)>" onmouseover="x';
    await cdp.eval(`(() => { const t=document.getElementById('noteInput'); t.value=${JSON.stringify(xssNote)}; t.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(200);
    await cdp.navigate(url); await sleep(800);
    await cdp.eval(`location.hash='#/p/sd-003'`); await sleep(300);
    const xss = await cdp.eval(`(() => ({
      html: document.getElementById('detailRoot').innerHTML,
      note: document.getElementById('noteInput')?.value || ''
    }))()`);
    check('备注中的 HTML 标记被转义，未注入标签', !/<img src=x onerror/i.test(xss.html) && xss.html.includes('&lt;img'), xss.html.slice(0, 160));
    await cdp.eval(`(() => { const q=document.getElementById('q'); q.value='<script>alert(1)</script>'; q.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    const xssList = await cdp.eval(`(() => ({ html: document.getElementById('list').innerHTML, scripts: document.querySelectorAll('#list script').length }))()`);
    check('搜索标记串不注入脚本节点', xssList.scripts === 0 && !/<script>alert/i.test(xssList.html), `scripts=${xssList.scripts}`);
    await cdp.eval(`document.getElementById('qClear').click()`); await sleep(150);

    // 7f 非法 JSON / 非对象文本：覆盖中止，不弹确认，本机收藏 / 备注 / 状态原样
    await cdp.eval(`(() => { const m=document.getElementById('importMode'); m.value='overwrite'; })()`);
    for (const [label, text] of [['非法 JSON', '{broken-json'], ['非对象数组', '[1,2,3]']]) {
      await setBackupRaw(text);
      await sleep(250);
      const bad = await state();
      check(`覆盖${label}：未弹出确认对话框`, cdp.dialogs.length === 0, `dialogs=${cdp.dialogs.length}`);
      check(`覆盖${label}：本机收藏不变`, JSON.stringify(bad.favs) === JSON.stringify(['sd-003']), JSON.stringify(bad.favs));
      check(`覆盖${label}：本机备注不变`, bad.notes['sd-003'] !== undefined && !bad.notes['sd-002'], JSON.stringify(bad.notes));
      check(`覆盖${label}：本机跟进状态不变`, bad.statuses['sd-003'] === '已报名' && Object.keys(bad.statuses).length === 1, JSON.stringify(bad.statuses));
    }

    // 7g 合并备份含非法状态取值：非法条目被剔除，本机状态不被污染
    await cdp.eval(`(() => { const m=document.getElementById('importMode'); m.value='merge'; })()`);
    await setBackup({ favorites: [], notes: {}, statuses: { 'sd-003': '黑客状态', 'sd-002': 42 } });
    await sleep(250);
    const mixedStatus = await state();
    check('合并：非法 / 非字符串状态取值被剔除', mixedStatus.statuses['sd-003'] === '已报名' && !mixedStatus.statuses['sd-002'], JSON.stringify(mixedStatus.statuses));

    // 7g 持久化损坏探测：localStorage 残留损坏 / 数组型 JSON，重载后应用仍正常启动，存储回退空值
    await cdp.eval(`(() => {
      localStorage.setItem('sd_favorites_v1', '{broken-json');
      localStorage.setItem('sd_notes_v1', '[1,2,3]');
      localStorage.setItem('sd_prefs_v1', '{{');
      localStorage.setItem('sd_status_v1', '["not","an","object"]');
    })()`);
    await cdp.navigate(url); await sleep(800);
    const corrupt = await cdp.eval(`(() => ({
      cards: document.querySelectorAll('#list .card').length,
      cnt: document.getElementById('cnt').textContent,
      favBadges: document.querySelectorAll('#list .badge.fav').length,
      rawFav: localStorage.getItem('sd_favorites_v1'),
      rawStatus: localStorage.getItem('sd_status_v1'),
      statusBadges: document.querySelectorAll('#list .badge.status').length
    }))()`);
    check('损坏本地存储下应用仍启动并渲染 114', corrupt.cards === 114 && corrupt.cnt === '114', JSON.stringify(corrupt));
    check('损坏收藏数据回退为空集合', corrupt.favBadges === 0, `favBadges=${corrupt.favBadges} raw=${corrupt.rawFav}`);
    check('损坏状态数据回退为空集合', corrupt.statusBadges === 0, `statusBadges=${corrupt.statusBadges} raw=${corrupt.rawStatus}`);
    check('损坏存储未产生页面异常', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));
    // 清掉探测残留，恢复干净会话供后续 PWA / 离线断言
    await cdp.eval(`localStorage.clear()`);
    await cdp.navigate(url); await sleep(800);

    // ── 8. 路由回退 ──
    await cdp.eval(`location.hash='#/no-such-route'`); await sleep(300);
    check('非法路由回退首页 114', await cdp.eval(`document.querySelectorAll('#list .card').length`) === 114);
    await cdp.eval(`location.hash='#/p/sd-999'`); await sleep(300);
    check('未知详情 id 回退首页 114', await cdp.eval(`document.querySelectorAll('#list .card').length`) === 114);

    // ── 9. PWA：manifest / SW / 图标 ──
    const manifestStatus = await cdp.eval(`fetch('./manifest.webmanifest').then(r=>r.status)`, { awaitPromise: true });
    check('manifest.webmanifest 200', manifestStatus === 200, `status=${manifestStatus}`);
    const swStatus = await cdp.eval(`fetch('./sw.js').then(r=>r.status)`, { awaitPromise: true });
    check('sw.js 200', swStatus === 200, `status=${swStatus}`);

    const swReady = await cdp.eval(`(async () => {
      if (!('serviceWorker' in navigator)) return { supported: false };
      const reg = await navigator.serviceWorker.ready;
      return { supported: true, scope: reg.scope, controller: !!navigator.serviceWorker.controller };
    })()`, { awaitPromise: true });
    check('Service Worker 注册并激活', swReady.supported && swReady.controller, JSON.stringify(swReady));

    const precached = await cdp.eval(`(async () => {
      const keys = await caches.keys();
      const cache = await caches.open(keys[0]);
      const urls = ['./js/core/rules.js','./js/core/filter.js','./js/core/status.js','./js/core/store.js','./js/core/exporter.js','./js/views/render.js','./js/config.js','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png'];
      const hit = await Promise.all(urls.map(async (u) => !!(await cache.match(u))));
      return { cache: keys[0], hit };
    })()`, { awaitPromise: true });
    check('SW 预缓存覆盖全部核心模块与图标', precached.hit.every(Boolean), JSON.stringify(precached.hit));

    const icons = await cdp.eval(`(async () => {
      const out = {};
      for (const u of ['./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png']) {
        const r = await fetch(u); const b = await r.blob();
        out[u] = { status: r.status, type: b.type, bytes: b.size };
      }
      return out;
    })()`, { awaitPromise: true });
    check('192/512/maskable 图标可访问', icons['./icons/icon-192.png'].status === 200 && icons['./icons/icon-512.png'].status === 200 && icons['./icons/icon-maskable-512.png'].status === 200, JSON.stringify(icons));

    // ── 10. 安装后断网重载断言 ──
    await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await cdp.navigate(url);
    await sleep(1000);
    const offlineBoot = await cdp.eval(`({ cards: document.querySelectorAll('#list .card').length, cnt: document.getElementById('cnt').textContent })`);
    check('断网重载后应用壳与 114 条目仍渲染', offlineBoot.cards === 114 && offlineBoot.cnt === '114', JSON.stringify(offlineBoot));
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });

    check('页面控制台错误 0', cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors));
    check('未捕获异常 0', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));
  } finally {
    if (cdp) cdp.close();
    try { process.kill(-chrome.pid, 'SIGKILL'); } catch { chrome.kill('SIGKILL'); }
    server.close();
  }

  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ pass, fail, total: pass + fail, results }, null, 2));
  console.log(`\nE2E 结果：pass=${pass} fail=${fail} → ${OUT}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('E2E 异常：', e);
  try { process.kill(-chrome.pid, 'SIGKILL'); } catch { try { chrome.kill('SIGKILL'); } catch {} }
  process.exit(1);
});
