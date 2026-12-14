import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_DIR = path.join(ROOT, 'preview');
const VENDOR_DIR = path.join(ROOT, 'vendor');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

function getLanIPs() {
    const ips = [];
    const nets = os.networkInterfaces();
    for (const addrs of Object.values(nets)) {
        for (const addr of addrs || []) {
            if (addr.family === 'IPv4' && !addr.internal) {
                ips.push(addr.address);
            }
        }
    }
    return ips;
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.ttf': 'font/ttf',
    '.woff2': 'font/woff2',
};

if (!fs.existsSync(VENDOR_DIR)) {
    console.error('[dev] 找不到 preview-api/vendor/，請先執行：npm run sync');
    process.exit(1);
}

const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    let pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/') {
        res.writeHead(302, { Location: '/preview/' });
        res.end();
        return;
    }

    let baseDir;
    let relPath;
    if (pathname === '/preview' || pathname.startsWith('/preview/')) {
        baseDir = PREVIEW_DIR;
        relPath = pathname === '/preview' || pathname === '/preview/'
            ? 'index.html'
            : pathname.slice('/preview/'.length);
    } else {
        baseDir = VENDOR_DIR;
        relPath = pathname.replace(/^\/+/, '');
    }

    const absPath = path.resolve(baseDir, relPath);
    if (!absPath.startsWith(baseDir) || !fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found: ' + pathname);
        return;
    }

    const ext = path.extname(absPath).toLowerCase();
    res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
    });
    fs.createReadStream(absPath).pipe(res);
});

server.listen(PORT, HOST, () => {
    console.log(`[dev] Local: http://127.0.0.1:${PORT}/preview/`);
    for (const ip of getLanIPs()) {
        console.log(`[dev] LAN:   http://${ip}:${PORT}/preview/`);
    }
});
