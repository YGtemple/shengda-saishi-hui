// 浏览器侧性能采样（零依赖 CDP + 系统 Chromium）：冷加载 DCL/load、搜索重渲染、详情打开、JS heap。
// 结果写 JSON（默认 artifacts/perf-browser.json）；docs/perf-report.md 数字必须与本文件留存一致。
// 用法：node tools/perf-browser.mjs [输出 JSON 路径]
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
const OUT = process.argv[2] || process.env.PERF_OUT || path.join(root, 'artifacts', 'perf-browser.json');

if (!existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('www/ 产物不存在，请先运行 npm run build');
  process.exit(2);
}

const CHROMIUM = process.env.CHROMIUM_BIN || '/usr/local/bin/chromium';
const DEBUG_PORT = 9332;

function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  return {
    repeats: s.length,
    minMs: +s[0].toFixed(3),
    medianMs: +s[Math.floor(s.length / 2)].toFixed(3),
    maxMs: +s[s.length - 1].toFixed(3)
  };
}

async function main() {
  const { server, url } = await startStaticServer(wwwDir, 8774);
  const profile = mkdtempSync(path.join(tmpdir(), 'perf-chrome-'));
  const chrome = spawn(CHROMIUM, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-setuid-sandbox',
    `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore', detached: true });

  let cdp;
  try {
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

    // 冷加载 5 次（多次采样留分布，非单次基准）
    const dcl = [], load = [];
    let cards = 0;
    for (let i = 0; i < 5; i++) {
      await cdp.navigate(url);
      await sleep(700);
      const t = await cdp.eval(`(() => {
        const p = performance.getEntriesByType('navigation')[0] || {};
        return { dcl: +(p.domContentLoadedEventEnd || 0).toFixed(0), load: +(p.loadEventEnd || 0).toFixed(0), cards: document.querySelectorAll('#list .card').length };
      })()`);
      dcl.push(t.dcl); load.push(t.load); cards = t.cards;
    }

    // 搜索重渲染 30 次（页面侧 performance.now 计时，走 search 事件同步渲染路径）
    await cdp.navigate(url); await sleep(700);
    const searchMs = await cdp.eval(`(() => {
      const q = document.getElementById('q');
      const samples = [];
      for (let i = 0; i < 30; i++) {
        q.value = i % 2 ? '竞赛' : '大学';
        const t0 = performance.now();
        q.dispatchEvent(new Event('search', { bubbles: true }));
        samples.push(performance.now() - t0);
      }
      return samples;
    })()`, { awaitPromise: true });

    // 详情打开（页面侧计时；不含额外固定等待）
    const detail = await cdp.eval(`(async () => {
      const t0 = performance.now();
      location.hash = '#/p/sd-001';
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { ms: performance.now() - t0, panels: document.querySelectorAll('#detailRoot .panel').length };
    })()`, { awaitPromise: true });
    const detailMs = detail.ms;
    const panels = detail.panels;

    const heap = await cdp.eval(`(() => { const m = performance.memory || {}; return { usedJSHeapSize: m.usedJSHeapSize || 0, totalJSHeapSize: m.totalJSHeapSize || 0 }; })()`);

    const budgetChecks = [
      { name: '首屏卡片数', actual: cards, limit: 114, unit: '条', passed: cards === 114 },
      { name: '冷加载 DCL 中位', actual: stats(dcl).medianMs, limit: 500, unit: 'ms', passed: stats(dcl).medianMs <= 500 },
      { name: '冷加载 load 中位', actual: stats(load).medianMs, limit: 1000, unit: 'ms', passed: stats(load).medianMs <= 1000 },
      { name: '搜索重渲染中位', actual: stats(searchMs).medianMs, limit: 20, unit: 'ms', passed: stats(searchMs).medianMs <= 20 },
      { name: '详情打开', actual: +detailMs.toFixed(1), limit: 300, unit: 'ms', passed: detailMs <= 300 },
      { name: 'used JS heap', actual: +(heap.usedJSHeapSize / 1048576).toFixed(2), limit: 16, unit: 'MB', passed: heap.usedJSHeapSize / 1048576 <= 16 },
      { name: '控制台错误', actual: cdp.consoleErrors.length, limit: 0, unit: '个', passed: cdp.consoleErrors.length === 0 },
      { name: '未捕获异常', actual: cdp.pageErrors.length, limit: 0, unit: '个', passed: cdp.pageErrors.length === 0 }
    ];

    const report = {
      environment: { browser: 'Chromium headless 146', note: '容器单次/多次采样，非真机基准；仅用于回归对比' },
      coldLoad: { dclMs: dcl, loadMs: load, dclStats: stats(dcl), loadStats: stats(load), cards },
      searchRerender: stats(searchMs),
      detailOpen: { ms: +detailMs.toFixed(1), panels },
      heap: { usedMB: +(heap.usedJSHeapSize / 1048576).toFixed(2), totalMB: +(heap.totalJSHeapSize / 1048576).toFixed(2) },
      consoleErrors: cdp.consoleErrors.length,
      pageErrors: cdp.pageErrors.length,
      budget: { passed: budgetChecks.every((c) => c.passed), checks: budgetChecks }
    };

    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (cdp) cdp.close();
    try { process.kill(-chrome.pid, 'SIGKILL'); } catch { chrome.kill('SIGKILL'); }
    server.close();
  }
}

main().catch((e) => { console.error('perf 异常：', e); process.exit(1); });
