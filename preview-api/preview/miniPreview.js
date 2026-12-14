// preview/miniPreview.js
// 無狀態水平迷你預覽軌道（Mini Preview Track）
// 支援：8 軌水平音符縮圖 + Touch 中央帶 + 小節線 + 滑鼠／觸控拖曳捲動時間 + 縮放（零 IndexedDB 依賴）

import { buildBpmTimeline } from '../Scripts/core/chartGeometry.js';

const NOTE_COLORS = {
    tap: '#ff7eb6',
    each: '#ffd54f',
    hold: '#ff85c0',
    holdEach: '#ffe082',
    slide: '#4fc3f7',
    slideEach: '#ffd54f',
    touch: '#38bdf8',
    touchHold: '#22d3ee',
    break: '#ff7043',
    ex: '#fde047',
};

const MIN_PX_PER_SEC = 12;
const MAX_PX_PER_SEC = 240;

export class MiniPreviewTrack {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {Object} options
     * @param {(nextTimeSec: number) => void} options.onSeek
     * @param {(dragging: boolean) => void} [options.onDragStateChange]
     */
    constructor(canvas, { onSeek, onDragStateChange } = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.onSeek = typeof onSeek === 'function' ? onSeek : () => {};
        this.onDragStateChange = typeof onDragStateChange === 'function' ? onDragStateChange : () => {};

        this.notes = [];
        this.bpmTimeline = [];
        this.duration = 1;
        this.currentTime = 0;
        this.pxPerSec = 28; // 預設較緊湊（一次看較長區段，方便先大跳，再用 +/- 放大微調）

        this.width = 0;
        this.height = 0;
        this.dpr = 1;

        this._dragging = false;
        this._pointerId = null;
        this._dragStartX = 0;
        this._dragStartTime = 0;

        this._bindEvents();
        this.resize();
    }

    setChart(notes = [], decodedTags = [], duration = 1, fallbackBpm = 120) {
        this.notes = Array.isArray(notes) ? notes : [];
        this.duration = Math.max(1, Number.isFinite(duration) ? duration : 1);
        this.bpmTimeline = buildBpmTimeline(Array.isArray(decodedTags) ? decodedTags : [], fallbackBpm || 120);
        this.draw();
    }

    setTime(timeSec) {
        this.currentTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
        this.draw();
    }

    setZoom(nextPxPerSec) {
        this.pxPerSec = Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, nextPxPerSec));
        this.draw();
        return this.pxPerSec;
    }

    zoomBy(factor) {
        return this.setZoom(this.pxPerSec * factor);
    }

    resize() {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (this.canvas.width === targetW && this.canvas.height === targetH && this.dpr === dpr) {
            return false;
        }
        this.width = rect.width;
        this.height = rect.height;
        this.dpr = dpr;
        this.canvas.width = targetW;
        this.canvas.height = targetH;
        this.draw();
        return true;
    }

    _bindEvents() {
        const el = this.canvas;

        el.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            e.preventDefault();
            this._dragging = true;
            this._pointerId = e.pointerId;
            this._dragStartX = e.clientX;
            this._dragStartTime = this.currentTime;
            el.classList.add('is-dragging');
            try { el.setPointerCapture(e.pointerId); } catch (_) {}
            this.onDragStateChange(true);
        });

        el.addEventListener('pointermove', (e) => {
            if (!this._dragging || e.pointerId !== this._pointerId) return;
            e.preventDefault();
            const dx = e.clientX - this._dragStartX;
            // 向左拖動 = 時間往前進（符合時間軸自然捲動方向）
            const deltaSec = -dx / this.pxPerSec;
            const nextTime = Math.min(this.duration, Math.max(0, this._dragStartTime + deltaSec));
            this.currentTime = nextTime;
            this.onSeek(nextTime);
            this.draw();
        });

        const endDrag = (e) => {
            if (!this._dragging) return;
            if (e && e.pointerId !== undefined && e.pointerId !== this._pointerId) return;
            this._dragging = false;
            this._pointerId = null;
            el.classList.remove('is-dragging');
            this.onDragStateChange(false);
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);

        el.addEventListener('wheel', (e) => {
            e.preventDefault();
            if (e.ctrlKey || e.metaKey) {
                const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
                this.zoomBy(factor);
                return;
            }
            const deltaPx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            const nextTime = Math.min(this.duration, Math.max(0, this.currentTime + deltaPx / this.pxPerSec));
            this.currentTime = nextTime;
            this.onSeek(nextTime);
            this.draw();
        }, { passive: false });
    }

    _laneY(pos) {
        const padTop = 7;
        const padBottom = 7;
        const usableH = Math.max(12, this.height - padTop - padBottom);
        const n = Number(pos);
        if (Number.isFinite(n) && n >= 1 && n <= 8) {
            return padTop + ((n - 0.5) / 8) * usableH;
        }
        return padTop + usableH * 0.5;
    }

    _getNoteColor(note) {
        if (note.isBreak) return NOTE_COLORS.break;
        if (note.type === 'touch') return NOTE_COLORS.touch;
        if (note.type === 'touchHold') return NOTE_COLORS.touchHold;
        if (note.type === 'slide') return note.isEach ? NOTE_COLORS.slideEach : NOTE_COLORS.slide;
        if (note.type === 'hold') return note.isEach ? NOTE_COLORS.holdEach : NOTE_COLORS.hold;
        if (note.isEach) return NOTE_COLORS.each;
        return NOTE_COLORS.tap;
    }

    draw() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        if (!ctx || w <= 0 || h <= 0) return;

        ctx.save();
        ctx.scale(this.dpr, this.dpr);

        // 背景
        ctx.fillStyle = '#11151e';
        ctx.fillRect(0, 0, w, h);

        // 播放頭固定位於左起 28%（左側看剛過音符、右側看即將到來音符）
        const playheadX = Math.round(w * 0.28);
        const timeToX = (t) => playheadX + (t - this.currentTime) * this.pxPerSec;
        const minVisibleTime = this.currentTime - (playheadX + 40) / this.pxPerSec;
        const maxVisibleTime = this.currentTime + (w - playheadX + 40) / this.pxPerSec;

        // 繪製微弱軌道橫線
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let lane = 1; lane <= 8; lane++) {
            const y = Math.round(this._laneY(lane)) + 0.5;
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
        }
        ctx.stroke();

        // 繪製小節線（依 BPM 時間軸）
        this._drawMeasureLines(ctx, w, h, minVisibleTime, maxVisibleTime, timeToX);

        // 繪製譜面起點 (0s) 與終點線
        const startX = timeToX(0);
        if (startX >= 0 && startX <= w) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.fillRect(0, 0, startX, h);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
            ctx.beginPath();
            ctx.moveTo(startX, 0);
            ctx.lineTo(startX, h);
            ctx.stroke();
        }
        const endX = timeToX(this.duration);
        if (endX >= 0 && endX <= w) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.fillRect(endX, 0, w - endX, h);
        }

        // 繪製音符（先畫 Hold / Slide 持續條，再畫音符點）
        const notes = this.notes;
        for (let i = 0; i < notes.length; i++) {
            const note = notes[i];
            if (!note || !Number.isFinite(note.time)) continue;
            const startT = note.time;
            const durT = Number.isFinite(note.duration) ? Math.max(0, note.duration) : 0;
            const slideDelay = Number.isFinite(note.slideDelay) ? Math.max(0, note.slideDelay) : 0;
            const endT = startT + slideDelay + durT;

            if (endT < minVisibleTime || startT > maxVisibleTime) continue;

            const x = timeToX(startT);
            const y = this._laneY(note.pos);
            const color = this._getNoteColor(note);

            // 長壓 / 滑條持續段
            if (durT > 0.01) {
                const barStartX = note.type === 'slide' ? timeToX(startT + slideDelay) : x;
                const barEndX = timeToX(endT);
                const barW = Math.max(2, barEndX - barStartX);
                ctx.fillStyle = color;
                ctx.globalAlpha = note.type === 'slide' ? 0.38 : 0.55;
                ctx.fillRect(barStartX, y - 2.5, barW, 5);
                ctx.globalAlpha = 1;
            }

            // 音符頭
            ctx.fillStyle = color;
            if (note.type === 'touch' || note.type === 'touchHold') {
                // Touch 以菱形標示
                ctx.beginPath();
                ctx.moveTo(x, y - 3.8);
                ctx.lineTo(x + 3.8, y);
                ctx.lineTo(x, y + 3.8);
                ctx.lineTo(x - 3.8, y);
                ctx.closePath();
                ctx.fill();
            } else {
                const radius = note.isBreak ? 3.8 : 2.9;
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
                if (note.isEx) {
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
            }
        }

        // 中央播放頭
        ctx.strokeStyle = '#4499ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(playheadX, 0);
        ctx.lineTo(playheadX, h);
        ctx.stroke();

        // 播放頭頂部小三角
        ctx.fillStyle = '#4499ee';
        ctx.beginPath();
        ctx.moveTo(playheadX - 5, 0);
        ctx.lineTo(playheadX + 5, 0);
        ctx.lineTo(playheadX, 6);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
    }

    _drawMeasureLines(ctx, w, h, minT, maxT, timeToX) {
        const timeline = this.bpmTimeline;
        if (!timeline || timeline.length === 0) return;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.fillStyle = 'rgba(154, 163, 178, 0.55)';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textBaseline = 'top';

        let measureIdx = 0;
        for (let segIdx = 0; segIdx < timeline.length; segIdx++) {
            const seg = timeline[segIdx];
            const nextSegTime = segIdx + 1 < timeline.length ? timeline[segIdx + 1].time : this.duration;
            const bpm = seg.bpm > 1 ? seg.bpm : 120;
            const measureSec = (60 / bpm) * 4;
            if (measureSec <= 0.05) continue;

            const segStart = Math.max(0, seg.time);
            const segEnd = Math.min(this.duration, nextSegTime);
            if (segEnd < minT) {
                measureIdx += Math.floor((segEnd - segStart) / measureSec);
                continue;
            }
            if (segStart > maxT) break;

            const firstStep = Math.max(0, Math.floor((minT - segStart) / measureSec));
            for (let step = firstStep; ; step++) {
                const t = segStart + step * measureSec;
                if (t > segEnd || t > maxT) break;
                const x = Math.round(timeToX(t)) + 0.5;
                if (x >= 0 && x <= w) {
                    ctx.beginPath();
                    ctx.moveTo(x, 0);
                    ctx.lineTo(x, h);
                    ctx.stroke();
                    const labelNum = measureIdx + step;
                    if (measureSec * this.pxPerSec >= 26 || labelNum % 4 === 0) {
                        ctx.fillText(String(labelNum), x + 3, 2);
                    }
                }
            }
            measureIdx += Math.max(1, Math.round((segEnd - segStart) / measureSec));
        }
    }
}
