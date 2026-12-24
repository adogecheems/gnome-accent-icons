// SPDX-License-Identifier: GPL-2.0-or-later
// Gather a compact color signature, independent of icon names or sizes.
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const tone = (r, g, b) => (54 * r + 183 * g + 19 * b) >> 8;

// Estimate the base tone from recurring colors, independent of where the
// pixels are located. Ignore transparent padding and faint shadows.
function signature(a) {
    const {data, row, w, h, threshold} = a;
    const bins = new Uint16Array(4096);
    const levels = new Uint16Array(256);
    const hues = new Uint16Array(36);
    let count = 0, saturated = 0, light = 0, dark = 0, peak = 0, mid = 128, chroma = 0;
    for (let y = 0; y < h; y++) {
        for (let i = y * row; i < y * row + w * 4; i += 4) {
            if (data[i + 3] < threshold)
                continue;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
            const d = hi - lo, v = tone(r, g, b);
            count++;
            levels[v]++;
            const n = ++bins[(r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)];
            if (n > peak) {
                peak = n;
                mid = v;
                chroma = d;
            }
            if (d > 40) {
                const hue = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d;
                hues[(Math.round(hue * 6) + 36) % 36]++;
                saturated++;
            }
            if (lo > 225)
                light++;
            if (hi < 68)
                dark++;
        }
    }
    if (!count)
        return null;
    let local = 0;
    for (let i = 0; i < hues.length; i++)
        local = Math.max(local, hues[i] + hues[(i + 1) % 36] + hues[(i + 2) % 36] + hues[(i + 3) % 36]);
    const colors = bins.filter(n => n > 0).length;
    const variations = levels.filter(n => n > count * .001).length;
    return {colors, variations, mid, flat: peak / count, chroma,
        light: light / count, dark: dark / count, hues: saturated / count,
        other: (saturated - local) / count, secondary: (saturated - local) / Math.max(1, saturated)};
}

// Fixed swatches, from ink through the GNOME accent to paper and white.
// Neither the theme nor the source artwork contributes new base colors.
export const palettes = {
    blue:   [0x102752, 0x16468f, 0x2063c7, 0x3584e4, 0x78b6ff, 0xbfdeff, 0xeaf4ff, 0xffffff],
    teal:   [0x093439, 0x09545e, 0x09737e, 0x2190a4, 0x53c5cb, 0xa4e6e7, 0xe0f8f8, 0xffffff],
    green:  [0x103921, 0x145831, 0x21783e, 0x3a944a, 0x70c87c, 0xb2e9b4, 0xe6f8e8, 0xffffff],
    yellow: [0x482b00, 0x724400, 0x995e00, 0xc88800, 0xf1b929, 0xffdf83, 0xfff5d3, 0xffffff],
    orange: [0x502000, 0x813400, 0xb44600, 0xed5b00, 0xff9952, 0xffcca3, 0xffeedf, 0xffffff],
    red:    [0x510e21, 0x83122b, 0xb51c34, 0xe62d42, 0xff8088, 0xffbfc3, 0xffebec, 0xffffff],
    pink:   [0x531333, 0x891849, 0xb82467, 0xd56199, 0xf39ec3, 0xffc1dc, 0xfff1f7, 0xffffff],
    purple: [0x35144e, 0x542078, 0x742b95, 0x9141ac, 0xc380de, 0xe6bcf5, 0xf8edff, 0xffffff],
    slate:  [0x1c2837, 0x33485f, 0x506880, 0x6f8396, 0x9eb2c8, 0xccd9e6, 0xeff4fa, 0xffffff],
};

function swatches(accent) {
    return palettes[accent.name].map(v => [v >> 16, v >> 8 & 255, v & 255]);
}

function buildRamp(accent, s) {
    const t = swatches(accent);
    // An isolated bright glyph on a flat plate can exchange foreground
    // and background. Preserve the plate on detailed artwork and gradients.
    const simple = s.flat > .35 && s.mid < 185 && s.light > .089 &&
        s.light < .48 && s.other < .004 && s.colors < 55 &&
        (s.hues + s.light > .94 || s.dark + s.light > .87);
    const fine = s.flat > .64 && s.mid < 92 && s.hues > .005 && s.hues < .1 &&
        s.light < .02 && s.variations < 30;
    const reverse = simple || fine;
    const pale = s.mid > 192 && s.chroma < 48;
    const dark = s.mid < 92 && s.chroma < 48;
    const center = clamp(s.mid, 24, 238);
    // A mid-grey plate often surrounds white paper. Reserve pure white
    // for that paper instead of washing out both sides of the boundary.
    const control = pale ? (s.mid < 220 ? 208 : 237)
        : dark ? 48 : clamp(130 + (s.mid - 128) * .36, 115, 145);
    // Light and dark variants share swatches. For simple white marks,
    // choose a two-tone pair. Preserve intermediate detail on busy icons.
    const stops = reverse
        ? (accent.dark ? [1, 1, 1, 1, 4, 5, 6, 6] : [6, 6, 6, 6, 3, 3, 2, 2])
        : [0, 1, 2, 3, 4, 5, 6, 7];
    const table = new Uint8Array(768);
    if (s.flat > .99 && s.variations === 1) {
        // A single solid glyph needs contrast even without a background.
        for (let i = 0; i < 256; i++)
            table.set(t[accent.dark ? 4 : 2], 3 * i);
        return {table};
    }
    for (let i = 0; i < 256; i++) {
        let v = i < center ? i * control / center
            : control + (i - center) * (255 - control) / (255 - center);
        if (reverse)
            v = 96 + (i - center) * 159 / Math.max(1, 255 - center) * (fine ? 2.15 : 1);
        else if (pale && i < center)
            v = control * (1 - Math.pow((center - i) / center, .68));
        const level = v < 31 ? 0 : v < 68 ? 1 : v < 104 ? 2 : v < 151 ? 3
            : v < 185 ? 4 : v < 218 ? 5 : v < 248 ? 6 : 7;
        table.set(t[stops[level]], i * 3);
    }
    if (simple && s.hues > .35) {
        // A white glyph on saturated paint has bright values on all
        // channels. Using the weakest channel keeps shaded paint uniform.
        for (let i = 0; i < 256; i++)
            table.set(t[accent.dark ? (i < 175 ? 1 : 6) : (i < 175 ? 6 : 2)], i * 3);
        return {table, whiteGlyph: true};
    }
    return {table};
}

// Different hues can have the same luminance. Try alternative RGB
// projections on the thumbnail before committing to a single palette.
function mapIndex(r, g, b, weights) {
    if (!weights)
        return Math.min(r, g, b);
    const value = (weights[0] * r + weights[1] * g + weights[2] * b) >> 8;
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);
    return clamp(value, 0, 255 - (saturation >> 2));
}

// Compare prospective strokes against the original at two spatial scales.
// Penalize merged edges and reject mappings with poor local separation.
function lossFor(a, table, mode) {
    const {w, h, row, data, threshold} = a;
    const pix = new Uint8Array(w * h);
    let total = 0, lost = 0, weak = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * row + x * 4, p = y * w + x;
            if (data[i + 3] < threshold)
                continue;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const k = 3 * mapIndex(r, g, b, mode);
            const level = tone(table[k], table[k + 1], table[k + 2]);
            pix[p] = level;
            for (let d = 1; d <= 2; d++) {
                for (let side = 0; side < 2; side++) {
                    if ((side ? y : x) < d)
                        continue;
                    const j = i - d * (side ? row : 4);
                    if (data[j + 3] < threshold)
                        continue;
                    const contrast = Math.max(Math.abs(r - data[j]), Math.abs(g - data[j + 1]),
                        Math.abs(b - data[j + 2]));
                    if (contrast < 34)
                        continue;
                    const result = Math.abs(level - pix[p - d * (side ? w : 1)]);
                    total += contrast;
                    if (result < contrast * .24)
                        lost += contrast;
                    weak += Math.max(0, contrast * .55 - result);
                }
            }
        }
    }
    return total ? (lost + weak * .6) / total : 0;
}

const projections = [
    [54, 183, 19], [104, 110, 42], [180, 48, 28], [44, 64, 148],
    [128, 8, 120], [16, 160, 80], [216, 80, -40], [-32, 112, 176],
    [80, 216, -40], [160, -40, 136], [-32, 232, 56],
];

export function choose(a, accent) {
    const s = signature(a);
    // Detailed photographs have many tones without a stable base color.
    if (!s || (s.variations > 115 || s.colors > 240) && s.flat < .20)
        return null;
    // Color is part of the identity of multicolor marks. Only allow a
    // near-neutral, continuous background to change on these icons.
    if (s.other > .025 || (s.other > .009 && s.secondary > .085) ||
        s.colors > 94 || (s.colors > 65 && s.hues < .20 && s.light > .02))
        return {paper: swatches(accent)[6]};
    const {table, whiteGlyph} = buildRamp(accent, s);
    if (whiteGlyph)
        return {table, mode: null};
    if (s.hues > .84 && s.light < .045 && s.other < .004) {
        // Tonal logos need mid-tone contrast against the desktop.
        for (let i = 0; i < 256; i++) {
            const swatch = i < 48 ? 0 : i < 95 ? 1 : i < 146 ? 2 :
                i < 185 ? 3 : i < 220 ? 4 : 5;
            const v = palettes[accent.name][swatch];
            table.set([v >> 16, (v >> 8) & 255, v & 255], 3 * i);
        }
    }
    return chooseRamp(a, table);
}

function chooseRamp(a, table) {
    let score = Infinity, mode;
    for (const weights of projections) {
        const penalty = weights === projections[0] ? 0 : .075;
        const loss = lossFor(a, table, weights) + penalty;
        if (loss < score) {
            score = loss;
            mode = weights;
        }
        if (score < .04)
            break;
    }
    return score < .32 ? {table, mode} : null;
}

// Solid areas use only palette entries. Interpolate coverage on the thin
// antialiased edges between two distinct levels, never with the old RGB.
export function grade(buf, {table, mode}) {
    const bytes = buf.get_pixels().slice();
    const {width, height, rowstride} = buf;
    const indices = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * rowstride + x * 4;
            indices[y * width + x] = mapIndex(bytes[i], bytes[i + 1], bytes[i + 2], mode);
        }
    }
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * rowstride + x * 4, j = y * width + x;
            if (!bytes[i + 3])
                continue;
            const v = indices[j];
            let lo = v, hi = v;
            if (x > 0 && x + 1 < width && bytes[i - 1] > 80 && bytes[i + 7] > 80) {
                lo = Math.min(v, indices[j - 1], indices[j + 1]);
                hi = Math.max(v, indices[j - 1], indices[j + 1]);
            }
            if (y > 0 && y + 1 < height && bytes[i - rowstride + 3] > 80 && bytes[i + rowstride + 3] > 80) {
                const a = indices[j - width], b = indices[j + width];
                if (Math.abs(a - b) > hi - lo) {
                    lo = Math.min(v, a, b);
                    hi = Math.max(v, a, b);
                }
            }
            const edge = hi - lo >= 40 && v > lo + 2 && v < hi - 2;
            const f = edge ? (v - lo) / (hi - lo) : 0;
            for (let c = 0; c < 3; c++) {
                bytes[i + c] = edge
                    ? Math.round((1 - f) * table[3 * lo + c] + f * table[3 * hi + c])
                    : table[3 * v + c];
            }
        }
    }
    return bytes;
}
