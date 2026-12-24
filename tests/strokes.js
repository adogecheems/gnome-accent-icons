// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/strokes.js
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const root = ARGV[0] ? Gio.File.new_for_path(ARGV[0]) :
    Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const {tint} = await import(root.get_child('tint.js').get_uri());
const accents = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate'];
const clamp = x => Math.max(0, Math.min(x, 1));
const linear = v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
const luminance = ([r, g, b]) => .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
const ratio = (a, b) => {
    const k = (luminance(a) + .05) / (luminance(b) + .05);
    return Math.max(k, 1 / k);
};
function fixture(size, base, glyph) {
    const input = new Uint8Array(size * size * 4);
    const edge = [];
    let solid, panel;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = 4 * (y * size + x);
            const a = Math.round(255 * clamp(Math.min(x, y, size - x - 1, size - y - 1) - size * .08));
            // A slanted thin stroke with two round ends, off the pixel grid.
            const u = x + .5 - .25 * size, v = y + .5 - .35 * size;
            const t = clamp((.5 * u + .3 * v) / (.34 * size));
            const d = Math.hypot(u - t * .5 * size, v - t * .3 * size);
            const cover = clamp(size * .017 + .5 - d);
            for (let k = 0; k < 3; k++)
                input[i + k] = Math.round(base[k] + (glyph[k] - base[k]) * cover);
            input[i + 3] = a;
            if (a !== 255)
                continue;
            if (cover === 1)
                solid = i;
            else if (cover === 0)
                panel = i;
            else
                edge.push([i, cover]);
        }
    }
    const src = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(input),
        GdkPixbuf.Colorspace.RGB, true, 8, size, size, size * 4);
    return {src, input, edge, solid, panel};
}

function inspect({src, input, edge, solid, panel}, accent) {
    const icon = tint(src, accent);
    if (!src.get_pixels().every((v, i) => v === input[i]))
        throw Error('source changed');
    const out = icon ? GdkPixbuf.Pixbuf.new_from_stream(
        Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null) : src;
    if (out.width !== src.width || out.height !== src.height || !out.has_alpha || out.rowstride !== src.rowstride)
        throw Error('geometry');
    const bytes = out.get_pixels();
    for (let i = 3; i < input.length; i += 4) {
        if (input[i] !== bytes[i])
            throw Error('coverage changed');
    }
    const a = bytes.slice(panel, panel + 3), b = bytes.slice(solid, solid + 3);
    // The same pixel coverage should produce the same fraction of the new
    // colors. Either contrast polarity is acceptable. Reject fringing.
    const scale = Math.max(1, ...[0, 1, 2].map(k => Math.abs(b[k] - a[k])));
    const errors = edge.map(([i, amount]) => {
        let delta = 0;
        for (let k = 0; k < 3; k++)
            delta = Math.max(delta, Math.abs(bytes[i + k] - a[k] - (b[k] - a[k]) * amount));
        return delta / scale;
    }).sort((x, y) => x - y);
    return {changed: !!icon, contrast: ratio(a, b), p95: errors[Math.floor(errors.length * .95)]};
}

let total = 0, failed = 0;
for (const [label, base, glyph] of [
    ['cyan', [77, 77, 77], [63, 174, 199]],
    ['muted', [48, 48, 48], [140, 152, 177]],
    ['tinted', [38, 41, 47], [179, 145, 72]],
    ['saturated', [62, 62, 62], [50, 252, 127]],
]) {
    for (const size of [64, 160]) {
        const sample = fixture(size, base, glyph);
        let minimum = Infinity, maximum = 0, faint = 0, fringe = 0, skipped = 0;
        for (const name of accents) {
            for (const dark of [false, true]) {
                const r = inspect(sample, {name, dark});
                minimum = Math.min(minimum, r.contrast);
                maximum = Math.max(maximum, r.p95);
                faint += Number(r.contrast < 4.5);
                fringe += Number(r.p95 > .14);
                skipped += Number(!r.changed);
                if (!r.changed || r.contrast < 4.5 || r.p95 > .14)
                    failed++;
                total++;
            }
        }
        print(label, size, 'min contrast', minimum.toFixed(2), 'max p95 edge error', maximum.toFixed(3),
            'faint', faint, 'fringe', fringe, 'skips', skipped);
    }
}
print(total, 'renders,', failed, 'failed');
if (failed)
    throw Error('Thin strokes require attention');

// A split-color mark on a framed panel, with single-pixel details that
// disappear from the 80px thumbnail. White and unrelated paint stay intact.
const w = 256;
const source = new Uint8Array(w * w * 4);
const at = (x, y) => (y * w + x) * 4;
for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
        const edge = Math.min(x, y, w - 1 - x, w - 1 - y);
        const fill = edge < 7 ? [98, 98, 98] : [78, 78, 78];
        const stroke = x < 120 ? [93, 149, 169] : [99, 200, 234];
        const mark = x >= 52 && x < 204 && y >= 116 && y < 140;
        source.set([...(mark ? stroke : fill), 255], at(x, y));
    }
}
source.set([245, 44, 15, 255], at(52, 50));
source.set([250, 250, 250, 255], at(180, 160));
const framed = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(source),
    GdkPixbuf.Colorspace.RGB, true, 8, w, w, 4 * w);
for (const name of accents) {
    for (const dark of [false, true]) {
        const icon = tint(framed, {name, dark});
        if (!icon)
            throw Error('framed stroke skipped');
        const pix = GdkPixbuf.Pixbuf.new_from_stream(
            Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null).get_pixels();
        const sample = (x, y) => pix.slice(at(x, y), at(x, y) + 3);
        for (const [x, y] of [[52, 50], [180, 160]]) {
            if (!sample(x, y).every((v, k) => v === source[at(x, y) + k]))
                throw Error('unrelated detail recolored');
        }
        const bg = sample(22, 22), main = sample(141, 130), soft = sample(86, 130), rim = sample(3, 3);
        if (ratio(main, bg) < 4.5 || ratio(soft, bg) < 1.8 || ratio(main, soft) < 1.35 ||
            ratio(rim, bg) < 1.05 || (luminance(main) > luminance(bg)) !== dark)
            throw Error('framed stroke separation ' + name);
    }
}
print('18 framed two-tone renders passed');
