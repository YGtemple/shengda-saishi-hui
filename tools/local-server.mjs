// 零依赖本地静态服务：供 E2E / 性能脚本驱动无头 Chromium 访问 www/ 产物。
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

export function startStaticServer(rootDir, port = 8773, host = '127.0.0.1') {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
    let rel = urlPath === '/' ? '/index.html' : urlPath;
    let file = path.join(rootDir, rel);
    if (!existsSync(file) || !statSync(file).isFile()) {
      // 静态壳回退：hash 路由外的未知路径仍返回 index.html
      file = path.join(rootDir, 'index.html');
    }
    try {
      const body = readFileSync(file);
      const type = MIME[path.extname(file)] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve({ server, url: `http://${host}:${port}/` }));
  });
}
