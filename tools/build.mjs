// 零依赖构建：把 data/competitions.json 内联为 js/dataset.js，拷贝 src/ 到 www/。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const www = path.join(root, 'www');

const payload = JSON.parse(readFileSync(path.join(root, 'data', 'competitions.json'), 'utf8'));

function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const a = path.join(from, entry);
    const b = path.join(to, entry);
    if (statSync(a).isDirectory()) copyDir(a, b);
    else copyFileSync(a, b);
  }
}

mkdirSync(www, { recursive: true });
copyDir(src, www);

// 内联数据集（离线可用，不依赖运行时 fetch JSON）
const datasetJs = `// 由 tools/build.mjs 从 data/competitions.json 生成，请勿手改。
export default ${JSON.stringify(payload, null, 2)};
`;
writeFileSync(path.join(www, 'js', 'dataset.js'), datasetJs, 'utf8');

// 同步一份原始 JSON 供排查与未来导出
mkdirSync(path.join(www, 'data'), { recursive: true });
copyFileSync(path.join(root, 'data', 'competitions.json'), path.join(www, 'data', 'competitions.json'));

console.log('构建完成 → www/');
console.log('条目数:', payload.items.length);
