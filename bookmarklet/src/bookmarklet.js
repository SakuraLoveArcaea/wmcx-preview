/**
 * Mainote → Web mai Chart X Preview 1-Click 純書籤原始碼
 *
 * 在 mai-notes.com 譜面頁（/player/<uuid> 或 /edit）點擊：
 * 1. 檢查網域並讀取 #simaiInput 與 #songInfoSection
 * 2. 使用瀏覽器原生 CompressionStream('deflate-raw') + Base64URL 壓縮
 * 3. 同分頁跳轉至 WMCX /preview/#import=<payload>（桌面端與 iOS / iPadOS Safari 皆免彈窗封鎖）
 */
(async () => {
    const TARGET_URL = '__PREVIEW_TARGET_URL__';

    if (!/(^|\.)mai-notes\.com$/i.test(location.hostname)) {
        alert('請在 mai-notes.com 的譜面頁面使用此書籤。');
        return;
    }

    const input = document.getElementById('simaiInput');
    const simai = input && typeof input.value === 'string' ? input.value.trim() : '';
    if (!simai) {
        alert('此頁面找不到 simai 譜面資料，請先進入某首曲目的譜面頁面。');
        return;
    }

    const info = document.getElementById('songInfoSection');
    const ds = info ? info.dataset : {};
    const fallbackTitle = document.title.replace(/\s*-\s*maiノーツ.*$/i, '').trim() || 'Mainote Chart';

    const payload = {
        v: 1,
        src: 'mainote',
        url: location.href,
        id: ds.chartId || '',
        title: ds.songTitle || fallbackTitle,
        artist: ds.songArtist || '',
        diff: ds.difficulty || 'MASTER',
        lv: ds.level || '',
        bpm: ds.bpm || '',
        ver: ds.version || '',
        des: ds.designer || '',
        simai,
    };

    // 先於非同步壓縮前同步預開新分頁，避免 iOS / iPadOS Safari 封鎖 window.open
    const win = window.open('about:blank', '_blank');

    try {
        const json = JSON.stringify(payload);
        const bytes = typeof CompressionStream === 'function'
            ? new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
            : new TextEncoder().encode(json);

        let bin = '';
        for (let i = 0; i < bytes.length; i++) {
            bin += String.fromCharCode(bytes[i]);
        }
        const encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const dest = TARGET_URL + '#import=' + encoded;

        if (win) {
            win.location.href = dest;
        } else {
            location.href = dest;
        }
    } catch (err) {
        if (win) {
            try { win.close(); } catch (_) {}
        }
        alert('打包譜面資料失敗：' + (err && err.message ? err.message : err));
    }
})();
