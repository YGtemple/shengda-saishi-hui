// 基线导入器（一次性 / 可重复执行）：
// 读取 data/baseline/ 下从 main 分支原样拉取的 TSV 与 index.html，
// 规范化生成 data/competitions.json。
// 纪律：链接状态只沿用基线自报值，本轮不联网复核、不把失败/待核实改为可用。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const baselineDir = path.join(root, 'data', 'baseline');
const outFile = path.join(root, 'data', 'competitions.json');

const BASELINE_COMMIT = 'f116e0020e1729c62c7c85cd6d468ee7420c3ca1';
const COLLECTED_AT = '2026-10-10'; // 基线说明中记载的采集日期

const LEVELS = ['国家级', '省级', '校内', '行业级', '待核实'];
const TYPES = ['考试', '竞赛'];

// 基线「收录依据」→ 结构化链接核验状态（不重新探测）
const LINK_STATUS_MAP = {
  '成功': 'ok',
  '网页存档': 'archive',
  '失败': 'broken',
  '官方考试项目页': 'listed',
  '官方测试网站': 'listed',
  '学院官网通知': 'listed',
  '学院官网报道': 'listed'
};

function norm(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/["“”]/g, '')
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')');
}

function parseTsv(text) {
  const lines = text.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const header = lines[0].split('\t');
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    const row = {};
    header.forEach((h, i) => { row[h] = (cells[i] ?? '').trim(); });
    return row;
  });
}

function parseHtmlArray(html) {
  const m = /\nvar COMPETITIONS = (\[[\s\S]*?\]\s*);\s*\n/.exec(html);
  if (!m) throw new Error('未在基线 index.html 中找到 COMPETITIONS 数组');
  return JSON.parse(m[1]);
}

function main() {
  const tsvText = readFileSync(path.join(baselineDir, '分类核对表.tsv'), 'utf8');
  const htmlText = readFileSync(path.join(baselineDir, 'index.html'), 'utf8');
  const tsvRows = parseTsv(tsvText);
  const htmlArr = parseHtmlArray(htmlText);

  const htmlMap = new Map();
  for (const c of htmlArr) {
    const k = norm(c.name);
    if (!htmlMap.has(k)) htmlMap.set(k, []);
    htmlMap.get(k).push(c);
  }

  const items = [];
  const unmatchedTsv = [];
  const mismatches = [];

  for (const row of tsvRows) {
    const key = norm(row['条目全称']);
    const bucket = htmlMap.get(key);
    if (!bucket || !bucket.length) { unmatchedTsv.push(row['序号']); continue; }
    const h = bucket.shift();

    // 字段一致性核对（占位链接除外：TSV 用「（无）」，HTML 用空串）
    for (const [tField, hField, label] of [
      ['主办单位', 'organizer', 'organizer'],
      ['级别', 'level', 'level'],
      ['归入分区', 'category', 'category'],
      ['级别判定依据', 'levelBasis', 'levelBasis']
    ]) {
      if (row[tField] !== (h[hField] ?? '')) {
        mismatches.push({ seq: row['序号'], field: label, tsv: row[tField], html: h[hField] });
      }
    }

    const rawUrl = row['官方链接'];
    const url = rawUrl === '（无）' ? '' : rawUrl;
    const src = row['收录依据'];
    const status = LINK_STATUS_MAP[src] ?? 'listed';

    const stagesRaw = (row['晋级路径'] || '').trim();
    const stages = stagesRaw ? stagesRaw.split('→').map((s) => s.trim()).filter(Boolean) : null;

    const evidence = (row['收录证据'] || h.evidence || '').trim() || null;
    const note = h.note ? h.note.trim() : null;

    items.push({
      id: `sd-${String(row['序号']).padStart(3, '0')}`,
      seq: Number(row['序号']),
      type: TYPES.includes(row['类型']) ? row['类型'] : '竞赛',
      name: row['条目全称'],
      short: h.short ?? '',
      category: row['归入分区'],
      organizer: row['主办单位'],
      level: LEVELS.includes(row['级别']) ? row['级别'] : '待核实',
      orgType: row['主办方性质'],
      orgTier: h.orgTier ?? null,
      url,
      link: {
        status,
        source: src,
        checkedAt: null,
        note: '状态为 2026-10-10 基线自报；本轮未联网复核外链可达性。'
      },
      levelBasis: row['级别判定依据'],
      note,
      stages,
      stageBasis: h.stageBasis ?? null,
      topLevel: h.topLevel ?? null,
      evidence
    });
  }

  const unmatchedHtml = [];
  for (const [, bucket] of htmlMap) for (const h of bucket) unmatchedHtml.push(h.name);

  if (unmatchedTsv.length || unmatchedHtml.length || mismatches.length) {
    console.error('基线一致性告警：', { unmatchedTsv, unmatchedHtml, mismatches });
  }

  const counts = {
    total: items.length,
    byLevel: Object.fromEntries(LEVELS.map((l) => [l, items.filter((i) => i.level === l).length])),
    byType: Object.fromEntries(TYPES.map((t) => [t, items.filter((i) => i.type === t).length])),
    byCategory: {},
    byLinkStatus: {}
  };
  for (const i of items) {
    counts.byCategory[i.category] = (counts.byCategory[i.category] || 0) + 1;
    counts.byLinkStatus[i.link.status] = (counts.byLinkStatus[i.link.status] || 0) + 1;
  }

  const payload = {
    meta: {
      schemaVersion: '1.0.0',
      title: '升达赛事汇 · 校园赛事与考试只读目录',
      baseline: {
        repo: 'YGtemple/shengda-saishi-hui',
        branch: 'main',
        commit: BASELINE_COMMIT,
        collectedAt: COLLECTED_AT
      },
      importedAt: new Date().toISOString(),
      verificationPolicy: '外链状态沿用基线 TSV/HTML 自报值；本轮未联网重新探测，不将失败/待核实条目标记为可用。',
      counts
    },
    items
  };

  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`已生成 ${outFile}`);
  console.log(`条目 ${items.length}；级别 ${JSON.stringify(counts.byLevel)}；链接状态 ${JSON.stringify(counts.byLinkStatus)}`);
  if (unmatchedTsv.length || unmatchedHtml.length) process.exitCode = 1;
}

main();
