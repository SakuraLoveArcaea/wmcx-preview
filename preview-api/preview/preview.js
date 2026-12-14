// preview/preview.js
// 無狀態 Web mai Chart X 純看譜預覽頁（不讀寫 IndexedDB / localStorage / 帳號設定）

import { simaiDecode } from '../Scripts/decode.js';
import { SimaiLogicControler } from '../Scripts/core/simaiLogicControler.js';
import { buildPlayScoreRes } from '../Scripts/core/noteScore.js';
import { SimaiRenderer } from '../Scripts/render/simaiRenderer.js';
import { normalizeRenderSettings } from '../Scripts/render/defaultRenderSettings.js';
import { loadSkinImages, DEFAULT_SKIN_BASE_URL } from '../Scripts/render/skinLoader.js';
import { parsePreviewUrl, normalizePreviewChart } from './api.js';
import { MiniPreviewTrack } from './miniPreview.js';
import { CodeFollowPanel } from './codeFollow.js';

// =========================================================
// 輕量無狀態音效引擎（僅載入 Answer / 判定音效 + 選配暫時 BGM）
// =========================================================
class LiteSfxEngine {
    constructor() {
        this.ctx = null;
        this.buffers = new Map();
        this.enabled = true;
        this.bgmBuffer = null;
        this.bgmSource = null;
        this.loadingPromise = null;
    }

    ensureContext() {
        if (!this.ctx && typeof window !== 'undefined') {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (Ctor) this.ctx = new Ctor();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    }

    async loadSfx() {
        if (this.loadingPromise) return this.loadingPromise;
        this.loadingPromise = (async () => {
            const ctx = this.ensureContext();
            if (!ctx) return;
            const base = new URL('../Sounds/', import.meta.url).href;
            const keys = ['answer', 'judge', 'judge_break', 'judge_ex', 'slide', 'touch', 'hanabi'];
            await Promise.all(keys.map(async (key) => {
                try {
                    const res = await fetch(`${base}${key}.ogg`);
                    if (!res.ok) return;
                    const ab = await res.arrayBuffer();
                    const decoded = await ctx.decodeAudioData(ab);
                    this.buffers.set(key, decoded);
                } catch (_) {}
            }));
        })();
        return this.loadingPromise;
    }

    playBuffer(key, delaySec = 0) {
        if (!this.enabled || !this.ctx) return;
        const buf = this.buffers.get(key) || this.buffers.get('answer');
        if (!buf) return;
        try {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            src.connect(this.ctx.destination);
            const when = this.ctx.currentTime + Math.max(0, delaySec);
            src.start(when);
        } catch (_) {}
    }

    queueSound(note, targetOffsetSec = 0) {
        if (!this.enabled || !this.ctx || !note) return;
        if (targetOffsetSec < -0.08 || targetOffsetSec > 0.25) return;
        const delay = Math.max(0, targetOffsetSec);
        if (note.isBreak) {
            this.playBuffer('judge_break', delay);
        } else if (note.isEx) {
            this.playBuffer('judge_ex', delay);
        } else if (note.type === 'touch' || note.type === 'touchHold') {
            this.playBuffer(note.isHanabi ? 'hanabi' : 'touch', delay);
        } else if (note.type === 'slide') {
            this.playBuffer('slide', delay);
        } else {
            this.playBuffer('answer', delay);
        }
    }

    queueSoundSingle(key, targetOffsetSec = 0) {
        if (!this.enabled || !this.ctx) return;
        if (targetOffsetSec < -0.08 || targetOffsetSec > 0.25) return;
        this.playBuffer(key === 'clock' ? 'answer' : key, Math.max(0, targetOffsetSec));
    }

    startLongSound() {}
    stopLongSound() {}

    async loadTemporaryBgm(file) {
        const ctx = this.ensureContext();
        if (!ctx || !file) return;
        const ab = await file.arrayBuffer();
        this.bgmBuffer = await ctx.decodeAudioData(ab);
    }

    startBgm(offsetSec, rate = 1.0) {
        this.stopBgm();
        if (!this.ctx || !this.bgmBuffer) return;
        if (offsetSec >= this.bgmBuffer.duration) return;
        try {
            const src = this.ctx.createBufferSource();
            src.buffer = this.bgmBuffer;
            src.playbackRate.value = rate;
            src.connect(this.ctx.destination);
            src.start(0, Math.max(0, offsetSec));
            this.bgmSource = src;
        } catch (_) {}
    }

    stopBgm() {
        if (this.bgmSource) {
            try { this.bgmSource.stop(); } catch (_) {}
            this.bgmSource = null;
        }
    }
}

// =========================================================
// DOM 參考與狀態
// =========================================================
const canvas = document.getElementById('previewCanvas');
const miniPreviewCanvas = document.getElementById('miniPreviewCanvas');
const miniZoomInBtn = document.getElementById('miniZoomInBtn');
const miniZoomOutBtn = document.getElementById('miniZoomOutBtn');
const diffBadge = document.getElementById('diffBadge');
const songTitleEl = document.getElementById('songTitle');
const songMetaEl = document.getElementById('songMeta');
const sourceLinkEl = document.getElementById('sourceLink');
const statusOverlay = document.getElementById('statusOverlay');
const timelineSlider = document.getElementById('timelineSlider');
const timeDisplay = document.getElementById('timeDisplay');
const noteStats = document.getElementById('noteStats');
const playPauseBtn = document.getElementById('playPauseBtn');
const restartBtn = document.getElementById('restartBtn');
const backBtn = document.getElementById('backBtn');
const forwardBtn = document.getElementById('forwardBtn');
const rateSelect = document.getElementById('rateSelect');
const hsRange = document.getElementById('hsRange');
const hsValue = document.getElementById('hsValue');
const sfxToggleBtn = document.getElementById('sfxToggleBtn');
const sensorToggleBtn = document.getElementById('sensorToggleBtn');
const bgmInput = document.getElementById('bgmInput');
const bgmLabel = document.getElementById('bgmLabel');
const pastePanel = document.getElementById('pastePanel');
const pasteTextarea = document.getElementById('pasteTextarea');
const toggleInputBtn = document.getElementById('toggleInputBtn');
const closePasteBtn = document.getElementById('closePasteBtn');
const loadPasteBtn = document.getElementById('loadPasteBtn');
const codeToggleBtn = document.getElementById('codeToggleBtn');
const codePanel = document.getElementById('codePanel');
const codeScroll = document.getElementById('codeScroll');
const codeBody = document.getElementById('codeBody');
const resumeFollowBtn = document.getElementById('resumeFollowBtn');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const closeCodeBtn = document.getElementById('closeCodeBtn');
const codePlayPauseBtn = document.getElementById('codePlayPauseBtn');

const sfx = new LiteSfxEngine();
const settings = normalizeRenderSettings({
    speed: 6.5,
    touchSpeed: 7,
    showUI: true,
    showUIPosition: 'top-left',
    showOutline: true,
    playbackSpeed: 1.0,
});

const renderer = new SimaiRenderer(canvas, settings);
const logicController = new SimaiLogicControler();
const playedClock = [false, false, false, false];

let decoded = {
    notes: [],
    endTime: 0,
    tags: [],
    bpm: 120,
    notesCounts: { tap: 0, hold: 0, slide: 0, touch: 0, break: 0 },
};
let playScoreRes = buildPlayScoreRes(decoded.notesCounts);
let currentTime = 0;
let playing = false;
let isSliding = false;
let wasPlayingBeforeDrag = false;
let rafId = null;
let lastTickMs = null;

let currentSimaiText = '';

const codeFollow = new CodeFollowPanel({
    scrollContainer: codeScroll,
    codeBody,
    resumeFollowBtn,
    onSeek: (targetSec) => seekTo(targetSec),
});

function setCodePanelVisible(visible) {
    const next = Boolean(visible);
    codePanel.hidden = !next;
    codeToggleBtn.classList.toggle('active', next);
    if (next) {
        codeFollow.setAutoFollow(true);
    }
    requestAnimationFrame(() => {
        if (syncCanvasSize()) {
            renderFrame(0, { skipAudioQueue: true });
        }
        miniPreview.resize();
        if (next) {
            codeFollow.scrollToActive(true);
        }
    });
}

const miniPreview = new MiniPreviewTrack(miniPreviewCanvas, {
    onDragStateChange: (dragging) => {
        isSliding = dragging;
        if (dragging) {
            wasPlayingBeforeDrag = playing;
            if (playing) stopPlayback();
        } else if (wasPlayingBeforeDrag) {
            wasPlayingBeforeDrag = false;
            startPlayback();
        }
    },
    onSeek: (nextTime) => {
        currentTime = Math.min(getDuration(), Math.max(0, nextTime));
        renderFrame(0, { skipAudioQueue: true, skipMiniSync: true });
    },
});

function formatTime(sec) {
    const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

function getDuration() {
    const chartEnd = Number.isFinite(decoded?.endTime) ? decoded.endTime : 0;
    const bgmEnd = sfx.bgmBuffer ? sfx.bgmBuffer.duration : 0;
    return Math.max(1, chartEnd + 1.5, bgmEnd);
}

function syncCanvasSize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    // 僅在足夠寬的 16:9 左右寬屏才顯示兩側環繞統計 HUD，避免窄橫屏左右文字被裁切
    const shouldShowSideUI = rect.width >= rect.height * 1.65 && rect.width >= 640;
    if (settings.renderSurroundingAuxiliaryText !== shouldShowSideUI) {
        settings.renderSurroundingAuxiliaryText = shouldShowSideUI;
        settings.showUI = shouldShowSideUI;
        renderer.invalidateCaches();
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return renderer.resize(rect.width, rect.height, dpr, false);
}

function updateTimelineUI({ skipMiniSync = false } = {}) {
    const dur = getDuration();
    timelineSlider.max = String(dur);
    if (!isSliding) {
        timelineSlider.value = String(Math.min(dur, Math.max(0, currentTime)));
    }
    timeDisplay.textContent = `${formatTime(currentTime)} / ${formatTime(dur)}`;
    if (!skipMiniSync) {
        miniPreview.setTime(currentTime);
    }
}

function renderFrame(dt = 0, { skipAudioQueue = false, skipMiniSync = false } = {}) {
    const notes = decoded?.notes || [];
    const clockBpm = decoded?.bpm || 120;

    const logicResult = logicController.get({
        renderer,
        globalTime: currentTime,
        realTime: currentTime,
        musicDelay: 0,
        playing,
        timeControlSliding: isSliding,
        readyBeat: false,
        clockBpm,
        playedClock,
        settings,
        visualHeight: 0,
        notes,
        decodedTags: decoded?.tags || [],
        nowIndex: 0,
        skipAudioQueue: skipAudioQueue || !playing || !sfx.enabled,
        audioManager: sfx,
    });

    renderer.drawFrame({
        globalTime: currentTime,
        buckets: logicResult.buckets,
        dt,
        showSensor: Boolean(settings.showSensor),
        showSensorText: Boolean(settings.showSensor && !playing),
        playCombo: logicResult.playCombo,
        playScore: logicResult.playScore,
        noteQuantity: logicResult.noteQuantity,
        playScoreRes,
        nowIndex: logicResult.nowIndex,
        isPlaying: playing,
    });

    codeFollow.setActiveIndex(logicResult.nowIndex, !codePanel.hidden);
    updateTimelineUI({ skipMiniSync });
}

function stopPlayback() {
    playing = false;
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    lastTickMs = null;
    sfx.stopBgm();
    playPauseBtn.textContent = '▶ 播放';
    if (codePlayPauseBtn) codePlayPauseBtn.textContent = '▶';
    renderFrame(0, { skipAudioQueue: true });
}

function tick() {
    if (!playing) return;
    const now = performance.now();
    const dt = lastTickMs === null ? 0 : Math.min(0.1, Math.max(0, (now - lastTickMs) / 1000));
    lastTickMs = now;
    currentTime += dt * settings.playbackSpeed;

    const dur = getDuration();
    if (currentTime >= dur) {
        currentTime = dur;
        stopPlayback();
        return;
    }

    renderFrame(dt);
    rafId = requestAnimationFrame(tick);
}

async function startPlayback() {
    if (!decoded?.notes?.length) return;
    sfx.ensureContext();
    sfx.loadSfx();

    const dur = getDuration();
    if (currentTime >= dur - 0.05) {
        currentTime = 0;
    }

    playing = true;
    lastTickMs = performance.now();
    playPauseBtn.textContent = '⏸ 暫停';
    if (codePlayPauseBtn) codePlayPauseBtn.textContent = '⏸';
    sfx.startBgm(currentTime, settings.playbackSpeed);
    renderFrame(0, { skipAudioQueue: true });
    rafId = requestAnimationFrame(tick);
}

function seekTo(nextSec) {
    const dur = getDuration();
    currentTime = Math.min(dur, Math.max(0, nextSec));
    if (playing) {
        sfx.startBgm(currentTime, settings.playbackSpeed);
    }
    renderFrame(0, { skipAudioQueue: true });
}

function applyChart(chart, options = {}) {
    stopPlayback();

    decoded = simaiDecode(chart.simai, 0);
    playScoreRes = buildPlayScoreRes(decoded?.notesCounts);
    logicController.prepare(decoded?.notes || [], playScoreRes);

    // 曲目資訊 UI
    songTitleEl.textContent = chart.title || 'Untitled Chart';
    document.title = `${chart.title || 'Preview'} — Web mai Chart X Preview`;

    const badgeDiff = String(chart.diff || 'MASTER').toUpperCase();
    diffBadge.textContent = chart.lv ? `${chart.diff} ${chart.lv}` : chart.diff;
    diffBadge.dataset.diff = badgeDiff;
    diffBadge.hidden = false;

    const metaParts = [];
    if (chart.artist) metaParts.push(chart.artist);
    if (chart.bpm) metaParts.push(`BPM ${chart.bpm}`);
    if (chart.des) metaParts.push(`Notes: ${chart.des}`);
    songMetaEl.textContent = metaParts.join(' · ') || 'Stateless Chart Preview';

    if (chart.url && /^https?:\/\//i.test(chart.url)) {
        sourceLinkEl.href = chart.url;
        sourceLinkEl.hidden = false;
    } else {
        sourceLinkEl.hidden = true;
    }

    const totalNotes = playScoreRes?.totalNotes || decoded?.notes?.length || 0;
    noteStats.textContent = `${totalNotes} notes`;

    // 套用 URL 選配控制參數
    if (Number.isFinite(options.playbackSpeed)) {
        settings.playbackSpeed = options.playbackSpeed;
        rateSelect.value = String(options.playbackSpeed);
    }
    if (Number.isFinite(options.hiSpeed)) {
        settings.speed = options.hiSpeed;
        hsRange.value = String(options.hiSpeed);
        hsValue.textContent = String(options.hiSpeed);
    }
    if (typeof options.sfx === 'boolean') {
        sfx.enabled = options.sfx;
        sfxToggleBtn.classList.toggle('active', sfx.enabled);
        sfxToggleBtn.textContent = sfx.enabled ? '音效 ON' : '音效 OFF';
    }
    if (typeof options.showSensor === 'boolean') {
        settings.showSensor = options.showSensor;
        sensorToggleBtn.classList.toggle('active', settings.showSensor);
    }

    currentTime = Number.isFinite(options.startTime) ? options.startTime : 0;
    currentSimaiText = chart.simai;
    pasteTextarea.value = chart.simai;
    pastePanel.hidden = true;
    statusOverlay.hidden = true;

    codeFollow.setChart(chart.simai, decoded?.indexToTime || []);
    if (typeof options.showCode === 'boolean') {
        setCodePanelVisible(options.showCode);
    }

    miniPreview.setChart(decoded?.notes || [], decoded?.tags || [], getDuration(), decoded?.bpm || 120);
    miniPreview.setTime(currentTime);

    syncCanvasSize();
    renderFrame(0, { skipAudioQueue: true });
}

async function loadFromCurrentUrl() {
    try {
        const { chart, options } = await parsePreviewUrl(window.location.hash, window.location.search);
        if (chart) {
            applyChart(chart, options);
        } else {
            pastePanel.hidden = false;
        }
    } catch (err) {
        console.error('[Preview] URL API 解析失敗:', err);
        statusOverlay.textContent = `載入譜面失敗：${err?.message || err}`;
        statusOverlay.hidden = false;
    }
}

// =========================================================
// UI 事件綁定
// =========================================================
playPauseBtn.addEventListener('click', () => {
    if (playing) stopPlayback();
    else startPlayback();
});
if (codePlayPauseBtn) {
    codePlayPauseBtn.addEventListener('click', () => {
        if (playing) stopPlayback();
        else startPlayback();
    });
}

restartBtn.addEventListener('click', () => seekTo(0));
backBtn.addEventListener('click', () => seekTo(currentTime - 2));
forwardBtn.addEventListener('click', () => seekTo(currentTime + 2));

miniZoomInBtn.addEventListener('click', () => miniPreview.zoomBy(1.25));
miniZoomOutBtn.addEventListener('click', () => miniPreview.zoomBy(1 / 1.25));

timelineSlider.addEventListener('pointerdown', () => { isSliding = true; });
timelineSlider.addEventListener('input', () => {
    seekTo(Number(timelineSlider.value));
});
const endSlide = () => { isSliding = false; };
timelineSlider.addEventListener('pointerup', endSlide);
timelineSlider.addEventListener('change', endSlide);

rateSelect.addEventListener('change', () => {
    settings.playbackSpeed = Number(rateSelect.value) || 1;
    if (playing) sfx.startBgm(currentTime, settings.playbackSpeed);
});

hsRange.addEventListener('input', () => {
    const val = Number(hsRange.value) || 6.5;
    settings.speed = val;
    hsValue.textContent = String(val);
    renderer.invalidateCaches();
    renderFrame(0, { skipAudioQueue: true });
});

sfxToggleBtn.addEventListener('click', () => {
    sfx.enabled = !sfx.enabled;
    sfxToggleBtn.classList.toggle('active', sfx.enabled);
    sfxToggleBtn.textContent = sfx.enabled ? '音效 ON' : '音效 OFF';
    if (sfx.enabled) {
        sfx.ensureContext();
        sfx.loadSfx();
    }
});

sensorToggleBtn.addEventListener('click', () => {
    settings.showSensor = !settings.showSensor;
    sensorToggleBtn.classList.toggle('active', settings.showSensor);
    renderFrame(0, { skipAudioQueue: true });
});

bgmInput.addEventListener('change', async () => {
    const file = bgmInput.files?.[0];
    if (!file) return;
    try {
        bgmLabel.textContent = '♪ 載入中...';
        await sfx.loadTemporaryBgm(file);
        bgmLabel.textContent = `♪ ${file.name.slice(0, 14)}`;
        miniPreview.setChart(decoded?.notes || [], decoded?.tags || [], getDuration(), decoded?.bpm || 120);
        if (playing) sfx.startBgm(currentTime, settings.playbackSpeed);
        updateTimelineUI();
    } catch (err) {
        bgmLabel.textContent = '♪ 音檔失敗';
        console.warn('[Preview] 暫時音檔解碼失敗:', err);
    }
});

toggleInputBtn.addEventListener('click', () => {
    pastePanel.hidden = !pastePanel.hidden;
});
codeToggleBtn.addEventListener('click', () => {
    setCodePanelVisible(codePanel.hidden);
});
closeCodeBtn.addEventListener('click', () => {
    setCodePanelVisible(false);
});
copyCodeBtn.addEventListener('click', async () => {
    if (!currentSimaiText) return;
    try {
        await navigator.clipboard.writeText(currentSimaiText);
        const orig = copyCodeBtn.textContent;
        copyCodeBtn.textContent = '已複製';
        setTimeout(() => { copyCodeBtn.textContent = orig; }, 1200);
    } catch (_) {}
});
closePasteBtn.addEventListener('click', () => {
    pastePanel.hidden = true;
});
loadPasteBtn.addEventListener('click', () => {
    const text = pasteTextarea.value.trim();
    if (!text) return;
    applyChart(normalizePreviewChart({ title: 'Pasted Chart', diff: 'MASTER', simai: text }));
});

window.addEventListener('keydown', (e) => {
    if (e.target && ['TEXTAREA', 'INPUT', 'SELECT'].includes(e.target.tagName)) return;
    if (e.code === 'Space') {
        e.preventDefault();
        if (playing) stopPlayback();
        else startPlayback();
    } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - 2);
    } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + 2);
    } else if (e.key === 'r' || e.key === 'R') {
        seekTo(0);
    }
});

window.addEventListener('hashchange', loadFromCurrentUrl);

const resizeObserver = new ResizeObserver(() => {
    if (syncCanvasSize()) {
        renderFrame(0, { skipAudioQueue: true });
    }
    miniPreview.resize();
});
resizeObserver.observe(canvas);
resizeObserver.observe(miniPreviewCanvas);

// =========================================================
// 啟動流程：載入預設 Skin 並解析 URL API
// =========================================================
(async function boot() {
    statusOverlay.textContent = '載入渲染素材中...';
    statusOverlay.hidden = false;
    syncCanvasSize();
    miniPreview.resize();

    try {
        const images = await loadSkinImages({
            baseUrl: DEFAULT_SKIN_BASE_URL,
            skinName: 'Default',
            loadSecondary: 'background',
        });
        renderer.setImages(images);
    } catch (err) {
        console.warn('[Preview] Skin 載入警告:', err);
    }

    statusOverlay.hidden = true;
    await loadFromCurrentUrl();
})();
