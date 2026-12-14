// preview/api.js
// 無狀態 URL Hash / Query 預覽 API 解析與編碼工具（零 DOM / Storage 依賴）

const DIFF_LABELS = {
    '1': 'EASY',
    '2': 'BASIC',
    '3': 'ADVANCED',
    '4': 'EXPERT',
    '5': 'MASTER',
    '6': 'Re:MASTER',
    '7': 'UTAGE',
};

function clampNum(val, min, max, fallback) {
    if (val === null || val === undefined || String(val).trim() === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

export function bytesToBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(b64url) {
    const norm = String(b64url).replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const bin = atob(pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

/**
 * 將預覽資料壓縮為 URL Hash payload（供測試與外部呼叫端使用）
 * @param {Object} payload
 * @returns {Promise<string>}
 */
export async function encodePreviewPayload(payload) {
    const json = JSON.stringify(payload);
    let bytes;
    if (typeof CompressionStream === 'function') {
        const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
        bytes = new TextEncoder().encode(json);
    }
    return bytesToBase64Url(bytes);
}

/**
 * 解碼並解壓 #import=... payload（支援 deflate-raw / gzip / 未壓縮 UTF-8 JSON）
 * @param {string} encoded
 * @returns {Promise<Object>}
 */
export async function decodePreviewPayload(encoded) {
    const bytes = base64UrlToBytes(encoded);
    let text = null;

    if (typeof DecompressionStream === 'function') {
        const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
        const primary = isGzip ? 'gzip' : 'deflate-raw';
        const secondary = isGzip ? 'deflate-raw' : 'gzip';
        try {
            text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(primary))).text();
        } catch (err) {
            try {
                text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(secondary))).text();
            } catch (_) {
                const plain = new TextDecoder().decode(bytes);
                JSON.parse(plain);
                text = plain;
            }
        }
    } else {
        text = new TextDecoder().decode(bytes);
    }

    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid preview payload');
    }
    return parsed;
}

/**
 * 正規化預覽資料物件
 * @param {Object} raw
 * @returns {{ title: string, artist: string, diff: string, lv: string, bpm: string, des: string, url: string, src: string, simai: string }}
 */
export function normalizePreviewChart(raw = {}) {
    const rawDiff = String(raw.diff || raw.difficulty || 'MASTER').trim();
    const diff = DIFF_LABELS[rawDiff] || rawDiff || 'MASTER';
    const simai = typeof raw.simai === 'string'
        ? raw.simai.trim()
        : (typeof raw.chart === 'string' ? raw.chart.trim() : '');

    return {
        v: Number(raw.v) || 1,
        src: String(raw.src || raw.source || '').trim(),
        url: String(raw.url || '').trim(),
        id: String(raw.id || '').trim(),
        title: String(raw.title || '').trim() || 'Untitled Chart',
        artist: String(raw.artist || '').trim(),
        diff,
        lv: String(raw.lv || raw.level || '').trim(),
        bpm: String(raw.bpm || '').trim(),
        des: String(raw.des || raw.designer || '').trim(),
        simai,
    };
}

/**
 * 解析 URL Hash 與 Query 中的預覽 API 參數
 * 支援：
 *   - #import=<base64url(deflate-raw(JSON))>
 *   - #simai=<urlencoded>&title=...&diff=...&lv=...
 * 可選控制參數（Hash 或 Query 皆可）：
 *   - speed: 播放倍率 (0.25 ~ 2.0)
 *   - hs: 音符流速 (1.0 ~ 12.0)
 *   - t: 起始時間（秒）
 *   - sfx: 0 / false 關閉音效
 *   - sensor: 1 / true 顯示感應區
 *
 * @param {string} [rawHash='']
 * @param {string} [rawSearch='']
 * @returns {Promise<{ chart: Object|null, options: { playbackSpeed: number, hiSpeed: number, startTime: number, sfx: boolean, showSensor: boolean } }>}
 */
export async function parsePreviewUrl(rawHash = '', rawSearch = '') {
    const hashStr = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
    const searchStr = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
    const hashParams = new URLSearchParams(hashStr);
    const searchParams = new URLSearchParams(searchStr);

    const getParam = (key) => hashParams.get(key) ?? searchParams.get(key);

    const rawSfx = String(getParam('sfx') || '').trim().toLowerCase();
    let sfxMode = 'answer';
    if (['0', 'false', 'off', 'mute'].includes(rawSfx)) sfxMode = 'off';
    else if (['all', 'full', '1', 'true', 'on'].includes(rawSfx)) sfxMode = 'all';
    else if (['answer', 'guide'].includes(rawSfx)) sfxMode = 'answer';

    const options = {
        playbackSpeed: clampNum(getParam('speed'), 0.25, 2.0, 1.0),
        hiSpeed: clampNum(getParam('hs'), 1.0, 12.0, 6.5),
        startTime: clampNum(getParam('t'), 0, 36000, 0),
        sfx: sfxMode !== 'off',
        sfxMode,
        showSensor: ['1', 'true', 'on'].includes(String(getParam('sensor') || '').toLowerCase()),
        showCode: ['1', 'true', 'on'].includes(String(getParam('code') || '').toLowerCase()),
    };

    const encodedImport = hashParams.get('import') ?? searchParams.get('import');
    if (encodedImport) {
        const decoded = await decodePreviewPayload(encodedImport);
        const chart = normalizePreviewChart(decoded);
        if (!chart.simai) {
            throw new Error('Empty simai chart in import payload');
        }
        return { chart, options };
    }

    const rawSimai = getParam('simai');
    if (rawSimai && rawSimai.trim()) {
        const chart = normalizePreviewChart({
            title: getParam('title'),
            artist: getParam('artist'),
            diff: getParam('diff'),
            lv: getParam('lv'),
            bpm: getParam('bpm'),
            des: getParam('des'),
            url: getParam('url'),
            src: getParam('src'),
            simai: rawSimai,
        });
        return { chart, options };
    }

    return { chart: null, options };
}
