// preview/codeFollow.js
// 無狀態跟隨播放高亮代碼區（與 simaiDecode 的逗號索引與 indexToTime 精準同步）

function escapeHtml(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * 對單一逗號區塊內的 simai 片段進行輕量語法上色
 * @param {string} raw
 * @returns {string}
 */
function highlightSimaiChunk(raw) {
    if (!raw) return '';
    // 保留註解不拆色；依序匹配 BPM / 分音 / 時值 [...] / 音符修飾與符號
    const tokenRe = /(\([^)]*\))|(\{[^}]*\})|(\[[^\]]*\])|([A-Ea-e][1-8]|C[12]?)|([<>^pqvVszw\-]+)|([hH])|([bB])|([xX])|([fF])|([1-8])/g;
    let out = '';
    let last = 0;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
        if (m.index > last) {
            out += escapeHtml(raw.slice(last, m.index));
        }
        const tok = escapeHtml(m[0]);
        if (m[1]) out += `<span class="hl-bpm">${tok}</span>`;
        else if (m[2]) out += `<span class="hl-split">${tok}</span>`;
        else if (m[3]) out += `<span class="hl-time">${tok}</span>`;
        else if (m[4]) out += `<span class="hl-touch">${tok}</span>`;
        else if (m[5]) out += `<span class="hl-slide">${tok}</span>`;
        else if (m[6]) out += `<span class="hl-hold">${tok}</span>`;
        else if (m[7]) out += `<span class="hl-break">${tok}</span>`;
        else if (m[8]) out += `<span class="hl-ex">${tok}</span>`;
        else if (m[9]) out += `<span class="hl-hanabi">${tok}</span>`;
        else if (m[10]) out += `<span class="hl-note">${tok}</span>`;
        else out += tok;
        last = m.index + m[0].length;
    }
    if (last < raw.length) {
        out += escapeHtml(raw.slice(last));
    }
    return out;
}

/**
 * 將原始 simai 文字依逗號分段，同時略過單行 (||) 與多行 (/* *\/) 註解中的逗號，
 * 確保每段 data-idx 與 simaiDecode 的 noteCommaIndex / indexToTime 完全一致。
 */
function buildHighlightedHtml(text) {
    const parts = [];
    let commaIdx = 0;
    let buf = '';
    let i = 0;
    const len = text.length;

    const flushSegment = (withComma) => {
        const inner = highlightSimaiChunk(buf);
        const commaHtml = withComma ? '<span class="hl-comma">,</span>' : '';
        parts.push(`<span class="simai-seg" data-idx="${commaIdx}">${inner}${commaHtml}</span>`);
        buf = '';
        if (withComma) commaIdx++;
    };

    while (i < len) {
        // 多行註解 /* ... */
        if (text[i] === '/' && text[i + 1] === '*') {
            if (buf) {
                parts.push(`<span class="simai-seg" data-idx="${commaIdx}">${highlightSimaiChunk(buf)}</span>`);
                buf = '';
            }
            const end = text.indexOf('*/', i + 2);
            const sliceEnd = end === -1 ? len : end + 2;
            parts.push(`<span class="hl-comment">${escapeHtml(text.slice(i, sliceEnd))}</span>`);
            i = sliceEnd;
            continue;
        }
        // 單行註解 || ...
        if (text[i] === '|' && text[i + 1] === '|') {
            if (buf) {
                parts.push(`<span class="simai-seg" data-idx="${commaIdx}">${highlightSimaiChunk(buf)}</span>`);
                buf = '';
            }
            const nl = text.indexOf('\n', i + 2);
            const sliceEnd = nl === -1 ? len : nl;
            parts.push(`<span class="hl-comment">${escapeHtml(text.slice(i, sliceEnd))}</span>`);
            i = sliceEnd;
            continue;
        }
        if (text[i] === ',') {
            flushSegment(true);
            i++;
            continue;
        }
        buf += text[i];
        i++;
    }

    if (buf) {
        flushSegment(false);
    }

    return parts.join('');
}

export class CodeFollowPanel {
    /**
     * @param {Object} els
     * @param {HTMLElement} els.scrollContainer
     * @param {HTMLElement} els.codeBody
     * @param {HTMLButtonElement} [els.resumeFollowBtn]
     * @param {(timeSec: number) => void} els.onSeek
     */
    constructor({ scrollContainer, codeBody, resumeFollowBtn = null, onSeek } = {}) {
        this.scrollContainer = scrollContainer;
        this.codeBody = codeBody;
        this.resumeFollowBtn = resumeFollowBtn;
        this.onSeek = typeof onSeek === 'function' ? onSeek : () => {};

        this.segMap = new Map();
        this.indexToTime = [];
        this.activeIdx = -1;
        this.autoFollow = true;
        this._isProgrammaticScroll = false;
        this._programmaticTimer = null;

        this._bindEvents();
    }

    _bindEvents() {
        // 點擊任一段譜面直接跳轉時間
        this.codeBody.addEventListener('click', (e) => {
            const seg = e.target.closest?.('.simai-seg');
            if (!seg) return;
            const idx = Number(seg.dataset.idx);
            if (!Number.isFinite(idx)) return;
            const targetTime = this.indexToTime[idx];
            if (Number.isFinite(targetTime)) {
                this.setAutoFollow(true);
                this.onSeek(targetTime);
            }
        });

        // 使用者手動滑動代碼區時暫停自動捲動，避免搶捲動
        const pauseFollowOnManualInput = () => {
            if (this._isProgrammaticScroll) return;
            if (this.autoFollow) {
                this.setAutoFollow(false);
            }
        };

        this.scrollContainer.addEventListener('wheel', pauseFollowOnManualInput, { passive: true });
        this.scrollContainer.addEventListener('touchstart', pauseFollowOnManualInput, { passive: true });
        this.scrollContainer.addEventListener('pointerdown', (e) => {
            if (e.target === this.scrollContainer) {
                pauseFollowOnManualInput();
            }
        });

        if (this.resumeFollowBtn) {
            this.resumeFollowBtn.addEventListener('click', () => {
                this.setAutoFollow(true);
                if (this.activeIdx >= 0) {
                    this._scrollToElement(this.segMap.get(this.activeIdx), true);
                }
            });
        }
    }

    setAutoFollow(enabled) {
        this.autoFollow = Boolean(enabled);
        if (this.resumeFollowBtn) {
            this.resumeFollowBtn.hidden = this.autoFollow;
        }
    }

    setChart(simaiText = '', indexToTime = []) {
        this.indexToTime = Array.isArray(indexToTime) ? indexToTime : [];
        this.activeIdx = -1;
        this.segMap.clear();
        this.setAutoFollow(true);

        if (!simaiText || !simaiText.trim()) {
            this.codeBody.innerHTML = '';
            return;
        }

        this.codeBody.innerHTML = buildHighlightedHtml(simaiText);
        const nodes = this.codeBody.querySelectorAll('.simai-seg');
        for (const el of nodes) {
            const idx = Number(el.dataset.idx);
            if (!this.segMap.has(idx)) {
                this.segMap.set(idx, el);
            }
        }
        this.scrollContainer.scrollTop = 0;
    }

    /**
     * O(1) 切換目前播放中的逗號片段高亮並跟隨捲動
     * @param {number} nowIndex
     * @param {boolean} [isVisible=true]
     */
    setActiveIndex(nowIndex, isVisible = true) {
        const idx = Number.isFinite(nowIndex) ? Math.max(0, Math.floor(nowIndex)) : -1;
        if (idx === this.activeIdx) return;

        if (this.activeIdx >= 0) {
            const prev = this.segMap.get(this.activeIdx);
            if (prev) prev.classList.remove('is-active');
        }

        this.activeIdx = idx;
        if (idx < 0) return;

        const next = this.segMap.get(idx);
        if (!next) return;
        next.classList.add('is-active');

        if (isVisible && this.autoFollow) {
            this._scrollToElement(next, false);
        }
    }

    scrollToActive(instant = true) {
        if (this.activeIdx < 0) return;
        const el = this.segMap.get(this.activeIdx);
        if (el) {
            this._scrollToElement(el, instant);
        }
    }

    _scrollToElement(el, instant = false) {
        if (!el || !this.scrollContainer) return;
        const container = this.scrollContainer;
        const cRect = container.getBoundingClientRect();
        if (cRect.height <= 0) return;

        const elRect = el.getBoundingClientRect();
        const relativeTop = container.scrollTop + (elRect.top - cRect.top);
        const targetTop = Math.max(0, relativeTop - cRect.height * 0.42 + elRect.height * 0.5);

        // 若目標已在可視中央帶附近就不頻繁觸發捲動，提升手機流暢度
        if (!instant && Math.abs(container.scrollTop - targetTop) < cRect.height * 0.16) {
            return;
        }

        this._isProgrammaticScroll = true;
        if (this._programmaticTimer) clearTimeout(this._programmaticTimer);
        container.scrollTo({
            top: targetTop,
            behavior: instant ? 'auto' : 'smooth',
        });
        this._programmaticTimer = setTimeout(() => {
            this._isProgrammaticScroll = false;
        }, 320);
    }
}
