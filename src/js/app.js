// 应用主控：路由、状态、DOM 绑定。纯逻辑在 core/，渲染在 views/。
import DATA from './dataset.js';
import { CONFIG } from './config.js';
import { validateDataset } from './core/rules.js';
import { emptyFilter, applyFilter, summarize, sortItems } from './core/filter.js';
import { createStore } from './core/store.js';
import { directoryCSV, directoryJSON, parseFavoriteBackup } from './core/exporter.js';
import * as R from './views/render.js';

const store = createStore();
if (typeof window !== 'undefined') window.__sdStore = store;
const items = (DATA && DATA.items) || [];
const byId = new Map(items.map((i) => [i.id, i]));
const state = {
  filter: { ...emptyFilter() },
  sort: 'default',
  route: 'home',
  detailId: null
};

const $ = (id) => document.getElementById(id);

function syncStorageNotice() {
  const notice = $('storageNotice');
  if (!notice) return;
  notice.hidden = !store.getStorageStatus().failed;
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast on';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

function failBoot(message) {
  const root = $('errorRoot');
  root.hidden = false;
  root.innerHTML = `<div class="error-box"><b>数据加载失败</b><p>${escapeHtmlSafe(message)}</p><p>请重新加载页面；若持续出现，联系项目组技术维护。</p></div>`;
}
function escapeHtmlSafe(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* ── 统计 / 图例 ── */
function renderStats() {
  $('statBar').innerHTML = R.statsHtml(summarize(items));
  $('legendBar').innerHTML = `
    <span><i class="k nat"></i>国家级</span>
    <span><i class="k prov"></i>省级</span>
    <span><i class="k school"></i>校内</span>
    <span><i class="k ind"></i>行业级</span>
    <span><i class="k pending"></i>待核实</span>`;
}

function renderChips() {
  const summary = summarize(items);
  const cats = Object.entries(summary.byCategory).map(([name, n]) => ({ name, n }));
  // 公共考试、公共比赛在前，其余按名称排序
  const head = cats.filter((c) => c.name === '公共考试' || c.name === '公共比赛');
  const rest = cats.filter((c) => c.name !== '公共考试' && c.name !== '公共比赛')
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  $('chips').innerHTML = R.chipsHtml({ total: items.length, list: [...head, ...rest] }, state.filter.category);
}

function renderLevelSeg() {
  $('levelSeg').innerHTML = R.levelSegHtml(state.filter.level);
}

function currentFiltered() {
  const ctx = {
    favoriteIds: store.getFavoriteIds(),
    notes: store.getNotes(),
    statuses: store.getStatuses()
  };
  return sortItems(applyFilter(items, state.filter, ctx), state.sort);
}

function renderList() {
  const list = $('list');
  const arr = currentFiltered();
  $('cnt').textContent = arr.length;
  const dirty = state.filter.q || state.filter.level !== '全部' || state.filter.category !== '全部' ||
    state.filter.type !== '全部' || state.filter.linkStatus !== '全部' || state.filter.favoriteOnly ||
    state.filter.status !== '全部' || state.filter.noteOnly;
  $('reset').hidden = !dirty;

  if (!arr.length) {
    list.innerHTML = R.emptyHtml('没有匹配的赛事', '换个关键词，或把级别、学院、链接状态筛选放宽试试。');
    return;
  }
  const fav = new Set(store.getFavoriteIds());
  const statuses = store.getStatuses();
  list.innerHTML = arr.map((item) => R.cardHtml(item, { fav: fav.has(item.id), statuses })).join('');
}

function renderHome() {
  renderStats();
  renderChips();
  renderLevelSeg();
  renderList();
}

/* ── 详情 ── */
function renderDetail(id) {
  const item = byId.get(id);
  const root = $('detailRoot');
  if (!item) { root.innerHTML = ''; location.hash = '#/home'; return; }
  const fav = store.isFavorite(id);
  const status = store.getStatus(id);
  root.innerHTML = R.detailHtml(item, { fav, note: store.getNote(id), status });

  // 键盘 / 读屏：进入详情后把焦点移回详情头部返回按钮，避免焦点遗留在原卡片
  $('backBtn').focus();
  $('backBtn').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/home');
  $('backBtn2').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/home');
  $('favToggle').onclick = () => {
    const now = store.toggleFavorite(id);
    syncStorageNotice();
    toast(now ? '已加入收藏' : '已取消收藏');
    renderDetail(id);
  };
  const noteInput = $('noteInput');
  if (noteInput) {
    noteInput.addEventListener('change', () => {
      store.setNote(id, noteInput.value);
      syncStorageNotice();
      toast('备注已保存到本机');
    });
  }
  const statusSelect = $('statusSelect');
  if (statusSelect) {
    statusSelect.addEventListener('change', () => {
      store.setStatus(id, statusSelect.value);
      syncStorageNotice();
      toast(statusSelect.value ? '跟进状态已保存到本机' : '已清除跟进状态');
      renderDetail(id);
    });
  }
}

/* ── 收藏页 ── */
function renderFavorites() {
  const favIds = store.getFavoriteIds();
  const arr = favIds.map((id) => byId.get(id)).filter(Boolean);
  const list = $('favList');
  if (!arr.length) {
    list.innerHTML = R.emptyHtml('还没有收藏', '在赛事详情页点「收藏本条」，收藏只保存在此设备。');
    return;
  }
  const statuses = store.getStatuses();
  list.innerHTML = arr.map((item) => R.cardHtml(item, { fav: true, statuses })).join('');
}

/* ── 路由 ── */
const VIEWS = { home: 'v-home', detail: 'v-detail', favorites: 'v-fav', team: 'v-team', help: 'v-help' };

function route() {
  const h = (location.hash || '#/home').replace(/^#\/?/, '');
  const parts = h.split('/');
  let name = parts[0] || 'home';
  if (name === 'p') name = 'detail';
  if (!VIEWS[name]) { name = 'home'; }

  Object.entries(VIEWS).forEach(([key, el]) => { $(el).hidden = key !== name; });

  if (name === 'detail') {
    const id = parts[1];
    state.detailId = id;
    renderDetail(id);
  } else if (name === 'favorites') {
    renderFavorites();
  } else if (name === 'home') {
    renderHome();
  }

  document.querySelectorAll('.nav a').forEach((a) => {
    a.classList.toggle('on', a.getAttribute('data-r') === name);
  });
  window.scrollTo(0, 0);
}

/* ── 导出 / 导入 ── */
function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindExportImport() {
  $('exportFav').onclick = () => {
    download('shengda-favorites-backup.json', JSON.stringify(store.exportLocal(), null, 2), 'application/json');
    toast('收藏备份已导出');
  };
  $('exportDirJson').onclick = () => {
    download('shengda-saishi-directory.json', directoryJSON(DATA), 'application/json');
    toast('目录 JSON 已导出');
  };
  $('exportDirCsv').onclick = () => {
    download('shengda-saishi-directory.csv', '\ufeff' + directoryCSV(items), 'text/csv;charset=utf-8');
    toast('目录 CSV 已导出');
  };
  $('importFav').onclick = () => $('importFile').click();
  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const mode = $('importMode').value === 'overwrite' ? 'overwrite' : 'merge';
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseFavoriteBackup(reader.result, [...byId.keys()]);

      // 覆盖模式：备份含未知 id / 非法类型条目（或不是合法 JSON）时，在任何确认弹窗
      // 与任何写入之前中止，本机收藏与备注原样保留；不允许用清洗后的半合法集合替换本机数据。
      if (mode === 'overwrite' && !parsed.ok) {
        toast('覆盖导入已中止：备份含未知或非法条目（' + parsed.errors.slice(0, 2).join('；') + '），本机数据未改动');
        renderFavorites();
        return;
      }

      if (mode === 'overwrite') {
        // 破坏性操作：两次确认，任一取消即中止，本机数据保持原样。
        const favN = store.getFavoriteIds().length;
        const noteN = Object.keys(store.getNotes()).length;
        const statusN = Object.keys(store.getStatuses()).length;
        const first = window.confirm(
          `覆盖导入将替换本机现有 ${favN} 条收藏、${noteN} 条备注、${statusN} 条跟进状态，此操作不可恢复。确定继续吗？`
        );
        if (!first) { toast('已取消覆盖导入，本机数据未改动'); return; }
        const second = window.confirm(
          '再次确认：覆盖会清空本机现有收藏、备注与跟进状态，仅保留备份中的条目。确定覆盖吗？'
        );
        if (!second) { toast('已取消覆盖导入，本机数据未改动'); return; }
      }

      const result = store.importLocal(
        { favorites: parsed.favorites, notes: parsed.notes, statuses: parsed.statuses },
        [...byId.keys()],
        mode
      );
      syncStorageNotice();
      if (result.ok) {
        toast(mode === 'overwrite' ? `覆盖完成：现 ${result.count} 条收藏` : `已合并 ${result.added} 条新收藏，现共 ${result.count} 条`);
      } else {
        toast('导入未生效：' + (result.errors.length ? result.errors.slice(0, 2).join('；') : parsed.errors.slice(0, 2).join('；')));
      }
      renderFavorites();
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  });
  $('clearFav').onclick = () => {
    if (confirm('确定清空本机全部收藏、备注与跟进状态吗？此操作不可恢复。')) {
      store.clearLocal();
      syncStorageNotice();
      renderFavorites();
      toast('本机收藏与备注已清空');
    }
  };
  $('storageRetry').onclick = () => {
    const ok = store.retryPersist();
    syncStorageNotice();
    if (ok) toast('本地存储已恢复可写');
  };
}

/* ── 事件绑定 ── */
function bindEvents() {
  const q = $('q');
  let deb;
  q.addEventListener('input', () => {
    clearTimeout(deb);
    deb = setTimeout(() => { state.filter.q = q.value.trim(); renderList(); }, 100);
  });
  q.addEventListener('search', () => { state.filter.q = q.value.trim(); renderList(); });
  $('qClear').onclick = () => { q.value = ''; state.filter.q = ''; renderList(); q.focus(); };

  $('levelSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lv]');
    if (!btn) return;
    state.filter.level = btn.dataset.lv;
    renderLevelSeg();
    renderList();
  });

  $('chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cat]');
    if (!btn) return;
    state.filter.category = btn.dataset.cat;
    renderChips();
    renderList();
  });

  $('typeFilter').addEventListener('change', (e) => { state.filter.type = e.target.value; renderList(); });
  $('linkFilter').addEventListener('change', (e) => { state.filter.linkStatus = e.target.value; renderList(); });
  $('sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; renderList(); });
  $('statusFilter').addEventListener('change', (e) => { state.filter.status = e.target.value; renderList(); });

  $('favOnly').addEventListener('click', () => {
    state.filter.favoriteOnly = !state.filter.favoriteOnly;
    $('favOnly').setAttribute('aria-pressed', String(state.filter.favoriteOnly));
    renderList();
  });
  $('noteOnly').addEventListener('click', () => {
    state.filter.noteOnly = !state.filter.noteOnly;
    $('noteOnly').setAttribute('aria-pressed', String(state.filter.noteOnly));
    renderList();
  });

  $('reset').onclick = () => {
    state.filter = { ...emptyFilter() };
    q.value = '';
    $('typeFilter').value = '全部';
    $('linkFilter').value = '全部';
    $('sortSelect').value = 'default';
    $('statusFilter').value = '全部';
    state.sort = 'default';
    state.filter.favoriteOnly = false;
    state.filter.noteOnly = false;
    $('favOnly').setAttribute('aria-pressed', 'false');
    $('noteOnly').setAttribute('aria-pressed', 'false');
    renderChips(); renderLevelSeg(); renderList();
  };

  document.getElementById('list').addEventListener('click', (e) => {
    const card = e.target.closest('.card[data-id]');
    if (card) location.hash = '#/p/' + card.dataset.id;
  });
  document.getElementById('favList').addEventListener('click', (e) => {
    const card = e.target.closest('.card[data-id]');
    if (card) location.hash = '#/p/' + card.dataset.id;
  });

  window.addEventListener('hashchange', route);
}

function renderStatic() {
  $('teamLinks').innerHTML = R.teamHtml(CONFIG);
  $('helpBody').innerHTML = R.helpHtml();
  if (!CONFIG.isOfficial) {
    const df = $('demoFlag'); if (df) df.style.display = '';
  } else {
    const df = $('demoFlag'); if (df) df.style.display = 'none';
  }
  if (CONFIG.icpNo) {
    $('icpLine').innerHTML = `<a class="icp-link" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${escapeHtmlSafe(CONFIG.icpNo)}</a>`;
  }
}

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {/* 离线缓存失败不影响浏览 */});
  }
}

/* ── 启动 ── */
function boot() {
  const check = validateDataset(DATA);
  if (!check.ok) {
    failBoot('数据集校验未通过：' + check.errors.slice(0, 3).join('；'));
    return;
  }
  bindEvents();
  bindExportImport();
  renderStatic();
  route();
  registerSW();
}

boot();
