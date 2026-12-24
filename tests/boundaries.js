// SPDX-License-Identifier: GPL-2.0-or-later
// Run with gjs -m tests/boundaries.js, or supply a source directory as argument.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';

const dir = ARGV[0] ? Gio.File.new_for_path(ARGV[0]) :
    Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const {tint} = await import(dir.get_child('tint.js').get_uri());
let cases = 0;
function check(ok, label) {
    if (!ok)
        throw Error(label);
}

function render(w, h, dark, paint, {pad = 0, fill = 0, channels = 4, name = 'pink'} = {}) {
    const row = w * channels + pad;
    const source = new Uint8Array((h - 1) * row + w * channels);
    source.fill(fill);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++)
            source.set(paint(x, y).slice(0, channels), row * y + channels * x);
    }
    const buf = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(source), GdkPixbuf.Colorspace.RGB,
        channels === 4, 8, w, h, row);
    const icon = tint(buf, {name, dark});
    check(buf.get_pixels().every((v, i) => v === source[i]), 'source mutated');
    const out = icon ? GdkPixbuf.Pixbuf.new_from_stream(
        Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null) : buf;
    check(out.width === w && out.height === h && (!icon || out.has_alpha), 'layout');
    const data = out.get_pixels();
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const expected = channels === 4 ? source[row * y + channels * x + 3] : 255;
            if (out.has_alpha)
                check(data[y * out.rowstride + 4 * x + 3] === expected, 'alpha');
        }
    }
    cases++;
    return {changed: Boolean(icon), rgb(x, y) {
        const i = y * out.rowstride + x * out.n_channels;
        return data.slice(i, i + 3).join();
    }};
}

for (const dark of [false, true]) {
    const solid = () => [40, 40, 40, 100];
    const compact = render(9, 12, dark, solid);
    const padded = render(9, 12, dark, solid, {pad: 4, fill: 255});
    check(compact.changed && compact.rgb(0, 0) === padded.rgb(0, 0), 'padding affected alpha peak');

    for (const reverse of [false, true]) {
        const tiny = render(64, 64, dark, (x, y) => {
            const v = (Math.abs(x - 32) <= 4 && Math.abs(y - 32) <= 4) === reverse ? 255 : 0;
            return [v, v, v, 255];
        });
        check(tiny.rgb(0, 0) !== tiny.rgb(32, 32), 'lost small high-contrast symbol');
    }
    for (const [w, h] of [[160, 80], [80, 160], [1, 4096], [4096, 1], [257, 2], [2, 257]]) {
        const stripes = render(w, h, dark, (x, y) =>
            (y * w + x) % 2 ? [240, 240, 240] : [0, 128, 128],
        {channels: 3, pad: (4 - w * 3 % 4) % 4, fill: 255});
        check(stripes.rgb(0, 0) !== stripes.rgb(w > 1 ? 1 : 0, w > 1 ? 0 : 1), 'merged alternating colors');
    }
    let ground;
    for (const alpha of [255, 133, 128, 127, 96, 16, 15, 0]) {
        const tile = render(64, 64, dark, (x, y) => {
            if (x < 12 || x >= 52 || y < 12 || y >= 52)
                return [240, 240, 240, alpha];
            return x < 25 ? [0, 255, 0, alpha] : x < 40 ? [0, 0, 255, alpha] : [255, 0, 0, alpha];
        });
        if (alpha < 16) {
            check(!tile.changed, 'invisible artwork changed');
            continue;
        }
        ground ??= tile.rgb(0, 0);
        check(tile.changed && tile.rgb(0, 0) === ground, 'field depends on absolute opacity');
        check(tile.rgb(32, 32) === '0,0,255', 'protected artwork changed');
    }
}

function lightness(image, x, y) {
    const [r, g, b] = image.rgb(x, y).split(',').map(Number);
    return (54 * r + 183 * g + 19 * b) >> 8;
}

for (const dark of [false, true]) {
    const shaded = render(64, 64, dark, (x, y) => {
        if (y >= 60)
            return [0, 0, 0, 36];
        const symbol = x >= 16 && x < 48 && y >= 14 && y < 46;
        const v = symbol ? 40 + Math.floor(x / 4) : 232 + Math.round(20 * x / 63);
        return [v, v, v, 255];
    });
    check(shaded.changed && shaded.rgb(0, 63) === '0,0,0', 'cast shadow picked up the accent');
    check(Math.abs(lightness(shaded, 0, 6) - lightness(shaded, 63, 6)) < 8, 'surface gradient amplified');
    check(Math.abs(lightness(shaded, 0, 6) - lightness(shaded, 20, 20)) > 80, 'faded shaded mark');

    const pair = render(64, 64, dark, (x, y) => x >= 16 && x < 48 && y >= 14 && y < 46
        ? [201, 206, 220, 255] : [45, 55, 123, 255]);
    check(pair.changed && Math.abs(lightness(pair, 0, 6) - lightness(pair, 20, 20)) > 80,
        'two paint colors lost contrast');

    // The small glint should not mask loss of contrast between a warm
    // surface and the dark strokes when using a low-luminance accent.
    for (const name of ['red', 'purple']) {
        for (const size of [64, 160, 256]) {
            const plaque = render(size, size, dark, (x, y) => {
                if (x < size * .05 && y < size * .06)
                    return [255, 255, 255, 255];
                const bar = Math.abs(x / size - .5) < .08 && Math.abs(y / size - .5) < .34;
                return bar ? [127, 74, 18, 255] : [252, 208, 112, 255];
            }, {name});
            check(plaque.changed && lightness(plaque, 1, size / 2) -
                lightness(plaque, size / 2, size / 2) > 76, 'glint masked weak ' + name + ' contrast');
        }
    }

    // The same neutral grey appears in two places. Only the inscription
    // surrounded by the exposed field should change, regardless of angle.
    for (let turns = 0; turns < 4; turns++) {
        function rotate(x, y, n) {
            for (let j = 0; j < n; j++)
                [x, y] = [63 - y, x];
            return [x, y];
        }
        const band = render(64, 64, dark, (u, v) => {
            const [x, y] = rotate(u, v, turns);
            if (y >= 46) {
                if (x > 25 && x < 38 && y > 49 && y < 60)
                    return [128, 128, 128, 255];
                return x < 20 ? [255, 20, 20, 255] : x < 42 ? [20, 204, 44, 255] : [20, 60, 212, 255];
            }
            const box = x >= 19 && x < 45 && y >= 14 && y < 33;
            const hole = x >= 25 && x < 38 && y >= 20 && y < 27;
            const shade = box && !hole ? 128 : 240;
            return [shade, shade, shade, 255];
        });
        const pixel = (x, y) => band.rgb(...rotate(x, y, 4 - turns));
        const luma = (x, y) => lightness(band, ...rotate(x, y, 4 - turns));
        check(band.changed && pixel(4, 4) !== '240,240,240', 'missed partly obscured background');
        check(pixel(31, 23) === pixel(4, 4), 'incorrect background inside letter');
        check(pixel(22, 16) !== '128,128,128' && (luma(4, 4) - luma(22, 16)) * (dark ? -1 : 1) > 80,
            'letter lost contrast');
        check(pixel(31, 54) === '128,128,128' && pixel(12, 57) === '255,20,20' &&
            pixel(23, 57) === '20,204,44' && pixel(52, 57) === '20,60,212', 'artwork changed');
    }
}
print(cases + ' boundary cases passed');
