#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const args = process.argv.slice(2);
let host = '127.0.0.1';
let preferredPort = 8842;
let strictPort = false;
let noOpen = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--host' && args[i + 1]) host = args[++i];
  else if (args[i] === '--port' && args[i + 1]) preferredPort = Number(args[++i]) || 8842;
  else if (args[i] === '--strict-port') strictPort = true;
  else if (args[i] === '--no-open') noOpen = true;
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');

function createServer() {
  return http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    let rel = decodeURIComponent(reqPath === '/' ? '/index.html' : reqPath);
    if (rel.endsWith('/')) rel += 'index.html';
    const fullPath = path.resolve(rootDir, '.' + rel);
    if (!fullPath.startsWith(rootDir + path.sep) && fullPath !== rootDir) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    fs.stat(fullPath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
  });
}

// source: classroom portable launcher probes up to 20 sequential ports if default port is busy
const maxAttempts = strictPort ? 1 : 20;

async function start() {
  for (let offset = 0; offset < maxAttempts; offset++) {
    const port = preferredPort + offset;
    const server = createServer();
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
      const url = `http://${host}:${port}/`;
      console.log(`Study Companion Web serving ${rootDir} at ${url}`);
      if (!noOpen) {
        const cmd = process.platform === 'darwin'
          ? `open "${url}"`
          : process.platform === 'win32'
            ? `start "" "${url}"`
            : `xdg-open "${url}"`;
        exec(cmd);
      }
      const shutdown = () => {
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      return;
    } catch {
      server.close();
    }
  }
  console.error(`Failed to bind any port starting at ${preferredPort}`);
  process.exit(1);
}

start();
