// SPDX-License-Identifier: GPL-2.0-or-later
// Optional visual audit for local icons. Paths are used for reporting only.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import {palettes} from '../palette.js';
import {tint} from '../tint.js';

if (!ARGV.length)
    throw Error('Usage: gjs -m tests/audit.js FILE ...');

const seen = new Set();
let renders = 0, original = 0, warnings = 0;
function span(buf, threshold, source) {
    const {width, height, rowstride} = buf;
    const bytes = buf.get_pixels();
    let lo = 255, hi = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * rowstride + 4 * x;
            if (source && bytes[i + 3] !== source[4 * (y * width + x) + 3])
                throw Error('alpha changed');
            if (bytes[i + 3] < threshold)
                continue;
            const v = (54 * bytes[i] + 183 * bytes[i + 1] + 19 * bytes[i + 2]) >> 8;
            lo = Math.min(lo, v);
            hi = Math.max(hi, v);
        }
    }
    return hi - lo;
}

function audit(path) {
    const icon = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 80, 80, true);
    const buf = icon.has_alpha ? icon : icon.add_alpha(false, 0, 0, 0);
    const {width, height, rowstride} = buf;
    const data = buf.get_pixels();
    const source = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
        source.set(data.subarray(y * rowstride, y * rowstride + width * 4), y * width * 4);
    const hash = GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, source);
    const key = [width, height, hash].join('/');
    if (seen.has(key))
        return;
    seen.add(key);
    let peak = 0;
    for (let i = 3; i < source.length; i += 4)
        peak = Math.max(peak, source[i]);
    if (peak < 16)
        return;
    const threshold = Math.ceil(peak * .52);
    const before = span(buf, threshold);
    for (const name of Object.keys(palettes)) {
        for (const dark of [false, true]) {
            const result = tint(buf, {name, dark});
            renders++;
            if (!result) {
                original++;
                continue;
            }
            const out = GdkPixbuf.Pixbuf.new_from_stream(
                Gio.MemoryInputStream.new_from_bytes(result.get_bytes()), null);
            if (!out.has_alpha || out.width !== width || out.height !== height)
                throw Error('geometry changed');
            const after = span(out, threshold, source);
            // A trigger means "inspect this artwork", not a verdict on its style.
            if (before > 80 && after < before * .30) {
                printerr(path, name, dark ? 'dark' : 'light', 'check contrast', before, after);
                warnings++;
            }
        }
    }
    const current = buf.get_pixels();
    for (let y = 0; y < height; y++) {
        for (let j = 0; j < width * 4; j++) {
            if (current[y * rowstride + j] !== source[y * width * 4 + j])
                throw Error('input mutated');
        }
    }
}

for (const path of ARGV) {
    try {
        audit(path);
    } catch (error) {
        throw Error(path + ' ' + error.message);
    }
}
print(JSON.stringify({unique: seen.size, renders, original, warnings}));
