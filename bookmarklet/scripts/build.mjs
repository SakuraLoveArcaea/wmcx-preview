import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_FILE = path.join(ROOT, 'src', 'bookmarklet.js');
const DIST_DIR = path.join(ROOT, 'dist');

const DEFAULT_PROD_URL = process.env.PREVIEW_URL || 'https://susuy0725.github.io/web-mai-chart-x/preview/';
const DEFAULT_LOCAL_URL = process.env.PREVIEW_LOCAL_URL || 'http://127.0.0.1:4173/preview/';

/**
 * 零依賴安全 JS 單行壓縮器（完整保留字串與 regex literal）
 * @param {string} code
 * @returns {string}
 */
function minifyJsSafe(code) {
    let out = '';
    let i = 0;
    const len = code.length;
    let lastTokenType = 'punct';

    const isIdent = (ch) => /[A-Za-z0-9_$]/.test(ch);
    const prevNonSpace = () => {
        for (let k = out.length - 1; k >= 0; k--) {
            if (!/\s/.test(out[k])) return out[k];
        }
        return '';
    };

    while (i < len) {
        const ch = code[i];

        if (/\s/.test(ch)) {
            while (i < len && /\s/.test(code[i])) i++;
            const next = code[i] || '';
            const prev = prevNonSpace();
            if (prev && next && isIdent(prev) && isIdent(next)) {
                out += ' ';
            }
            continue;
        }

        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            out += ch;
            i++;
            while (i < len) {
                const c = code[i];
                out += c;
                i++;
                if (c === '\\' && i < len) {
                    out += code[i];
                    i++;
                } else if (c === quote) {
                    break;
                }
            }
            lastTokenType = 'string';
            continue;
        }

        if (ch === '/' && lastTokenType !== 'id' && lastTokenType !== 'string' && prevNonSpace() !== ')') {
            out += ch;
            i++;
            let inClass = false;
            while (i < len) {
                const c = code[i];
                out += c;
                i++;
                if (c === '\\' && i < len) {
                    out += code[i];
                    i++;
                } else if (c === '[') {
                    inClass = true;
                } else if (c === ']') {
                    inClass = false;
                } else if (c === '/' && !inClass) {
                    while (i < len && /[a-z]/i.test(code[i])) {
                        out += code[i];
                        i++;
                    }
                    break;
                }
            }
            lastTokenType = 'regex';
            continue;
        }

        if (isIdent(ch)) {
            while (i < len && isIdent(code[i])) {
                out += code[i];
                i++;
            }
            lastTokenType = 'id';
            continue;
        }

        out += ch;
        i++;
        lastTokenType = 'punct';
    }

    return out;
}

/**
 * 編譯並驗證單行 javascript:... 書籤字串
 * @param {string} source
 * @param {string} targetUrl
 * @returns {string}
 */
export function buildBookmarklet(source, targetUrl) {
    const withTarget = source.replaceAll('__PREVIEW_TARGET_URL__', targetUrl);
    const withoutComments = withTarget
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
    const minified = minifyJsSafe(withoutComments);
    new vm.Script(minified);
    return `javascript:${minified}`;
}

function escapeHtml(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function buildInstallHtml(templateBookmarklet, prodUrl, localUrl) {
    const prodBm = templateBookmarklet.replaceAll('__PREVIEW_TARGET_URL__', prodUrl);
    const localBm = templateBookmarklet.replaceAll('__PREVIEW_TARGET_URL__', localUrl);
    return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mainote → WMCX Preview 純書籤安裝頁</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 32px auto; padding: 0 18px; background: #0f1116; color: #eef1f7; line-height: 1.6; }
    h1 { font-size: 1.45rem; margin-bottom: 6px; }
    .hint { color: #9aa3b2; font-size: 0.9rem; margin: 0 0 14px; }
    .card { background: #181c24; border: 1px solid #2c3344; border-radius: 12px; padding: 18px; margin: 16px 0; }
    .card h2 { font-size: 1rem; margin: 0 0 8px; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
    input[type="url"] { flex: 1; min-width: 220px; padding: 8px 10px; border-radius: 8px; border: 1px solid #2c3344; background: #0d1017; color: #eef1f7; font-size: 13px; }
    .btn-drag { display: inline-block; padding: 9px 16px; border-radius: 8px; background: #4499ee; color: #fff; font-weight: 700; text-decoration: none; cursor: grab; font-size: 13px; }
    .btn-drag.local { background: #4b5563; }
    textarea { width: 100%; min-height: 88px; margin-top: 8px; background: #0d1017; color: #9cdcfe; border: 1px solid #2c3344; border-radius: 8px; padding: 10px; font-family: ui-monospace, monospace; font-size: 11.5px; box-sizing: border-box; }
    button { padding: 8px 14px; border-radius: 7px; border: 1px solid #2c3344; background: #222836; color: #eef1f7; cursor: pointer; font-size: 12.5px; }
    button:hover { border-color: #4499ee; }
  </style>
</head>
<body>
  <h1>Mainote → WMCX Preview（1-Click 純書籤）</h1>
  <p class="hint">桌面瀏覽器可直接將藍色按鈕拖曳至書籤列；iOS / iPadOS Safari 請點「複製」後貼入書籤網址欄。在 <code>mai-notes.com</code> 譜面頁點一下即直達純看譜預覽頁。</p>

  <div class="card">
    <h2>自訂目標網址（推薦：填入你自己部署的輕量預覽站網址）</h2>
    <div class="row">
      <input id="customUrl" type="url" value="${escapeHtml(prodUrl)}" placeholder="https://your-site.pages.dev/preview/">
      <a id="customLink" class="btn-drag" href="${escapeHtml(prodBm)}">WMCX 看譜 (Mainote)</a>
    </div>
    <textarea id="customCode" readonly>${escapeHtml(prodBm)}</textarea>
    <button onclick="copyText('customCode', this)">複製書籤程式碼</button>
  </div>

  <div class="card">
    <h2>本機開發測試版</h2>
    <div class="row">
      <a class="btn-drag local" href="${escapeHtml(localBm)}">WMCX 看譜 (Local)</a>
      <span class="hint" style="margin:0;">目標：${escapeHtml(localUrl)}</span>
    </div>
    <textarea id="localCode" readonly>${escapeHtml(localBm)}</textarea>
    <button onclick="copyText('localCode', this)">複製本地測試版</button>
  </div>

  <script>
    const TEMPLATE = ${JSON.stringify(templateBookmarklet)};
    const customUrlInput = document.getElementById('customUrl');
    const customLink = document.getElementById('customLink');
    const customCode = document.getElementById('customCode');

    function updateCustom() {
      const url = (customUrlInput.value || '').trim();
      const bm = TEMPLATE.replaceAll('__PREVIEW_TARGET_URL__', url);
      customLink.href = bm;
      customCode.value = bm;
    }
    customUrlInput.addEventListener('input', updateCustom);

    async function copyText(id, btn) {
      const el = document.getElementById(id);
      el.select();
      await navigator.clipboard.writeText(el.value);
      const orig = btn.textContent;
      btn.textContent = '已複製！';
      setTimeout(() => (btn.textContent = orig), 1400);
    }
  </script>
</body>
</html>
`;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
    const source = fs.readFileSync(SRC_FILE, 'utf8');
    const templateBm = buildBookmarklet(source, '__PREVIEW_TARGET_URL__');
    const prod = buildBookmarklet(source, DEFAULT_PROD_URL);
    const local = buildBookmarklet(source, DEFAULT_LOCAL_URL);

    fs.mkdirSync(DIST_DIR, { recursive: true });
    fs.writeFileSync(path.join(DIST_DIR, 'bookmarklet.txt'), prod + '\n', 'utf8');
    fs.writeFileSync(path.join(DIST_DIR, 'bookmarklet-local.txt'), local + '\n', 'utf8');
    fs.writeFileSync(path.join(DIST_DIR, 'install.html'), buildInstallHtml(templateBm, DEFAULT_PROD_URL, DEFAULT_LOCAL_URL), 'utf8');

    console.log(`[build] dist/bookmarklet.txt       (${prod.length} chars) -> ${DEFAULT_PROD_URL}`);
    console.log(`[build] dist/bookmarklet-local.txt (${local.length} chars) -> ${DEFAULT_LOCAL_URL}`);
    console.log('[build] dist/install.html          generated');
}
