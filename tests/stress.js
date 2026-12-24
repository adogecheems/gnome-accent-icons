// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/stress.js [extension-dir] [extra random inputs]
// Deterministic fixtures, no icon theme or desktop session required.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';

const dir = ARGV[0] ? Gio.File.new_for_path(ARGV[0]) :
    Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const {tint} = await import(dir.get_child('tint.js').get_uri());
const names = ['pink', 'blue', 'teal', 'purple', 'green', 'red', 'orange', 'yellow', 'slate'];
let seed = 0xbad5eed;
function rand(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
}
const randomRGB = () => [rand(256), rand(256), rand(256)];
const dims = [[1, 1], [1, 2], [2, 1], [2, 2], [3, 7], [7, 3], [5, 5], [8, 8],
    [1, 64], [64, 1], [1, 4096], [4096, 1], [2, 257], [257, 2], [16, 16], [79, 80],
    [80, 80], [80, 81], [81, 80], [80, 160], [160, 80], [127, 129], [256, 256], [379, 383]];
const alphas = [0, 1, 14, 15, 16, 17, 47, 64, 99, 123, 127, 128, 129, 132, 133, 134, 191, 254, 255];
const colorSets = [
    [[0, 0, 0], [255, 255, 255]], [[255, 255, 255], [0, 0, 0]],
    [[205, 205, 205], [118, 118, 118]], [[240, 237, 234], [240, 235, 235]],
    [[35, 35, 35], [254, 130, 0], [255, 255, 255]],
    [[252, 252, 252], [0, 0, 255], [0, 255, 0], [255, 0, 0]],
    [[252, 35, 0], [253, 0, 20], [252, 0, 35]], [[0, 128, 128], [240, 240, 240]],
];
const counts = {runs: 0, changed: 0, skipped: 0, errors: 0, collapsed: 0};
function check(ok, message) {
    if (!ok)
        throw Error(message);
}

function verify(w, h, spec, idx) {
    const {channels, pad, padByte, opacity, palette, kind} = spec;
    const stride = channels * w + pad;
    const pixels = new Uint8Array(stride * (h - 1) + w * channels);
    pixels.fill(padByte);
    let opaque = 0;
    let darkest = 255, lightest = 0;
    const tone = (p, i) => (54 * p[i] + 183 * p[i + 1] + 19 * p[i + 2]) >> 8;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = stride * y + x * channels;
            const u = (x + .5) / w, v = (y + .5) / h;
            let color = palette[0], alpha = opacity;
            switch (kind) {
            case 0: break;
            case 1:
                if (Math.abs(u - .5) < .07 && Math.abs(v - .5) < .07)
                    color = palette[1];
                break;
            case 2:
                if (Math.abs(u - .5) < .25 && Math.abs(v - .5) < .25)
                    color = palette[1 + Math.floor(2 * (u - .25) * (palette.length - 1))];
                break;
            case 3:
                color = palette[(x + y) % palette.length];
                break;
            case 4:
                color = palette[rand(palette.length)];
                alpha = rand(10) === 0 ? opacity : 0;
                break;
            case 5:
                color = randomRGB();
                alpha = rand(256);
                break;
            case 6:
                color = palette[0].map((c, k) => Math.round(c + (palette[1][k] - c) * u));
                break;
            case 7:
                color = palette[(y * w + x) % palette.length];
                alpha = x === Math.floor(w / 2) && y === Math.floor(h / 2) ? 255 : 0;
                break;
            case 8:
                color = palette[(u > .6 || v > .8) ? 1 : 0];
                alpha = alphas[(x + y) % alphas.length];
                break;
            }
            pixels.set(color, i);
            if (channels === 4)
                pixels[i + 3] = alpha;
            else
                alpha = 255;
            if (alpha >= 160) {
                darkest = Math.min(darkest, tone(pixels, i));
                lightest = Math.max(lightest, tone(pixels, i));
                opaque++;
            }
        }
    }
    const src = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB, channels === 4, 8, w, h, stride);
    const expected = src.get_pixels().slice();
    const icon = tint(src, {name: names[idx % names.length], dark: Boolean(idx % 2)});
    check(src.get_pixels().every((v, i) => v === expected[i]), 'input mutated');
    if (!icon) {
        counts.skipped++;
        return;
    }
    counts.changed++;
    const out = GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null);
    check(out.width === w && out.height === h && out.has_alpha && out.n_channels === 4, 'layout');
    let low = 255, high = 0;
    const data = out.get_pixels();
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * out.rowstride + x * 4;
            const expectedAlpha = channels === 3 ? 255 : expected[y * stride + x * channels + 3];
            check(data[i + 3] === expectedAlpha, 'alpha');
            if (expectedAlpha >= 160) {
                low = Math.min(low, tone(data, i));
                high = Math.max(high, tone(data, i));
            }
        }
    }
    if (opaque && lightest - darkest >= 100 && high - low <= 3) {
        counts.collapsed++;
        if (counts.collapsed <= 12)
            printerr('contrast collapse', idx, w, h, JSON.stringify(spec));
    }
}

function run(w, h, spec) {
    const idx = counts.runs++;
    try {
        verify(w, h, spec, idx);
    } catch (e) {
        counts.errors++;
        if (counts.errors < 12)
            printerr(w, h, idx, JSON.stringify(spec), String(e), e.stack);
    }
}
// Catch silent conversions of NaN/Infinity in palette and pixel writes.
const originalRound = Math.round;
try {
    Math.round = value => {
        check(Number.isFinite(value), 'nonfinite rounded color: ' + value);
        return originalRound(value);
    };
    for (const [w, h] of dims) {
        for (let kind = 0; kind < 9; kind++) {
            const palette = colorSets[kind % colorSets.length];
            run(w, h, {channels: 4, pad: 0, padByte: 0, opacity: 255, palette, kind});
            run(w, h, {channels: 3, pad: (4 - 3 * w % 4) % 4, padByte: 255, opacity: 255, palette, kind});
        }
    }
    for (const opacity of alphas) {
        for (let kind = 0; kind < 3; kind++) {
            for (const padByte of [0, 255])
                run(19, 31, {channels: 4, pad: 12, padByte, opacity, palette: colorSets[5], kind});
        }
    }
    for (let i = 0; i < Number(ARGV[1] ?? 1800); i++) {
        const w = rand(100) + 1, h = rand(100) + 1;
        const palette = rand(2) ? Array.from({length: 2 + rand(5)}, randomRGB) : colorSets[rand(colorSets.length)];
        const channels = rand(3) ? 4 : 3;
        const pad = (4 - channels * w % 4) % 4 + 4 * rand(4);
        run(w, h, {channels, pad, padByte: rand(256), opacity: alphas[rand(alphas.length)], palette, kind: rand(9)});
    }
} finally {
    Math.round = originalRound;
}
print(JSON.stringify(counts));
if (counts.errors || counts.collapsed)
    throw Error('Stress check failed');
