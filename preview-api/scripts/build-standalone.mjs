import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_DIR = path.join(ROOT, 'preview');
const VENDOR_DIR = path.join(ROOT, 'vendor');
const DIST_DIR = path.join(ROOT, 'dist');

if (!fs.existsSync(VENDOR_DIR)) {
    console.error('[build] 找不到 preview-api/vendor/，請先執行：npm run sync');
    process.exit(1);
}

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// 1. 複製最小 WMCX 渲染核心（Scripts / Skin / Sounds / LICENSE）
for (const entry of ['LICENSE', 'Scripts', 'Skin', 'Sounds']) {
    const src = path.join(VENDOR_DIR, entry);
    if (fs.existsSync(src)) {
        fs.cpSync(src, path.join(DIST_DIR, entry), { recursive: true });
    }
}

// 2. 複製與 WMCX PR 完全一致的 preview/ 目錄
fs.cpSync(PREVIEW_DIR, path.join(DIST_DIR, 'preview'), { recursive: true });

// 3. 根目錄補一個輕量導向頁，讓獨立託管時開根網址也能自動保留 Hash 進 /preview/
fs.writeFileSync(
    path.join(DIST_DIR, 'index.html'),
    `<!DOCTYPE html><meta charset="utf-8"><script>location.replace('./preview/' + location.search + location.hash);</script>\n`,
    'utf8'
);

console.log('[build] 輕量獨立站已打包完成 -> preview-api/dist/');
