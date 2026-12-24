// SPDX-License-Identifier: GPL-2.0-or-later
// Run with gjs -m tests/universal.js. All inputs are generated in memory.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {tint} from '../tint.js';

// Approximate hue families, independent of the renderer's RGB ramps.
const hues = {blue: 214, teal: 187, green: 126, yellow: 45, orange: 23,
    red: 355, pink: 334, purple: 285, slate: null};
const white = [255, 255, 255];
const status = [229, 43, 57];
const art = [[241, 157, 21], [44, 178, 124], [156, 38, 198], [21, 108, 232]];
const shapes = [
    {name: 'disc', w: 64, h: 64, radius: (x, y) => Math.hypot(x, y)},
    {name: 'panel', w: 128, h: 96, radius: (x, y) => Math.max(Math.abs(x), Math.abs(y))},
    {name: 'tilted', w: 87, h: 121, radius: (x, y) => Math.max(Math.abs(x + .19 * y), Math.abs(y))},
];
const colors = [[31, 154, 111], [183, 95, 51], [111, 60, 187]];
const light = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
const delta = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));

function matches(rgb, target, hasWhite) {
    const [r, g, b] = rgb;
    const hi = Math.max(...rgb), d = hi - Math.min(...rgb);
    if (target === null)
        return d < 70;
    // Multicolor artwork may legitimately sit on a much paler field.
    if (d < (hasWhite ? 44 : 16))
        return false;
    const hue = 60 * (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d);
    return Math.abs((hue - target + 540) % 360 - 180) <= 20;
}

function sample({w, h, radius}, face, design) {
    const shadow = face.map(v => Math.round(v * .72));
    const shine = face.map(v => Math.round(v + (255 - v) * .32));
    const pixels = new Uint8Array(w * h * 4);
    const regions = new Map();
    function paint(x, y) {
        if (design === 'logo') {
            if (Math.abs(x) < .46 && Math.abs(y) < .46)
                return art[Number(x > 0) + 2 * Number(y > 0)];
            return face;
        }
        if (design === 'badge' && Math.hypot(x - .48, y - .42) < .18)
            return status;
        if ((Math.abs(x) < .10 && Math.abs(y) < .47) ||
            (Math.abs(y) < .1 && Math.abs(x) < .47))
            return white;
        if (design === 'shaded' && Math.abs(y) > .54)
            return y > 0 ? shadow : shine;
        return face;
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const u = (2 * x + 1) / w - 1, v = (2 * y + 1) / h - 1;
            const alpha = Math.round(255 * Math.max(0, Math.min(1, (.86 - radius(u, v)) * 32)));
            if (!alpha)
                continue;
            const i = 4 * (y * w + x), fill = paint(u, v);
            pixels.set(fill, i);
            pixels[i + 3] = alpha;
            if (alpha === 255) {
                if (!regions.has(fill))
                    regions.set(fill, []);
                regions.get(fill).push(i);
            }
        }
    }
    const source = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB, true, 8, w, h, w * 4);
    return {source, pixels, regions, face, shadow, shine};
}

function verify({source, pixels, regions, face, shadow, shine}, accent) {
    const icon = tint(source, accent);
    const out = icon ? GdkPixbuf.Pixbuf.new_from_stream(
        Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null) : source;
    if (out.width !== source.width || out.height !== source.height ||
        out.rowstride !== source.rowstride || out.n_channels !== 4)
        return ['layout'];
    const data = out.get_pixels(), errors = [];
    if (!source.get_pixels().every((v, i) => pixels[i] === v))
        errors.push('input mutated');
    for (let i = 3; i < pixels.length; i += 4) {
        if (data[i] !== pixels[i]) {
            errors.push('alpha');
            break;
        }
    }
    function read(fill) {
        const i = regions.get(fill)[0];
        return Array.from(data.subarray(i, i + 3));
    }
    for (const fill of [white, status, ...art]) {
        if (regions.has(fill) && regions.get(fill).some(i => delta(fill, data.subarray(i, i + 3)) > 4))
            errors.push('changed ' + fill.join('/'));
    }
    const output = read(face);
    if (!matches(output, hues[accent.name], regions.has(white)))
        errors.push('wrong accent ' + output.join('/'));
    if (regions.has(white) && light(read(white)) - light(output) < 64)
        errors.push('white contrast');
    if (regions.has(shadow) && (light(output) - light(read(shadow)) < 12 ||
        light(read(shine)) - light(output) < 12))
        errors.push('relief');
    return errors;
}

let runs = 0, failed = 0;
const counts = {};
for (const [i, shape] of shapes.entries()) {
    for (const [j, design] of ['solid', 'shaded', 'badge', 'logo'].entries()) {
        // Rotate the source colors across designs, independent of the target.
        const input = sample(shape, colors[(i + j) % colors.length], design);
        for (const name of Object.keys(hues)) {
            for (const dark of [false, true]) {
                const errors = verify(input, {name, dark});
                runs++;
                if (errors.length) {
                    failed++;
                    counts[design] = (counts[design] ?? 0) + 1;
                    printerr([shape.name, design, name, dark ? 'dark' : 'light', ...errors].join(' '));
                }
            }
        }
    }
}
print(`${runs} renders, ${failed} failed, failures by design ${JSON.stringify(counts)}`);
if (failed)
    throw Error('Universal accent regression');
