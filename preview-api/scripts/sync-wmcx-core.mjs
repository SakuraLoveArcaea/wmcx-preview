import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_DIR = path.join(ROOT, 'vendor');
const REPO_URL = process.env.WMCX_REPO_URL || 'https://github.com/susuy0725/web-mai-chart-x.git';

// 僅稀疏檢出純看譜渲染所需的最小核心（不含編輯器、Drive、錄影、Deluxe Skin、wav 等）
const SPARSE_PATHS = [
    'LICENSE',
    'Scripts/decode.js',
    'Scripts/render',
    'Scripts/core/chartGeometry.js',
    'Scripts/core/skinConfig.js',
    'Scripts/core/noteScore.js',
    'Scripts/core/panelLayout.js',
    'Scripts/core/simaiLogicControler.js',
    'Skin/Default',
    'Skin/Shared',
    'Sounds/answer.ogg',
    'Sounds/answer.wav',
    'Sounds/judge.ogg',
    'Sounds/judge.wav',
    'Sounds/judge_break.ogg',
    'Sounds/judge_break.wav',
    'Sounds/judge_ex.ogg',
    'Sounds/judge_ex.wav',
    'Sounds/break.ogg',
    'Sounds/break.wav',
    'Sounds/break_slide.ogg',
    'Sounds/break_slide.wav',
    'Sounds/break_slide_start.ogg',
    'Sounds/break_slide_start.wav',
    'Sounds/slide.ogg',
    'Sounds/slide.wav',
    'Sounds/touch.ogg',
    'Sounds/touch.wav',
    'Sounds/hanabi.ogg',
    'Sounds/hanabi.wav',
    'Sounds/touchHold_riser.ogg',
    'Sounds/touchHold_riser.wav',
    'Sounds/clock.ogg',
    'Sounds/clock.wav',
];

function runGit(args, cwd) {
    execFileSync('git', args, { cwd, stdio: 'inherit' });
}

if (fs.existsSync(VENDOR_DIR)) {
    fs.rmSync(VENDOR_DIR, { recursive: true, force: true });
}
fs.mkdirSync(VENDOR_DIR, { recursive: true });

console.log(`[sync] 正在稀疏檢出 WMCX 最小渲染核心 (${REPO_URL})...`);
runGit(['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', REPO_URL, VENDOR_DIR], ROOT);
runGit(['sparse-checkout', 'init', '--no-cone'], VENDOR_DIR);
runGit(['sparse-checkout', 'set', ...SPARSE_PATHS], VENDOR_DIR);
runGit(['checkout'], VENDOR_DIR);

// 移除 .git 以節省空間，只保留純靜態核心檔
fs.rmSync(path.join(VENDOR_DIR, '.git'), { recursive: true, force: true });

console.log('[sync] 完成！已檢出最小渲染核心至 preview-api/vendor/');
