import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildBookmarklet } from '../scripts/build.mjs';
import { parsePreviewUrl } from '../../preview-api/preview/api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'bookmarklet.js'), 'utf8');
const PREVIEW_URL = 'http://127.0.0.1:4173/preview/';

function createSandbox({ hostname = 'mai-notes.com', href = 'https://mai-notes.com/player/test-id', title = 'Test - maiノーツ', simai = '', dataset = {}, allowPopup = true } = {}) {
    let navigatedUrl = '';
    let openedTabUrl = '';
    let openedNewTab = false;
    const alerts = [];
    const sandbox = {
        window: {
            open(_url, target) {
                if (!allowPopup) return null;
                openedNewTab = target === '_blank';
                return {
                    location: {
                        set href(v) { openedTabUrl = v; },
                        get href() { return openedTabUrl; },
                    },
                    close() {},
                };
            },
        },
        location: {
            hostname,
            get href() { return href; },
            set href(v) { navigatedUrl = v; },
        },
        document: {
            title,
            getElementById(id) {
                if (id === 'simaiInput') return simai !== null ? { value: simai } : null;
                if (id === 'songInfoSection') return dataset ? { dataset } : null;
                return null;
            },
        },
        alert: (msg) => alerts.push(msg),
        Blob,
        Response,
        CompressionStream,
        TextEncoder,
        Uint8Array,
        btoa,
    };
    return {
        sandbox,
        getNavigatedUrl: () => openedTabUrl || navigatedUrl,
        getOpenedTabUrl: () => openedTabUrl,
        getSameTabUrl: () => navigatedUrl,
        didOpenNewTab: () => openedNewTab,
        getAlerts: () => alerts,
    };
}

test('non mai-notes.com domain triggers friendly alert and aborts', async () => {
    const bm = buildBookmarklet(SRC, PREVIEW_URL);
    const env = createSandbox({ hostname: 'example.com', href: 'https://example.com/' });
    await vm.runInNewContext(bm.replace(/^javascript:/, ''), env.sandbox);

    assert.equal(env.getNavigatedUrl(), '');
    assert.equal(env.getAlerts().length, 1);
    assert.match(env.getAlerts()[0], /mai-notes\.com/);
});

test('missing simai chart triggers alert and aborts', async () => {
    const bm = buildBookmarklet(SRC, PREVIEW_URL);
    const env = createSandbox({ simai: '   ' });
    await vm.runInNewContext(bm.replace(/^javascript:/, ''), env.sandbox);

    assert.equal(env.getNavigatedUrl(), '');
    assert.equal(env.getAlerts().length, 1);
    assert.match(env.getAlerts()[0], /simai/);
});

test('1-click bookmarklet output decodes cleanly with preview-api parsePreviewUrl()', async () => {
    const bm = buildBookmarklet(SRC, PREVIEW_URL);
    const sampleSimai = '(88.8)\n{128}8<8[16:25],1,2,E';
    const env = createSandbox({
        href: 'https://mai-notes.com/player/611467ed-b3a9-4eef-90a9-a8fdc15714b0',
        title: '系ぎて Re:MASTER - maiノーツ',
        simai: sampleSimai,
        dataset: {
            chartId: '611467ed-b3a9-4eef-90a9-a8fdc15714b0',
            songTitle: '系ぎて',
            songArtist: 'rintaro soma',
            difficulty: 'Re:MASTER',
            level: '15',
            bpm: '088',
            version: 'BUDDiES',
            designer: 'BEYOND THE MEMORIES',
        },
    });

    await vm.runInNewContext(bm.replace(/^javascript:/, ''), env.sandbox);

    const navigated = env.getOpenedTabUrl();
    assert.equal(env.getAlerts().length, 0);
    assert.equal(env.didOpenNewTab(), true);
    assert.equal(env.getSameTabUrl(), '');
    assert.ok(navigated.startsWith(`${PREVIEW_URL}#import=`));

    const hash = '#' + navigated.split('#')[1];
    const { chart } = await parsePreviewUrl(hash, '');
    assert.equal(chart.title, '系ぎて');
    assert.equal(chart.artist, 'rintaro soma');
    assert.equal(chart.diff, 'Re:MASTER');
    assert.equal(chart.lv, '15');
    assert.equal(chart.bpm, '088');
    assert.equal(chart.des, 'BEYOND THE MEMORIES');
    assert.equal(chart.simai, sampleSimai);
});

test('supports /edit page without #songInfoSection using fallback title', async () => {
    const bm = buildBookmarklet(SRC, PREVIEW_URL);
    const env = createSandbox({
        href: 'https://mai-notes.com/edit',
        title: 'My Custom Chart - maiノーツ',
        simai: '(160){4}1,2,3,4,E',
        dataset: null,
    });

    await vm.runInNewContext(bm.replace(/^javascript:/, ''), env.sandbox);

    const hash = '#' + env.getNavigatedUrl().split('#')[1];
    const { chart } = await parsePreviewUrl(hash, '');
    assert.equal(chart.title, 'My Custom Chart');
    assert.equal(chart.diff, 'MASTER');
    assert.equal(chart.simai, '(160){4}1,2,3,4,E');
});

test('falls back to same-tab navigation if popup is blocked', async () => {
    const bm = buildBookmarklet(SRC, PREVIEW_URL);
    const env = createSandbox({
        simai: '(140){4}1,2,3,4,E',
        allowPopup: false,
    });

    await vm.runInNewContext(bm.replace(/^javascript:/, ''), env.sandbox);

    assert.equal(env.getOpenedTabUrl(), '');
    assert.ok(env.getSameTabUrl().startsWith(`${PREVIEW_URL}#import=`));
});
