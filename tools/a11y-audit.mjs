// 可访问性 / 移动端触控 / 键盘静态审计（零依赖 CDP + 系统 Chromium）。
// 检查：重复 id、无可名按钮/链接、未标注输入控件、过小触控目标、正序 tabindex、
// 标题层级跳跃、装饰性 SVG 未标记 aria-hidden、html lang。
// 判定：fails 非空即退出码 1；warns 为低于 44px 触控目标等改进项，不阻断。
// 用法：node tools/a11y-audit.mjs [输出 JSON 路径]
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
const OUT = process.argv[2] || process.env.A11Y_OUT || path.join(root, 'artifacts', 'a11y-audit.json');

if (!existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('www/ 产物不存在，请先运行 npm run build');
  process.exit(2);
}

const CHROMIUM = process.env.CHROMIUM_BIN || '/usr/local/bin/chromium';
const DEBUG_PORT = 9334;
const MIN_TOUCH = 44;   // 推荐触控目标边长（px）
const MIN_FAIL = 24;    // 低于此值记为失败

async function main() {
  const { server, url } = await startStaticServer(wwwDir, 8776);
  const profile = mkdtempSync(path.join(tmpdir(), 'a11y-chrome-'));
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
    await cdp.navigate(url);
    await sleep(800);

    const a = await cdp.eval(`(() => {
      const visible = (el) => !el.hasAttribute('hidden') && el.offsetParent !== null;
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
      const nameless = [];
      document.querySelectorAll('button, a').forEach((el) => {
        const name = (el.getAttribute('aria-label') || el.textContent || '').trim();
        if (!name) nameless.push(el.tagName + '.' + (el.className || '').toString().split(' ')[0]);
      });
      const unlabelled = [];
      document.querySelectorAll('input, select, textarea').forEach((el) => {
        const labelled = el.getAttribute('aria-label') || document.querySelector('label[for="' + el.id + '"]');
        if (!labelled) unlabelled.push(el.tagName + '#' + el.id);
      });
      const small = [];
      document.querySelectorAll('button, a, select, .chip').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && (r.height < ${MIN_TOUCH} || r.width < ${MIN_TOUCH})) {
          small.push({ tag: el.tagName, cls: (el.className || '').toString().split(' ')[0], h: Math.round(r.height), w: Math.round(r.width) });
        }
      });
      const positiveTab = [...document.querySelectorAll('[tabindex]')].filter((e) => +e.getAttribute('tabindex') > 0).length;
      const headings = [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => +h.tagName[1]);
      let headingSkip = false;
      for (let i = 1; i < headings.length; i++) if (headings[i] - headings[i - 1] > 1) headingSkip = true;
      const svgNoHidden = [...document.querySelectorAll('button svg, a svg')].filter((s) => !s.getAttribute('aria-hidden')).length;

      // 键盘可聚焦元素（可见）与 DOM 顺序
      const focusables = [...document.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(visible);
      const accessibleName = (el) => (el.getAttribute('aria-label')
        || el.textContent
        || (el.id && document.querySelector('label[for="' + el.id + '"]')?.textContent)
        || '').trim();
      const focusableNames = focusables.map(accessibleName);
      const focusableNameless = focusables.filter((el) => !accessibleName(el))
        .map((el) => el.tagName + '.' + (el.className || '').toString().split(' ')[0]);
      const btnNoType = [...document.querySelectorAll('button')].filter((b) => !b.getAttribute('type')).map((b) => b.className || 'button');

      // 读屏语义地标 / 标题 / 跳转链接 / 实时区域
      const mains = [...document.querySelectorAll('main')].filter(visible);
      const navs = [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label') || '');
      const h1s = [...document.querySelectorAll('h1')].filter(visible);
      const skip = document.querySelector('a.skip-link[href^="#"]');
      const skipTarget = skip ? document.querySelector(skip.getAttribute('href')) : null;
      const liveRegions = document.querySelectorAll('[aria-live]').length;
      const imgsNoAlt = [...document.querySelectorAll('img')].filter((im) => !im.hasAttribute('alt')).length;

      return {
        dup, nameless, unlabelled, small, positiveTab, headingSkip,
        svgNoHidden, lang: document.documentElement.getAttribute('lang') || '',
        controls: document.querySelectorAll('button, a, input, select, textarea').length,
        focusableCount: focusables.length, focusableNameless, btnNoType,
        mainCount: mains.length, navLabels: navs, h1Count: h1s.length,
        skipPresent: !!skip, skipTargetPresent: !!skipTarget, liveRegions, imgsNoAlt
      };
    })()`);

    // 真实键盘 Tab 遍历：记录焦点落点序列，确认焦点能进入控件且不卡死在 body
    const kbSeq = [];
    for (let i = 0; i < 12; i++) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
      const el = await cdp.eval(`(() => { const a = document.activeElement; return a ? a.tagName + '.' + (a.className || '').toString().split(' ')[0] : ''; })()`);
      kbSeq.push(el);
    }
    const kbFocused = kbSeq.filter((s) => s && !s.startsWith('BODY')).length;

    const fails = [];
    const warns = [];
    if (a.dup.length) fails.push(`重复 id: ${a.dup.join(', ')}`);
    if (a.nameless.length) fails.push(`无可访问名称的按钮/链接: ${a.nameless.join(', ')}`);
    if (a.unlabelled.length) fails.push(`未标注的输入控件: ${a.unlabelled.join(', ')}`);
    if (a.positiveTab > 0) fails.push(`存在正序 tabindex: ${a.positiveTab} 处`);
    if (a.headingSkip) fails.push('标题层级存在跳跃');
    if (!a.lang) fails.push('html 缺少 lang 属性');
    for (const s of a.small) {
      if (s.h < MIN_FAIL || s.w < MIN_FAIL) fails.push(`触控目标过小(<${MIN_FAIL}px): ${s.tag}.${s.cls} ${s.w}x${s.h}`);
      else warns.push(`触控目标小于 ${MIN_TOUCH}px: ${s.tag}.${s.cls} ${s.w}x${s.h}`);
    }
    if (a.svgNoHidden > 0) warns.push(`${a.svgNoHidden} 处按钮/链接内装饰 SVG 未标 aria-hidden`);

    // 读屏语义 / 键盘焦点抽检
    if (a.mainCount !== 1) fails.push(`可见主地标 main 数量=${a.mainCount}（应为 1）`);
    if (a.h1Count !== 1) fails.push(`可见 h1 数量=${a.h1Count}（应为 1）`);
    if (a.navLabels.some((l) => !l)) fails.push('导航地标缺少 aria-label');
    if (!a.skipPresent) fails.push('缺少跳到主内容的 skip-link');
    if (a.skipPresent && !a.skipTargetPresent) fails.push('skip-link 锚点目标不存在');
    if (a.focusableNameless.length) fails.push(`可聚焦控件无可访问名称: ${a.focusableNameless.join(', ')}`);
    if (a.btnNoType.length) fails.push(`按钮未声明 type: ${a.btnNoType.join(', ')}`);
    if (a.imgsNoAlt > 0) fails.push(`图片缺少 alt: ${a.imgsNoAlt} 处`);
    if (a.liveRegions === 0) warns.push('未检测到 aria-live 实时区域');
    if (kbFocused === 0) fails.push('Tab 键盘遍历未能进入任何控件');

    const report = {
      environment: { note: '无头 Chromium 容器采样；触控尺寸为视口布局实测，真机缩放另核' },
      controls: a.controls,
      keyboard: { tabs: kbSeq.length, focused: kbFocused, sequence: kbSeq },
      fails, warns,
      raw: a,
      passed: fails.length === 0
    };
    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    console.log(`\na11y 审计：fails=${fails.length} warns=${warns.length} → ${OUT}`);
    process.exitCode = fails.length === 0 ? 0 : 1;
  } finally {
    if (cdp) cdp.close();
    try { process.kill(-chrome.pid, 'SIGKILL'); } catch { chrome.kill('SIGKILL'); }
    server.close();
  }
}

main().catch((e) => { console.error('a11y 审计异常：', e); process.exit(1); });
