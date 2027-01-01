// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import {readAccent} from '../options.js';
import {paintProfile} from '../pigment.js';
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
// A grey base, enclosed white lettering, a matching grey island and
// distinct warm colors. Only exterior-connected grey can change.
const gray = [230, 230, 230, 255];
const badge = fixture(80, 80, (x, y) => {
    if (x < 2 || y < 2 || x >= 78 || y >= 78)
        return [0, 0, 0, 0];
    if (x < 20 || x >= 60 || y < 10 || y >= 70)
        return gray;
    if (y < 19)
        return [252, 196, 49, 255];
    if (y < 29)
        return [212, 0, 27, 255];
    if (x >= 25 && x < 55 && y >= 36 && y < 62)
        return y === 40 ? gray : paper;
    return [28, 28, 28, 255];
});
const gradient = fixture(128, 64, x => [25, 70 + x, 225, 255]);
// White lettering with a closed counter, a red overlay and a one-pixel
// antialiased transition. A colored field must survive all three cases.
const plate = [33, 150, 243, 255];
const overlay = [255, 85, 85, 255];
const tile = fixture(64, 64, (x, y) => {
    if (x >= 43 && y >= 43)
        return overlay;
    if (y >= 12 && y < 48 && x >= 10 && x < 40) {
        if (x === 10)
            return [144, 203, 249, 255];
        if (x < 18 || x >= 32 || y < 20 || y >= 40)
            return paper;
    }
    return plate;
});
const framed = fixture(64, 64, (x, y) => {
    if (x < 3 || x >= 61 || y < 3 || y >= 61)
        return [246, 245, 244, 255];
    if (x >= 18 && x < 46 && y % 16 < 4)
        return paper;
    return [53, 132, 228, 255];
});
const folded = fixture(64, 64, (x, y) => {
    if (x < 8 || x >= 56 || y < 16 || y >= 48)
        return [240, 240, 240, 255];
    return [[17, 95, 183, 255], [26, 129, 218, 255], [53, 160, 243, 255]][(x - 8) >> 4];
});
function rgbAt(pixels, x, y) {
    const i = (y * 64 + x) * 4;
    return pixels.slice(i, i + 3);
}
function contrast(left, right) {
    return Math.abs(.21 * (left[0] - right[0]) + .72 * (left[1] - right[1]) +
        .07 * (left[2] - right[2]));
}
const samples = [
    fixture(64, 64, (x, y) => Math.hypot(x - 32, y - 32) > 29
        ? [0, 0, 0, 0] : Math.abs(x - 32) < 7 ? paper : paint),
    fixture(85, 64, (x, y) => x < 20 && y < 40 ? [0, 0, 0, 0] : x < 40 ? paper : paint),
    fixture(64, 74, (x, y) => y > 58 ? [0, 0, 0, 104] : x > 26 ? paint : paper),
];

// Repeat an unbranded layered design on different silhouettes, with
// independent input hues and overlay locations. The centered variant
// is artwork and must not be interpreted as an exterior accessory.
const variants = [];
for (const [dx, dy] of [[0, 0], [24, 0], [48, 0], [48, 24], [48, 48],
    [24, 48], [0, 48], [0, 24], [24, 24]]) {
    for (const round of [false, true]) {
        const source = fixture(64, 64, (x, y) => {
            if (x >= dx && x < dx + 16 && y >= dy && y < dy + 16)
                return x < dx + 3 ? [31, 88, 187, 255] : [101, 182, 246, 255];
            if (round && Math.hypot(x - 31.5, y - 31.5) > 29)
                return [0, 0, 0, 0];
            if ((x >= 17 && x < 23 || x >= 41 && x < 47) && y > 16 && y < 47)
                return paper;
            return round ? [196, 38, 64, 255] : [37, 183, 64, 255];
        });
        variants.push({source, dx, dy});
    }
}

// A neutral frame, an inner colored field, highlights, shadows and
// a status light. There is no external color hint.
const face = fixture(64, 64, (x, y) => {
    if (x < 2 || y > 60)
        return [9, 8, 7, 10];
    if (x < 8 || x > 55 || y < 8 || y > 55)
        return [225, 225, 225, 255];
    if (x > 44 && y > 44)
        return overlay;
    if (x < 16)
        return [26, 120, 194, 255];
    if (y < 20)
        return [118, 174, 218, 255];
    if (x > 24 && x < 39 && y < 47)
        return paper;
    return plate;
});
const profile = src => paintProfile({data: src.get_pixels(), row: src.rowstride,
    w: src.width, h: src.height, threshold: 133}, null);
check(profile(bare)?.exterior, 'unrelated artwork cannot activate the paint profile');
check(!profile(fixture(32, 32, () => gray)), 'neutrals have no chromatic family');
check(profile(face)?.swatches.length >= 5, 'separate stable fills');
check(profile(face)?.base.join() === plate.slice(0, 3).join(), 'inner paint detected');

// A single shifted hue in the edge of a fold is still part of the
// primary paint. A high-contrast, unrelated badge has its own identity.
const sheet = fixture(64, 64, (x, y) => {
    if (y < 9 && x < 12)
        return [71, 109, 255, 255];
    if (x > 52)
        return [85, 137, 255, 255];
    if (y > 52)
        return [16, 80, 231, 255];
    return x >= 30 && x < 35 && y > 15 ? paper : [59, 100, 252, 255];
});
const projected = decode(tint(sheet, {name: 'pink'})).get_pixels();
for (const [x, y] of [[5, 5], [60, 15], [16, 60], [16, 16]]) {
    const c = rgbAt(projected, x, y);
    check(c[0] > c[2] && c[2] > c[1], 'no old hue on folded layers');
}
const darkPanel = fixture(64, 64, (x, y) =>
    x > 12 && x < 48 && y > 26 && y < 31 ? [42, 175, 189, 255] : [77, 77, 77, 255]);
for (const dark of [false, true]) {
    const thin = decode(tint(darkPanel, {name: 'pink', dark})).get_pixels();
    const symbol = rgbAt(thin, 32, 28), surface = rgbAt(thin, 32, 6);
    check((symbol[1] - surface[1]) * (dark ? 1 : -1) > 130, 'thin strokes follow appearance');
    check((luminance(dark ? symbol : surface) + .05) / (luminance(dark ? surface : symbol) + .05) >= 5.5,
        'small mark maintains contrast');
}
// Equal amounts of white and colored paint. Moving the white from inside
// the symbol to a separate thin line changes which surface it must contrast.
const ground = [48, 56, 64, 255];
const panels = [false, true].map(exposed => fixture(64, 64, (x, y) => {
    if (x === 12 && y === 12)
        return [92, 153, 201, 255]; // 1/4 ground, 1/2 plate, 1/4 white
    if (x >= 12 && x < 52 && y >= 12 && y < 52) {
        if (x >= 17 && x < 47 && y >= 26 && y < 30)
            return exposed ? ground : paper;
        return plate;
    }
    if (exposed && x >= 2 && x < 62 && y >= 4 && y < 6)
        return paper;
    return ground;
}));
const dimensional = fixture(64, 64, (x, y) => {
    if (x < 12 || x >= 52 || y < 14 || y >= 50)
        return ground;
    return x < 32 ? [19, 86, 139, 255] : plate;
});
function luminance(c) {
    const linear = Array.from(c, v => v < 11 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4);
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}
const duet = fixture(64, 64, (x, y) => x >= 12 && x < 52 && y >= 12 && y < 52 ?
    [57, 220, 255, 255] : [17, 89, 212, 255]);
const two = decode(tint(duet, {name: 'pink'})).get_pixels();
check(contrast(rgbAt(two, 30, 30), rgbAt(two, 4, 4)) > 85 &&
    rgbAt(two, 30, 30)[0] > rgbAt(two, 30, 30)[2], 'bright related ink still legible');
// Two disconnected, equally bright paints, then the same paints on a
// panel. The narrow blended seam represents coverage, not a third hue.
const red = [235, 35, 35, 255], blue = [18, 80, 226, 255];
const pair = fixture(64, 64, (x, y) => {
    if (x < 8 || x >= 56 || y < 8 || y >= 56)
        return paper;
    if (x === 32)
        return [127, 58, 131, 255];
    return x < 32 ? red : blue;
});
const split = fixture(64, 64, (x, y) => {
    if (y < 8 || y >= 56 || x < 8 || x >= 56 || (x >= 24 && x < 40))
        return [0, 0, 0, 0];
    return x < 32 ? red : blue;
});
const smallPair = fixture(64, 64, (x, y) =>
    x >= 12 && x < 52 && y >= 26 && y < 34 ? (x < 32 ? red : blue) : ground);
for (const input of [split, pair, smallPair]) {
    for (const dark of [false, true]) {
        for (const name of Object.keys(palettes)) {
            const data = decode(tint(input, {name, dark})).get_pixels();
            const left = rgbAt(data, 15, 30), right = rgbAt(data, 45, 30);
            check(left.join() !== '235,35,35' && right.join() !== '18,80,226', 'both paints follow accent');
            const l = luminance(left), r = luminance(right);
            check((Math.max(l, r) + .05) / (Math.min(l, r) + .05) > 2.2,
                'similar luminance still gives distinct tones ' + name);
            if (input === split)
                check(data[3] === 0, 'open silhouette stays transparent');
            if (input === pair) {
                check(rgbAt(data, 5, 5).join() !== '255,255,255', 'duotone panel follows accent');
                check(rgbAt(data, 32, 30).every((v, k) => Math.abs(v - (left[k] + right[k]) / 2) < 3),
                    'dual paint edge interpolated');
            }
        }
    }
}
// Check both layers, not just the exterior. A small solid panel can
// belong to the symbol, and an occluded gradient has few exact repeats.
const overlap = fixture(64, 64, (x, y) => {
    if (x >= 10 && x < 54 && y >= 23 && y < 47)
        return [77, 85, 201, 255];
    return x >= 20 && x < 48 && y >= 17 && y < 23 ? [121, 185, 244, 255] : gray;
});
const shaded = fixture(64, 64, (x, y) => {
    if (y < 10 || y >= 54 || x < 8 || x >= 56)
        return gray;
    if (x < 14)
        return [40 + 2 * y, 130, 220, 255];
    return y < 34 ? [230, 98 - x, x, 255] : paper;
});
for (const [source, x, y] of [[overlap, 30, 19], [shaded, 11, 30]]) {
    const pink = decode(tint(source, {name: 'pink'})).get_pixels();
    const green = decode(tint(source, {name: 'green'})).get_pixels();
    for (const [u, v] of [[3, 3], [30, 26], [x, y]])
        check(rgbAt(pink, u, v)[0] > rgbAt(pink, u, v)[1] &&
            rgbAt(green, u, v)[1] > rgbAt(green, u, v)[0], 'both layers and field follow accent');
    check(contrast(rgbAt(pink, x, y), rgbAt(pink, 30, 26)) > 40, 'overlapping layers remain distinct');
}
const photo = fixture(64, 64, (x, y) => {
    const k = (x * 89 + y * 31 + x * y * 11) % 150;
    return [k + 60, k + 43, k + 106, 255];
});
check(!tint(photo, {name: 'pink'}), 'single hue with irregular texture is preserved');

check(Object.keys(palettes).length === 9, 'nine presets');
for (const [name, palette] of Object.entries(palettes)) {
    check(new Set(palette).size === 3, 'separate surface, ink and accent');
    for (const scheme of ['default', 'prefer-dark']) {
        const accent = readAccent({
            get_string: key => key === 'accent-color' ? name : scheme,
        });
        check(accent.name === name && accent.dark === (scheme === 'prefer-dark'), 'system settings');
        for (const [exposed, source] of panels.entries()) {
            const data = decode(tint(source, accent)).get_pixels();
            const bg = rgbAt(data, 2, 2), symbol = rgbAt(data, 20, 20);
            const a = luminance(bg), b = luminance(symbol);
            check((a < b) === (accent.dark || Boolean(exposed)), 'field follows white contact and appearance');
            check((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 3, 'panel and symbol contrast');
            check(1.05 / (b + .05) >= 3, 'white and symbol contrast');
            check(rgbAt(data, 20, exposed ? 4 : 28).join() === '255,255,255', 'white details preserved');
            check(rgbAt(data, 12, 12).every((v, k) =>
                Math.abs(v - (bg[k] + 2 * symbol[k] + 255) / 4) <= 3), 'three-paint edge coverage');
        }
        const relief = decode(tint(dimensional, accent)).get_pixels();
        const levels3 = [4, 20, 40].map(x => luminance(rgbAt(relief, x, 30)));
        check(levels3[0] + .04 < levels3[1] && levels3[1] + .07 < levels3[2], 'shaded symbol over dark field');
        const colored = decode(tint(face, accent)).get_pixels();
        const fill = rgbAt(colored, 21, 30);
        const brightness = c => c[0] * .21 + c[1] * .72 + c[2] * .07;
        check(brightness(rgbAt(colored, 12, 30)) + 12 < brightness(fill), 'recessed shadow');
        check(brightness(rgbAt(colored, 24, 12)) > brightness(fill) + 12, 'raised highlight');
        check(rgbAt(colored, 29, 30).join() === '255,255,255', 'white stays white');
        check(rgbAt(colored, 50, 50).join() === '255,85,85', 'preserve status marks');
        check(rgbAt(colored, 4, 15).join() !== '225,225,225', 'accented frame');
        check(colored[3] === 10 && contrast(fill, paper) > 72, 'coverage and white contrast');
        check(!tint(bare, accent), 'multicolor logo still protected');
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
            check(colors.size > 1, 'foreground remains distinct');
        }
        for (const {source, dx, dy} of variants) {
            const pixels = decode(tint(source, accent)).get_pixels();
            const center = rgbAt(pixels, dx + 9, dy + 9);
            const edge = rgbAt(pixels, dx + 1, dy + 9);
            const src = source.get_pixels();
            check(pixels.every((v, i) => i % 4 !== 3 || v === src[i]), 'layer transparency');
            if (dx === 24 && dy === 24) {
                check(center.join() === '101,182,246' && edge.join() === '31,88,187',
                    'enclosed multicolor artwork is protected');
            } else {
                check(center.join() !== '101,182,246' && edge.join() !== '31,88,187',
                    'peripheral accessory follows the accent at ' + dx + ',' + dy);
                check(contrast(center, edge) > 42, 'two accessory tones');
                check(contrast(rgbAt(pixels, 19, 32), rgbAt(pixels, 32, 32)) > 80,
                    'stroke and field remain distinct');
            }
        }
        const badgePixels = decode(tint(badge, accent)).get_pixels();
        const before = badge.get_pixels();
        const field = [palette[0] >> 16, (palette[0] >> 8) & 255, palette[0] & 255];
        check(badgePixels.every((v, i) => {
            const x = (i >> 2) % 80, y = Math.floor(i / 320);
            if (i % 4 === 3 || !before[i - i % 4 + 3] ||
                (x >= 20 && x < 60 && y >= 10 && y < 70))
                return before[i] === v;
            return field[i % 4] === v;
        }), 'grey field changed, isolated artwork and alpha preserved');
        const themed = decode(tint(tile, accent)).get_pixels();
        const surface = rgbAt(themed, 3, 3);
        check(surface.join() !== '33,150,243', 'saturated surface themed');
        check(rgbAt(themed, 24, 26).join() === surface.join(), 'counter follows surface');
        check(rgbAt(themed, 50, 50).join() === '255,85,85', 'badge remains red');
        check(rgbAt(themed, 14, 26).join() === '255,255,255' &&
            contrast(surface, paper) > 90, 'white ink readable');
        check(rgbAt(themed, 10, 30).every((v, k) =>
            Math.abs(v - (255 + surface[k]) / 2) < 3), 'colored fringe removed');
        const drawers = decode(tint(framed, accent)).get_pixels();
        check(contrast(rgbAt(drawers, 25, 16), rgbAt(drawers, 25, 24)) > 75,
            'light rim cannot erase a bright handle');
        const folds = decode(tint(folded, accent)).get_pixels();
        check(contrast(rgbAt(folds, 10, 30), rgbAt(folds, 50, 30)) > 55,
            'folds retain tonal separation');
        const shades = decode(tint(gradient, accent)).get_pixels();
        const levels = new Set();
        for (let i = 0; i < 128 * 4; i += 4)
            levels.add(shades.slice(i, i + 3).join());
        check(levels.size > 24, 'continuous gradient');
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
