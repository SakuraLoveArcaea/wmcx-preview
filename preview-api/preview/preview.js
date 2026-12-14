// preview/preview.js
// 無狀態 Web mai Chart X 純看譜預覽頁（不讀寫 IndexedDB / localStorage / 帳號設定）

import { simaiDecode } from '../Scripts/decode.js';
import { SimaiLogicControler } from '../Scripts/core/simaiLogicControler.js';
import { buildPlayScoreRes } from '../Scripts/core/noteScore.js';
import { SimaiRenderer } from '../Scripts/render/simaiRenderer.js';
import { normalizeRenderSettings } from '../Scripts/render/defaultRenderSettings.js';
import { loadSkinImages, DEFAULT_SKIN_BASE_URL } from '../Scripts/render/skinLoader.js';
import { parsePreviewUrl } from './api.js';
import { MiniPreviewTrack } from './miniPreview.js';
import { CodeFollowPanel } from './codeFollow.js';

// =========================================================
// 無狀態 WMCX 完整音效引擎（自動偵測 OGG / WAV，支援 iOS Safari）
// =========================================================
class LiteSfxEngine {
    constructor() {
        this.ctx = null;
        this.masterGain = null;
        this.buffers = new Map();
        this.longSources = new Map();
        this._recentPlayed = new Map();
        this.mode = 'answer'; // 'answer' | 'all' | 'off'
        this.volume = 0.42;
        this.loadingPromise = null;
        this.currentChartTime = 0;
        this.playbackRate = 1.0;
        this._preferredExts = this._detectPreferredExts();
        this._setupUnlockHooks();
    }

    get enabled() {
        return this.mode !== 'off';
    }

    setMode(nextMode) {
        if (nextMode === 'answer' || nextMode === 'all' || nextMode === 'off') {
            this.mode = nextMode;
        }
        if (this.mode !== 'all') {
            this.stopAllLongSounds();
        }
    }

    syncClock(chartTimeSec, playbackRate = 1.0) {
        this.currentChartTime = Number.isFinite(chartTimeSec) ? chartTimeSec : 0;
        this.playbackRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1.0;
    }

    _detectPreferredExts() {
        try {
            const a = document.createElement('audio');
            if (a && typeof a.canPlayType === 'function' && a.canPlayType('audio/ogg; codecs="vorbis"')) {
                return ['ogg', 'wav'];
            }
        } catch (_) {}
        // iOS / iPadOS / macOS Safari 優先載入 wav
        return ['wav', 'ogg'];
    }

    _setupUnlockHooks() {
        const unlock = () => {
            this.ensureContext();
            this.loadSfx();
        };
        for (const ev of ['pointerdown', 'touchstart', 'keydown']) {
            window.addEventListener(ev, unlock, { once: true, capture: true, passive: true });
        }
    }

    ensureContext() {
        if (!this.ctx && typeof window !== 'undefined') {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (Ctor) {
                this.ctx = new Ctor();
                const comp = this.ctx.createDynamicsCompressor();
                comp.threshold.value = -14;
                comp.knee.value = 18;
                comp.ratio.value = 6;
                comp.attack.value = 0.002;
                comp.release.value = 0.08;

                this.masterGain = this.ctx.createGain();
                this.masterGain.gain.value = this.volume;
                this.masterGain.connect(comp);
                comp.connect(this.ctx.destination);
            }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    }

    async _decodeBuffer(ctx, ab) {
        return await new Promise((resolve, reject) => {
            const ret = ctx.decodeAudioData(ab.slice(0), resolve, reject);
            if (ret && typeof ret.then === 'function') {
                ret.then(resolve, reject);
            }
        });
    }

    async loadSfx() {
        if (this.loadingPromise) return this.loadingPromise;
        this.loadingPromise = (async () => {
            const ctx = this.ensureContext();
            if (!ctx) return;
            const base = new URL('../Sounds/', import.meta.url).href;
            const keys = [
                'answer',
                'judge',
                'judge_break',
                'judge_ex',
                'break',
                'break_slide',
                'break_slide_start',
                'slide',
                'touch',
                'hanabi',
                'touchHold_riser',
                'clock',
            ];
            await Promise.all(keys.map(async (key) => {
                for (const ext of this._preferredExts) {
                    try {
                        const res = await fetch(`${base}${key}.${ext}`);
                        if (!res.ok) continue;
                        const ab = await res.arrayBuffer();
                        const decoded = await this._decodeBuffer(ctx, ab);
                        if (decoded) {
                            this.buffers.set(key, decoded);
                            return;
                        }
                    } catch (_) {}
                }
            }));
        })();
        return this.loadingPromise;
    }

    playBuffer(key, delaySec = 0, gainVal = 0.5) {
        if (!this.enabled || !this.ctx || !this.masterGain) return;
        const buf = this.buffers.get(key) || (key !== 'answer' ? this.buffers.get('answer') : null);
        if (!buf) return;
        const when = this.ctx.currentTime + Math.max(0, delaySec);
        // 同一時間點（12ms 內）同種音效去重，避免 Each 同時押音量翻倍爆音
        const prevWhen = this._recentPlayed.get(key);
        if (prevWhen !== undefined && Math.abs(when - prevWhen) < 0.012) return;
        this._recentPlayed.set(key, when);
        try {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            const gain = this.ctx.createGain();
            gain.gain.value = gainVal;
            src.connect(gain);
            gain.connect(this.masterGain);
            src.start(when);
        } catch (_) {}
    }

    queueSound(note, targetTimeSec = 0) {
        if (this.mode === 'off' || !this.ctx || !note) return;
        const deltaChart = targetTimeSec - this.currentChartTime;
        if (deltaChart < -0.08 || deltaChart > 0.25) return;
        const delay = Math.max(0, deltaChart / this.playbackRate);

        // 僅答音模式：只播純粹的 Answer 塔塔聲（Slide 尾段不額外疊加滑條音）
        if (this.mode === 'answer') {
            if (note.type !== 'slide') {
                this.playBuffer('answer', delay, 0.58);
            }
            return;
        }

        if (note.type === 'slide') {
            if (note.isBreak) {
                this.playBuffer('break_slide', delay, 0.55);
            } else {
                this.playBuffer('slide', delay, 0.45);
            }
            return;
        }

        // Answer 音（所有非 Slide 判定點皆疊加）
        this.playBuffer('answer', delay, 0.42);

        if (note.isBreak) {
            this.playBuffer('judge_break', delay, 0.55);
            this.playBuffer('break', delay, 0.45);
        } else if (note.isEx) {
            this.playBuffer('judge_ex', delay, 0.48);
        } else if (note.type === 'touch' || note.type === 'touchHold') {
            this.playBuffer('touch', delay, 0.45);
        } else {
            this.playBuffer('judge', delay, 0.45);
        }

        if (note.isHanabi) {
            this.playBuffer('hanabi', delay, 0.42);
        }
    }

    queueSoundSingle(key, targetTimeSec = 0) {
        if (this.mode === 'off' || !this.ctx) return;
        const deltaChart = targetTimeSec - this.currentChartTime;
        if (deltaChart < -0.08 || deltaChart > 0.25) return;
        const targetKey = this.mode === 'answer' ? 'answer' : key;
        this.playBuffer(targetKey, Math.max(0, deltaChart / this.playbackRate), 0.45);
    }

    startLongSound(id, key, offsetSec = 0) {
        if (this.mode !== 'all' || !this.ctx || !this.masterGain || !id || this.longSources.has(id)) return;
        const buf = this.buffers.get(key);
        if (!buf) return;
        try {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            const gain = this.ctx.createGain();
            gain.gain.value = 0.35;
            src.connect(gain);
            gain.connect(this.masterGain);
            const startAt = Math.max(0, offsetSec);
            if (startAt < buf.duration) {
                src.start(0, startAt);
                this.longSources.set(id, src);
                src.onended = () => {
                    if (this.longSources.get(id) === src) {
                        this.longSources.delete(id);
                    }
                };
            }
        } catch (_) {}
    }

    stopLongSound(id) {
        const src = this.longSources.get(id);
        if (!src) return;
        this.longSources.delete(id);
        try { src.stop(); } catch (_) {}
    }

    stopAllLongSounds() {
        for (const src of this.longSources.values()) {
            try { src.stop(); } catch (_) {}
        }
        this.longSources.clear();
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

const SFX_MODE_ORDER = ['answer', 'all', 'off'];
const SFX_MODE_LABELS = {
    answer: '僅答音',
    all: '全音效',
    off: '靜音',
};

function applySfxModeUI(mode) {
    sfx.setMode(mode);
    sfxToggleBtn.classList.toggle('active', sfx.mode !== 'off');
    sfxToggleBtn.textContent = SFX_MODE_LABELS[sfx.mode] || '僅答音';
}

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
    return Math.max(1, chartEnd + 1.5);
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
    sfx.syncClock(currentTime, settings.playbackSpeed);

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
    sfx.stopAllLongSounds();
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
    await sfx.loadSfx();

    const dur = getDuration();
    if (currentTime >= dur - 0.05) {
        currentTime = 0;
    }

    playing = true;
    lastTickMs = performance.now();
    playPauseBtn.textContent = '⏸ 暫停';
    if (codePlayPauseBtn) codePlayPauseBtn.textContent = '⏸';
    renderFrame(0, { skipAudioQueue: true });
    rafId = requestAnimationFrame(tick);
}

function resetNotesAudioState(atTimeSec) {
    const notes = decoded?.notes || [];
    for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (!n) continue;
        const startT = n.time + (n.slideDelay ?? 0);
        n._startEffectPlayed = startT < atTimeSec - 0.02;
        n._endEffectPlayed = (n.time + (n.holdDuration ?? n.duration ?? 0)) < atTimeSec - 0.02;
        n._riserActive = false;
    }
}

function seekTo(nextSec) {
    const dur = getDuration();
    currentTime = Math.min(dur, Math.max(0, nextSec));
    sfx.stopAllLongSounds();
    resetNotesAudioState(currentTime);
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
    if (typeof options.sfxMode === 'string') {
        applySfxModeUI(options.sfxMode);
    } else if (typeof options.sfx === 'boolean') {
        applySfxModeUI(options.sfx ? 'answer' : 'off');
    }
    if (typeof options.showSensor === 'boolean') {
        settings.showSensor = options.showSensor;
        sensorToggleBtn.classList.toggle('active', settings.showSensor);
    }

    currentTime = Number.isFinite(options.startTime) ? options.startTime : 0;
    currentSimaiText = chart.simai;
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
            statusOverlay.textContent = '請透過書籤或 URL API（#import=...）開啟譜面預覽';
            statusOverlay.hidden = false;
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
});

hsRange.addEventListener('input', () => {
    const val = Number(hsRange.value) || 6.5;
    settings.speed = val;
    hsValue.textContent = String(val);
    renderer.invalidateCaches();
    renderFrame(0, { skipAudioQueue: true });
});

sfxToggleBtn.addEventListener('click', () => {
    const idx = SFX_MODE_ORDER.indexOf(sfx.mode);
    const nextMode = SFX_MODE_ORDER[(idx + 1) % SFX_MODE_ORDER.length];
    applySfxModeUI(nextMode);
    if (nextMode !== 'off') {
        sfx.ensureContext();
        sfx.loadSfx();
    }
});

sensorToggleBtn.addEventListener('click', () => {
    settings.showSensor = !settings.showSensor;
    sensorToggleBtn.classList.toggle('active', settings.showSensor);
    renderFrame(0, { skipAudioQueue: true });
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
