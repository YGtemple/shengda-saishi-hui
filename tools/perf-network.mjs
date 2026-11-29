// 弱网节流 + SW 二次命中采样（零依赖 CDP + 系统 Chromium）。
// 场景：① 慢 3G 节流下冷加载；② 恢复正常网络后二次加载（走 SW / HTTP 缓存）。
// 结果写 JSON（默认 artifacts/perf-network.json）；容器采样，非真机基准，仅用于回归对比。
// 用法：node tools/perf-network.mjs [输出 JSON 路径]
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
const OUT = process.argv[2] || process.env.PERF_NETWORK_OUT || path.join(root, 'artifacts', 'perf-network.json');

if (!existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('www/ 产物不存在，请先运行 npm run build');
  process.exit(2);
}

const CHROMIUM = process.env.CHROMIUM_BIN || '/usr/local/bin/chromium';
const DEBUG_PORT = 9333;

// 慢 3G：下行 750 kbps（93,750 B/s）、上行 256 kbps（32,000 B/s）、往返延迟 400 ms
const SLOW_3G = { offline: false, latency: 400, downloadThroughput: 93750, uploadThroughput: 32000 };
const UNTHROTTLED = { offline: false, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };

function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  return {
    repeats: s.length,
    minMs: +s[0].toFixed(3),
    medianMs: +s[Math.floor(s.length / 2)].toFixed(3),
    maxMs: +s[s.length - 1].toFixed(3)
  };
}

async function readNav(cdp) {
  return cdp.eval(`(() => {
    const p = performance.getEntriesByType('navigation')[0] || {};
    return {
      dclMs: +(p.domContentLoadedEventEnd || 0).toFixed(0),
      loadMs: +(p.loadEventEnd || 0).toFixed(0),
      cards: document.querySelectorAll('#list .card').length
    };
  })()`);
}

async function cacheHitSummary(cdp) {
  return cdp.eval(`(() => {
    const res = performance.getEntriesByType('resource');
    const js = res.filter((r) => r.name.endsWith('.js') || r.name.endsWith('.css') || r.name.endsWith('.json'));
    const fromCache = js.filter((r) => r.transferSize === 0);
    return { total: js.length, fromCache: fromCache.length, sample: js.slice(0, 6).map((r) => ({ name: r.name.split('/').pop(), transferSize: r.transferSize })) };
  })()`);
}

async function main() {
  const { server, url } = await startStaticServer(wwwDir, 8775);
  const profile = mkdtempSync(path.join(tmpdir(), 'perf-net-chrome-'));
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

    // 首次正常加载，激活 SW 并预热缓存
    await cdp.navigate(url);
    await sleep(1000);

    // ① 慢 3G 节流冷加载：3 次采样留分布
    const slowSamples = [];
    for (let i = 0; i < 3; i++) {
      await cdp.send('Network.emulateNetworkConditions', SLOW_3G);
      await cdp.navigate(url);
      await sleep(1200);
      slowSamples.push(await readNav(cdp));
      await cdp.send('Network.emulateNetworkConditions', UNTHROTTLED);
    }

    // ② 恢复网络，正常二次 / 三次加载（SW 预缓存 + HTTP 缓存命中）
    const warmSamples = [];
    for (let i = 0; i < 2; i++) {
      await cdp.navigate(url);
      await sleep(800);
      warmSamples.push(await readNav(cdp));
    }
    const cache = await cacheHitSummary(cdp);
    const slowDcl = stats(slowSamples.map((s) => s.dclMs));
    const slowLoad = stats(slowSamples.map((s) => s.loadMs));
    const warmDcl = stats(warmSamples.map((s) => s.dclMs));
    const cacheRatio = cache.total === 0 ? 1 : cache.fromCache / cache.total;
    const budgetChecks = [
      { name: '慢 3G DCL 中位', actual: slowDcl.medianMs, limit: 3000, unit: 'ms', passed: slowDcl.medianMs <= 3000 },
      { name: '慢 3G load 中位', actual: slowLoad.medianMs, limit: 4000, unit: 'ms', passed: slowLoad.medianMs <= 4000 },
      { name: '回暖 DCL 中位', actual: warmDcl.medianMs, limit: 1000, unit: 'ms', passed: warmDcl.medianMs <= 1000 },
      { name: '二次加载缓存命中比例', actual: +cacheRatio.toFixed(2), limit: 1, unit: 'ratio', passed: cacheRatio === 1 },
      { name: '首屏卡片数', actual: slowSamples[slowSamples.length - 1].cards, limit: 114, unit: '条', passed: slowSamples[slowSamples.length - 1].cards === 114 },
      { name: '控制台错误', actual: cdp.consoleErrors.length, limit: 0, unit: '个', passed: cdp.consoleErrors.length === 0 },
      { name: '未捕获异常', actual: cdp.pageErrors.length, limit: 0, unit: '个', passed: cdp.pageErrors.length === 0 }
    ];

    const warmLoad = stats(warmSamples.map((s) => s.loadMs));
    const report = {
      environment: {
        browser: 'Chromium headless 146',
        note: '容器采样，非真机基准；弱网为 CDP 节流模拟，低端 Android 帧率/内存未度量',
        throttle: 'slow-3g: latency 400ms, downlink 750kbps, uplink 256kbps'
      },
      slow3gCold: {
        samples: slowSamples,
        dclStats: slowDcl,
        loadStats: slowLoad,
        cards: slowSamples[slowSamples.length - 1].cards
      },
      warmCacheSecondLoad: {
        samples: warmSamples,
        dclStats: warmDcl,
        loadStats: warmLoad,
        cards: warmSamples[warmSamples.length - 1].cards
      },
      resourceCacheHits: cache,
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

main().catch((e) => { console.error('弱网采样异常：', e); process.exit(1); });
