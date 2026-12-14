import test from 'node:test';
import assert from 'node:assert/strict';
import {
    encodePreviewPayload,
    decodePreviewPayload,
    parsePreviewUrl,
} from '../preview/api.js';

test('encodes and decodes #import=... payload with deflate-raw round-trip', async () => {
    const original = {
        v: 1,
        src: 'mainote',
        url: 'https://mai-notes.com/player/611467ed-b3a9-4eef-90a9-a8fdc15714b0',
        id: '611467ed-b3a9-4eef-90a9-a8fdc15714b0',
        title: '系ぎて',
        artist: 'rintaro soma',
        diff: 'Re:MASTER',
        lv: '15',
        bpm: '088',
        des: 'BEYOND THE MEMORIES',
        simai: '(88.8)\n{128}8<8[16:25],1,2,E',
    };

    const encoded = await encodePreviewPayload(original);
    const decoded = await decodePreviewPayload(encoded);
    assert.deepEqual(decoded, original);

    const { chart, options } = await parsePreviewUrl(`#import=${encoded}&speed=0.75&hs=7.5&t=12.5&sfx=0&sensor=1&code=1`);
    assert.equal(chart.title, '系ぎて');
    assert.equal(chart.diff, 'Re:MASTER');
    assert.equal(chart.lv, '15');
    assert.equal(chart.simai, original.simai);
    assert.equal(options.playbackSpeed, 0.75);
    assert.equal(options.hiSpeed, 7.5);
    assert.equal(options.startTime, 12.5);
    assert.equal(options.sfx, false);
    assert.equal(options.sfxMode, 'off');
    assert.equal(options.showSensor, true);
    assert.equal(options.showCode, true);
});

test('supports plain #simai=... URL API for quick debugging', async () => {
    const { chart, options } = await parsePreviewUrl('#simai=' + encodeURIComponent('(150){4}1,2,3,4,E') + '&title=Demo&diff=6&lv=14%2B');
    assert.equal(chart.title, 'Demo');
    assert.equal(chart.diff, 'Re:MASTER');
    assert.equal(chart.lv, '14+');
    assert.equal(chart.simai, '(150){4}1,2,3,4,E');
    assert.equal(options.playbackSpeed, 1.0);
    assert.equal(options.sfx, true);
    assert.equal(options.sfxMode, 'answer');
});

test('returns null chart when URL has no import or simai parameter', async () => {
    const { chart } = await parsePreviewUrl('', '');
    assert.equal(chart, null);
});
