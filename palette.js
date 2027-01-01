// SPDX-License-Identifier: GPL-2.0-or-later
import {findStrokes, paintStrokes} from './strokes.js';
import {accessory, paintLayers} from './layers.js';
import {accentFace, paintProfile, paintIcon} from './pigment.js';
import {findField} from './paper.js';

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
    let count = 0, saturated = 0, light = 0, dark = 0, peak = 0, colors = 0;
    const paint = [0, 0, 0];
    let abrupt = false, bright = 0, chroma = 0;
    const chromatic = new Uint16Array(256);
    function jump(i, j) {
        return data[j + 3] >= threshold && Math.max(Math.abs(data[i] - data[j]),
            Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2])) > 18;
    }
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
            if (n === 1)
                colors++;
            if (n > peak) {
                peak = n;
                paint[0] = r;
                paint[1] = g;
                paint[2] = b;
            }
            if (lo > 165)
                bright++;
            if (!abrupt) {
                // A continuous gradient may span several hue bins without
                // containing a separate logo color. Check both axes.
                abrupt = (i > y * row && jump(i, i - 4)) || (y > 0 && jump(i, i - row));
            }
            if (d >= 105) {
                chromatic[v]++;
                chroma++;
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
    let variations = 0;
    for (let i = 0; i < levels.length; i++) {
        if (levels[i] > count * .001)
            variations++;
    }
    // Two discrete paints can be relatively close in hue. A pair of
    // strong peaks with an empty interval is unlike a smooth color ramp.
    const split = hues.some((n, i) => n > count * .13 &&
        hues[(i + 3) % 36] > count * .13 &&
        hues[(i + 1) % 36] + hues[(i + 2) % 36] < Math.min(n, hues[(i + 3) % 36]) * .45);
    const smooth = !abrupt && saturated === count && local > count * .65;
    // Trim antialiased edges before measuring the tonal span of colored
    // strokes. The neutral field must not dominate these percentiles.
    let start = 0, end = 255;
    if (chroma > count * .12) {
        let tail = chroma * .16;
        while (tail > chromatic[start])
            tail -= chromatic[start++];
        tail = chroma * .16;
        while (tail > chromatic[end])
            tail -= chromatic[end--];
    }
    return {colors, variations, levels, count, paint, smooth, split, start, end, bright: bright / count, flat: peak / count,
        light: light / count, dark: dark / count, hues: saturated / count,
        other: (saturated - local) / count, secondary: (saturated - local) / Math.max(1, saturated)};
}

// Stable backgrounds and the desktop accent. Foreground colors are
// interpolated continuously, with their contrast set by the input image.
export const palettes = {
    blue:   [0xddeeff, 0x193e70, 0x3584e4],
    teal:   [0xd8f4f4, 0x103f47, 0x2190a4],
    green:  [0xdef5e2, 0x17482c, 0x3a944a],
    yellow: [0xffefbe, 0x553608, 0xc88800],
    orange: [0xffe7d4, 0x5a2c14, 0xed5b00],
    red:    [0xffe2e4, 0x5a192a, 0xe62d42],
    pink:   [0xffe4f0, 0x601938, 0xd56199],
    purple: [0xf3e2fc, 0x432059, 0x9141ac],
    slate:  [0xe6edf6, 0x2b3d55, 0x6f8396],
};

function mix(a, b, amount) {
    return a.map((channel, k) => Math.round(channel + (b[k] - channel) * amount));
}

function ramp(stops) {
    const table = new Uint8Array(768);
    let n = 1;
    for (let v = 0; v <= 255; v++) {
        while (v > stops[n][0])
            n++;
        const start = stops[n - 1][0], left = stops[n - 1][1], right = stops[n][1];
        const amount = (v - start) / (stops[n][0] - start);
        for (let k = 0; k < 3; k++)
            table[v * 3 + k] = Math.round(left[k] + (right[k] - left[k]) * amount);
    }
    return table;
}

// Different hues can have the same luminance. Try alternative RGB
// projections on the thumbnail before committing to a single palette.
function mapIndex(r, g, b, weights) {
    if (!weights)
        return (Math.min(r, g, b) + tone(r, g, b)) >> 1;
    const value = (weights[0] * r + weights[1] * g + weights[2] * b) >> 8;
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);
    return clamp(value, 0, 255 - (saturation >> 2));
}

// Compare prospective strokes against the original at two spatial scales.
// Penalize merged edges and reject mappings with poor local separation.
function lossFor(a, table, mode, budget = null) {
    const {w, h, row, data, threshold} = a;
    // Every visible neighbor is written earlier in this scan. No
    // invisible pixel is read, so projections can share the scratch space.
    const pix = budget?.pix ?? new Uint8Array(w * h);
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
        // The source contrast sum is invariant across projections. Once
        // accumulated loss cannot win, the remaining rows can only add to it.
        if (budget && budget.total && (lost + weak * .6) / budget.total + projectionPenalty >= budget.score)
            return Infinity;
    }
    if (budget)
        budget.total = total;
    return total ? (lost + weak * .6) / total : 0;
}

const projectionPenalty = .075;
const projections = [
    [54, 183, 19], [104, 110, 42], [180, 48, 28], [44, 64, 148],
    [128, 8, 120], [16, 160, 80], [216, 80, -40], [-32, 112, 176],
    [80, 216, -40], [160, -40, 136], [-32, 232, 56],
];

function smoothInterior({w, h, data, row, threshold}) {
    let tested = 0, smooth = 0;
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * row + x * 4;
            if (data[i + 3] < threshold)
                continue;
            for (const step of [4, row]) {
                if (data[i - step + 3] < threshold || data[i + step + 3] < threshold)
                    continue;
                tested++;
                let error = 0;
                for (let k = i; k < i + 3; k++)
                    error += Math.abs(data[k - step] - 2 * data[k] + data[k + step]);
                if (error < 13)
                    smooth++;
            }
        }
    }
    return tested > 32 && smooth > tested * .72;
}

// A shaded white tile can contain hundreds of slightly different greys.
// Estimate the symbol and the highlight separately. A narrow span near
// white must not expand into a wide band of saturated accent color.
function neutralRamp(s, field, palette, dark) {
    const {levels, count} = s;
    const top = tone(...field);
    if (top < 218 || s.hues || s.flat < .32 || s.bright < .5)
        return null;
    const darkEnd = Math.floor(top * .56), brightStart = top - 32;
    let low = 0, high = 0;
    for (let i = 0; i <= darkEnd; i++)
        low += levels[i];
    for (let i = brightStart; i <= 255; i++)
        high += levels[i];
    if (low < count * .05 || high < count * .49 || low + high < count * .84)
        return null;

    function quantile(start, target) {
        while (start < 255 && target > levels[start])
            target -= levels[start++];
        return start;
    }
    const foreground = quantile(0, low * .5);
    const surface = quantile(brightStart, high * .5);
    const shade = quantile(brightStart, high * .1);
    if (surface - shade < 5 || Math.abs(surface - top) > 12)
        return null;
    // Distinct, stable secondary fills (folds, bezels, outlines) are not
    // shading. Let the full contrast analysis handle those designs.
    let transition = 0;
    for (let i = shade + 1; i < surface; i++)
        transition += levels[i];
    if (transition < count * .10 || levels.some((n, v) => n > count * .018 &&
        Math.abs(foreground - v) > 13 && (v < brightStart || v > surface + 13)))
        return null;
    const [paper, ink] = palette;
    const face = accentFace(palette, dark);
    const white = [255, 255, 255];
    const base = dark ? mix(ink, face, .09) : paper;
    const symbol = dark ? mix(paper, white, .55) : mix(ink, face, .51);
    const shoulder = Math.max(1, foreground);
    const start = shoulder + Math.min(18, (shade - shoulder) * .18);
    const end = shade - Math.min(7, (shade - shoulder) * .08);
    const deepest = mix(symbol, dark ? white : ink, Math.min(1, foreground / 52));
    const table = ramp([[0, deepest], [shoulder, symbol],
        [start, mix(symbol, base, .055)], [end, mix(base, symbol, .018)],
        [surface, base], [255, base]]);
    return {table, mode: projections[0], pale: true};
}

export function choose(a, accent) {
    const s = signature(a);
    if (!s)
        return null;
    // A shaded illustration can have as many levels as a photograph.
    // Let a narrow, strongly saturated gradient through only if nearby
    // samples usually follow a smooth ramp. Do not infer it from hue alone.
    const detailed = !s.smooth && (s.variations > 115 || s.colors > 240) && s.flat < .20 &&
        !(s.hues > .58 && s.secondary < .01 && s.colors < 180 &&
            s.end - s.start < 96 && smoothInterior(a));
    if (detailed && (s.colors > 240 || s.flat < .10))
        return null;
    const [paper, ink, main] = palettes[accent.name].map(v => [v >> 16, v >> 8 & 255, v & 255]);
    const field = findField(a);
    const white = [255, 255, 255];
    const black = [22, 21, 30];
    const strong = mix(ink, main, clamp(.69 - s.light * .15 - s.flat * .11, .46, .66));
    const deep = mix(ink, black, .25);
    const soft = mix(main, paper, .41);
    const background = accent.dark ? ink : paper;
    const mark = accent.dark ? mix(paper, white, .36) : strong;
    const palette = [paper, ink, main];
    if (detailed) {
        // Fine neutral outlines can push an otherwise simple pair of
        // gradients past the detail limit. Require both distinct bands.
        const profile = paintProfile(a, field);
        return profile?.bands ? {profile, palette, dark: accent.dark} : null;
    }
    const strokes = findStrokes(a, s, field, palette, accent.dark);
    if (strokes)
        return {strokes};
    if (field && !s.hues) {
        const neutral = neutralRamp(s, field, palette, accent.dark);
        if (neutral)
            return neutral;
    }
    if (s.flat > .45 && s.light > .055 && s.other > .015 && s.other < .20) {
        const layers = accessory(a, field, accentFace(palette, accent.dark), white,
            mix(main, paper, .74), ink);
        if (layers)
            return layers;
    }
    // A few colored strokes on a dark panel need enough contrast even
    // when a bright bezel is the first thing every exterior ray hits.
    if ((s.dark > .52 || (s.flat > .62 && field && tone(...field) < 104)) &&
        s.hues > .005 && s.hues < .12 && s.other < .003 && tone(...s.paint) < 104)
        return {ground: tone(...s.paint), paper: mix(deep, ink, .52), mark: mix(main, paper, .68)};
    // Small colored details in exposed, multi-tone artwork are often
    // part of the subject. Without a field there is no safe layer to tint.
    if (!field && s.hues < .06 && s.dark > .08 && s.bright > .06 && s.hues > .008)
        return null;
    function exterior() {
        const mixed = s.flat > .30 && s.bright > .32 && s.hues > .06 && s.other > .015;
        // A decorative band can obscure one side of a neutral surface.
        // Confirm this weaker hypothesis with full-resolution connectivity.
        const candidate = field ?? (mixed ? findField(a, .58) : null);
        const lettering = mixed && candidate && Math.min(...candidate) >= 188 &&
            Math.max(...candidate) - Math.min(...candidate) <= 15;
        if (!field && !lettering)
            return null;
        return {field: candidate, paper, ink, solid: mix(ink, main, accent.dark ? .25 : .52),
            partial: !field, lettering, night: accent.dark};
    }
    if (!s.smooth && s.hues > .07) {
        const profile = paintProfile(a, field);
        if (profile?.protect)
            return null;
        if (profile?.exterior)
            return exterior();
        if (profile)
            return {profile, palette, dark: accent.dark};
    }
    if (!s.smooth && (s.split || s.other > .021 || (s.other > .009 && s.secondary > .050) ||
        s.colors > 94 || (s.colors > 65 && s.hues < .20 && s.light > .02))) {
        return exterior();
    }
    if (s.colors === 1 && s.variations <= 3)
        return {table: ramp([[0, mark], [255, mark]]), mode: projections[0], uniform: s.paint};

    // With dark strokes over a single hue, treat the lighter paint as
    // the field even if the strokes occupy only a few percent.
    if (field && s.dark > .04 && s.hues + s.dark > .91 && s.light < .01 &&
        tone(...field) > 100 && Math.max(...field) - Math.min(...field) > 70) {
        const top = tone(...field);
        const table = ramp([[0, accent.dark ? white : deep], [top * .26, mark],
            [top * .67, mix(mark, background, .62)], [top, background], [255, background]]);
        if (lossFor(a, table, projections[0]) < .3)
            return {table, mode: projections[0]};
    }

    // A dark field with a white symbol needs no inversion. Keep the
    // symbol bright and put the accent in the body of the icon.
    if (s.hues < .02 && field && tone(...field) < 100 &&
        s.dark > .24 && s.bright > .015) {
        const base = Math.max(1, tone(...field));
        const table = ramp([[0, deep], [base, mix(ink, main, .19)],
            [base + (255 - base) * .52, mix(main, paper, .24)], [244, white], [255, white]]);
        return {table, mode: projections[0]};
    }

    // On a charcoal base with bright colored ink and white details, use
    // saturation as the coverage of the ink. Neutral highlights remain white.
    if (field && tone(...field) < 100 && s.flat > .55 &&
        s.hues > .12 && s.other < .004 && s.variations < 78 &&
        Math.max(...field) - Math.min(...field) < 12)
        return {ground: tone(...field), paper: background,
            mark: accent.dark && s.light > .02 ? mix(main, paper, .22) : mark};

    const stops = [[0, deep], [67, strong], [136, main], [184, soft],
        [235, paper], [255, white]];
    const surface = field ?? (s.flat > .42 ? s.paint : null);
    if (surface) {
        const level = tone(...surface);
        if (level > 196) {
            const top = Math.min(249, level);
            // Keep the same light surface across white and grey plates.
            // Vary the foreground curve to preserve light and dark details.
            const highlight = level >= 236 ? background : accent.dark ? deep : white;
            if (s.end - s.start > 25 && s.end < top - 28 && s.start > 18 &&
                s.hues + s.light > .93 && s.light > .45) {
                // A folded or shaded symbol on a bright field needs more
                // separation between its own tones than a plain silhouette.
                const low = accent.dark ? paper : ink;
                const high = accent.dark ? mix(main, paper, .14) : mix(main, paper, .19);
                const table = ramp([[0, accent.dark ? white : deep], [s.start, low],
                    [s.end, high], [top, background], [255, highlight]]);
                if (lossFor(a, table, projections[0]) < .25)
                    return {table, mode: projections[0]};
            }
            if (accent.dark) {
                stops.splice(0, stops.length, [0, white], [top * .38, paper],
                    [top * .68, mix(main, paper, .34)], [top * .89, main],
                    [top, ink], [255, highlight]);
            } else {
                stops.splice(0, stops.length, [0, deep], [top * .40, strong],
                    [top * .70, mix(strong, main, .73)], [top * .89, mix(main, soft, .61)],
                    [top, paper], [255, highlight]);
            }
        } else if (level < 92 && Math.max(...surface) - Math.min(...surface) < 36) {
            const center = Math.max(1, level);
            stops.splice(0, stops.length, [0, deep], [center, mix(ink, main, .26)],
                [center + (255 - center) * .35, main], [205, soft], [255, white]);
        }
    }
    const result = chooseRamp(a, ramp(stops));
    if (result && surface && tone(...surface) > 196)
        result.pale = true;
    return result;
}

function chooseRamp(a, table) {
    // A candidate must beat both the best score and the rejection limit.
    const budget = {total: 0, score: .32, pix: new Uint8Array(a.w * a.h)};
    let mode;
    for (const weights of projections) {
        const penalty = weights === projections[0] ? 0 : projectionPenalty;
        const loss = lossFor(a, table, weights, budget) + penalty;
        if (loss < budget.score) {
            budget.score = loss;
            mode = weights;
        }
        // Every other projection has a nonnegative loss plus this penalty.
        if (budget.score <= projectionPenalty)
            break;
    }
    return mode ? {table, mode} : null;
}

// Translucent black at the outside of a pale surface is usually a cast
// shadow. A translucent edge beside opaque dark ink belongs to that ink.
function touchesInk(data, x, y, w, h, row, threshold) {
    const at = y * row + 4 * x;
    const value = tone(data[at], data[at + 1], data[at + 2]);
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
            const i = v * row + u * 4;
            if (data[i + 3] >= threshold && Math.abs(tone(data[i], data[i + 1], data[i + 2]) - value) < 32)
                return true;
        }
    }
    return false;
}

// Use the original coverage for each pixel, including transparent edges.
export function grade(buf, {strokes, table, mode, ground, paper, mark, layers, profile, palette, dark, pale, uniform},
    threshold = 128) {
    if (strokes)
        return paintStrokes(buf, strokes, threshold);
    if (profile)
        return paintIcon(buf, profile, palette, dark, threshold);
    if (layers)
        return paintLayers(buf, layers);
    const data = buf.get_pixels();
    const bytes = data.slice();
    const {width, height, rowstride} = buf;
    let last = -1, mapped = 0;
    for (let y = 0; y < height; y++) {
        for (let i = y * rowstride; i < y * rowstride + width * 4; i += 4) {
            if (!bytes[i + 3])
                continue;
            // Fine stripes can disappear completely at thumbnail resolution.
            if (uniform && bytes[i + 3] >= threshold && Math.max(Math.abs(bytes[i] - uniform[0]),
                Math.abs(bytes[i + 1] - uniform[1]), Math.abs(bytes[i + 2] - uniform[2])) > 24)
                return null;
            if (pale && bytes[i + 3] < threshold && Math.max(bytes[i], bytes[i + 1], bytes[i + 2]) < 96 &&
                !touchesInk(data, (i - y * rowstride) / 4, y, width, height, rowstride, threshold))
                continue;
            if (ground !== undefined) {
                const hi = Math.max(bytes[i], bytes[i + 1], bytes[i + 2]);
                const lo = Math.min(bytes[i], bytes[i + 1], bytes[i + 2]);
                const white = clamp((lo - ground) / (255 - ground), 0, 1);
                const coverage = Math.min(1 - white, (hi - lo) / 226);
                for (let k = 0; k < 3; k++)
                    bytes[i + k] = Math.round(paper[k] * (1 - white - coverage) +
                        255 * white + mark[k] * coverage);
                continue;
            }
            const key = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2];
            if (key !== last) {
                last = key;
                mapped = 3 * mapIndex(bytes[i], bytes[i + 1], bytes[i + 2], mode);
            }
            bytes[i] = table[mapped];
            bytes[i + 1] = table[mapped + 1];
            bytes[i + 2] = table[mapped + 2];
        }
    }
    return bytes;
}
