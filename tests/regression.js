// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import {readAccent} from '../options.js';
import {tint} from '../tint.js';
import {palettes} from '../palette.js';

let checks = 0;
function check(ok, message) {
    if (!ok)
        throw Error(message);
    checks++;
}

function fixture(w, h, sample) {
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++)
            pixels.set(sample(x, y), 4 * (y * w + x));
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB, true, 8, w, h, 4 * w);
}

function decode(icon) {
    check(icon instanceof Gio.BytesIcon, 'colored output');
    return GdkPixbuf.Pixbuf.new_from_stream(
        Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null);
}

const paper = [255, 255, 255, 255];
const paint = [0, 155, 74, 255];
const logo = [[230, 15, 20, 255], paint, [30, 55, 235, 255]];
const bare = fixture(75, 60, x => logo[Math.floor(x / 25)]);
const onWhite = fixture(75, 60, (x, y) => {
    if (x < 15 || x >= 60 || y < 10 || y >= 50 || (x >= 35 && x <= 40 && y >= 27 && y < 33))
        return paper;
    return logo[Math.floor((x - 15) / 15)];
});
const samples = [
    fixture(64, 64, (x, y) => Math.hypot(x - 32, y - 32) > 29
        ? [0, 0, 0, 0] : Math.abs(x - 32) < 7 ? paper : paint),
    fixture(85, 64, (x, y) => x < 20 && y < 40 ? [0, 0, 0, 0] : x < 40 ? paper : paint),
    fixture(64, 74, (x, y) => y > 58 ? [0, 0, 0, 104] : x > 26 ? paint : paper),
];

check(Object.keys(palettes).length === 9, 'nine presets');
for (const [name, palette] of Object.entries(palettes)) {
    check(new Set(palette).size === 8, 'distinct tones');
    for (const scheme of ['default', 'prefer-dark']) {
        const accent = readAccent({
            settings_schema: {has_key: () => true},
            get_string: key => key === 'accent-color' ? name : scheme,
        });
        check(accent.name === name && accent.dark === (scheme === 'prefer-dark'), 'system settings');
        for (const src of samples) {
            const original = src.get_pixels().slice();
            const out = decode(tint(src, accent));
            check(out.width === src.width && out.height === src.height, 'dimensions');
            const bytes = out.get_pixels();
            check(bytes.every((v, i) => i % 4 !== 3 || original[i] === v), 'alpha');
            check(bytes.some((v, i) => v !== original[i]), 'color changed');
            check(src.get_pixels().every((v, i) => v === original[i]), 'source preserved');
            const colors = new Set();
            for (let i = 0; i < bytes.length; i += 4) {
                if (bytes[i + 3])
                    colors.add(bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2]);
            }
            check(colors.size > 1 && [...colors].every(c => palette.includes(c)), 'fixed swatches');
        }
        check(!tint(bare, accent), 'multicolor logo stays original');
        const original = onWhite.get_pixels();
        const result = decode(tint(onWhite, accent)).get_pixels();
        check(result[0] !== 255 || result[1] !== 255 || result[2] !== 255, 'paper changed');
        check(result.every((v, i) => {
            const x = (i >> 2) % 75, y = Math.floor(i / 300);
            return (x < 15 || x >= 60 || y < 10 || y >= 50) && i % 4 !== 3 || v === original[i];
        }), 'all artwork including white counters preserved');
    }
}
check(!tint(fixture(8, 8, () => [0, 0, 0, 0]), {name: 'pink'}), 'empty image');
check(!tint(bare, null), 'no accent');
check(readAccent(null) === null, 'missing desktop setting');
check(readAccent({get_string: () => 'unknown'}) === null, 'unknown desktop setting');
print(checks + ' checks passed');
