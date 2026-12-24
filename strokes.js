// SPDX-License-Identifier: GPL-2.0-or-later
import {strokeColors} from './pigment.js';

const unpack = key => [key >> 16, key >> 8 & 255, key & 255];
const packed = (d, i) => d[i] << 16 | d[i + 1] << 8 | d[i + 2];
const spread = c => Math.max(...c) - Math.min(...c);
const clamp = t => Math.max(0, Math.min(1, t));
const mix = (a, b, t) => a.map((c, k) => Math.round(c + t * (b[k] - c)));

// A rim may be brighter than the symbol, but only at the outer edge.
// Trace to transparency on the actual silhouette, including padded icons.
function nearEdge({w, h, row, data, threshold}, i) {
    const x = (i % row) / 4, y = Math.floor(i / row);
    for (let d = 1; d <= Math.ceil(Math.min(w, h) * .13); d++) {
        if (x < d || x + d >= w || y < d || y + d >= h ||
            data[i - d * 4 + 3] < threshold || data[i + d * 4 + 3] < threshold ||
            data[i - d * row + 3] < threshold || data[i + d * row + 3] < threshold)
            return true;
    }
    return false;
}

// Resolve one sparse mark against its true ground. A muted stroke can
// have full coverage even if its most saturated channel is quite dim.
export function findStrokes(a, signature, field, palette, dark) {
    const {w, h, row, data, threshold} = a;
    const {count, flat, hues, other, paint} = signature;
    if (flat < .55 || count < 16 || hues > .26 || other > .012 ||
        Math.min(...paint) > 138 || spread(paint) > 56)
        return null;
    const colors = new Map();
    let peak = 0, ground;
    for (let y = 0; y < h; y++) {
        for (let i = y * row; i < y * row + 4 * w; i += 4) {
            if (data[i + 3] < threshold)
                continue;
            const key = packed(data, i);
            const n = (colors.get(key) ?? 0) + 1;
            colors.set(key, n);
            if (n > peak) {
                peak = n;
                ground = key;
            }
        }
    }
    const base = unpack(ground);
    if (peak < count * .55 || spread(base) > 38 || Math.max(...base) > 140)
        return null;
    const framed = !field || field.some((v, k) => Math.abs(v - base[k]) > 12);
    if (framed && peak < count * .72)
        return null;

    // The end of a thin line may be represented by just one pixel in a
    // small thumbnail. Verify the rest of the line before accepting it.
    let stroke, score = 0;
    for (const [key, n] of colors) {
        if (n < Math.floor(count * .0008))
            continue;
        const c = unpack(key);
        const r = c[0] - base[0], g = c[1] - base[1], b = c[2] - base[2];
        const support = .80 + .20 * Math.min(1, n / (count * .01));
        const gain = (r * r + g * g + b * b) * support;
        if (Math.max(r, g, b) > 44 && gain > score) {
            stroke = c;
            score = gain;
        }
    }
    // Preserve the existing treatment of high-contrast white-on-charcoal
    // designs. These do not suffer from faint colored stroke coverage.
    if (!stroke || (Math.min(...stroke) > 220 && Math.max(...base) < 108))
        return null;
    const axis = stroke.map((v, k) => v - base[k]);
    const reach = axis.reduce((s, x) => s + x * x, 0);
    const mean = (axis[0] + axis[1] + axis[2]) / 3;
    const chroma = axis.map(d => d - mean);
    const power = chroma.reduce((s, x) => s + x * x, 0);
    const depth = Math.max(32, ...base);
    // Classify a color once. Positive coverage follows the measured line
    // between paints. Negative values encode relief on the surface.
    function position(key, detail = false) {
        if (key === ground)
            return 0;
        const r = (key >> 16) - base[0], g = (key >> 8 & 255) - base[1], b = (key & 255) - base[2];
        const u = (r * axis[0] + g * axis[1] + b * axis[2]) / reach;
        const error = Math.max(Math.abs(r - u * axis[0]), Math.abs(g - u * axis[1]),
            Math.abs(b - u * axis[2]));
        if (u >= 0 && u <= 1.16 && error <= 7)
            return clamp(u);
        const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
        if (hi <= 2 && lo >= -depth * .32 && hi - lo <= 9)
            return Math.min(0, (r + g + b) / (3 * depth));
        // Subtract illumination shared by all channels. This second fit
        // only works for chromatic strokes, not greys or very muted ink.
        if (power > 2400) {
            const v = (r * chroma[0] + g * chroma[1] + b * chroma[2]) / power;
            const shade = (r + g + b) / 3 - mean * v;
            if (v > .025 && v < 1.15 && shade >= -depth * .36 && shade <= 52 &&
                Math.max(Math.abs(r - axis[0] * v - shade), Math.abs(g - axis[1] * v - shade),
                    Math.abs(b - axis[2] * v - shade)) < 11)
                return clamp(v);
            // After the thumbnail has passed, an edge may show through a
            // shaded layer of the same hue. Keep its chromatic projection
            // only when it explains most of the color difference.
            if (detail && v > .025) {
                const energy = ((r - g) ** 2 + (g - b) ** 2 + (b - r) ** 2) / 3;
                if (v * v * power > .55 * energy)
                    return clamp(v);
            }
        }
        if (u > 0 && u < 1 && error <= 16 && lo >= -depth * .32 &&
            r <= u * axis[0] + 9 && g <= u * axis[1] + 9 && b <= u * axis[2] + 9)
            return u;
        return null;
    }

    let mass = 0, uncertain = 0, rim = 0, open = 0, perimeter = 0;
    for (const [key, n] of colors) {
        const t = position(key);
        colors.set(key, t);
        if (t !== null && t > 0)
            mass += n * t;
    }
    if (mass < Math.max(3, count * .004) || mass > count * .15)
        return null;
    for (let y = 0; y < h; y++) {
        for (let i = y * row; i < y * row + 4 * w; i += 4) {
            if (data[i + 3] < threshold)
                continue;
            const sides = Number(i === y * row || data[i - 1] < threshold) +
                Number(i === y * row + 4 * w - 4 || data[i + 7] < threshold) +
                Number(!y || data[i - row + 3] < threshold) +
                Number(y === h - 1 || data[i + row + 3] < threshold);
            perimeter += sides;
            const key = packed(data, i);
            const t = colors.get(key);
            if (t !== null) {
                if (t > .3)
                    open += sides;
                continue;
            }
            const c = unpack(key);
            if (spread(c) <= 26 && Math.max(...c) < 176 && nearEdge(a, i))
                rim++;
            else if (++uncertain > Math.max(1, mass * .06))
                return null;
        }
    }
    // A very exposed silhouette is more likely to be the artwork itself.
    // Allow a one-pixel rim even when the thumbnail is very small.
    if (perimeter > 5.15 * Math.sqrt(count) || open > Math.max(2, perimeter * .045) ||
        rim > Math.max(perimeter * 1.2, count * (framed ? .31 : .21)))
        return null;
    const {surface, mark, bevel} = strokeColors(palette, dark, mass / count);
    return {position, surface, mark, bevel, base, ground, depth};
}

export function paintStrokes(buf, model, threshold) {
    const {position, surface, mark, bevel, base, depth} = model;
    const {width, height, rowstride} = buf;
    const bytes = buf.get_pixels().slice();
    const colors = new Map();
    for (let y = 0; y < height; y++) {
        for (let i = y * rowstride; i < y * rowstride + width * 4; i += 4) {
            if (!bytes[i + 3])
                continue;
            const key = packed(bytes, i);
            let color = key === model.ground ? surface : colors.get(key);
            if (!color) {
                const t = position(key, true);
                if (t === null) {
                    // A tiny independent highlight or badge can disappear
                    // when sampled. Only tint neutral relief in this branch.
                    const c = unpack(key);
                    if (spread(c) > 56 || Math.max(...c) > 192)
                        continue;
                    const delta = (c[0] + c[1] + c[2] - base[0] - base[1] - base[2]) / 3;
                    if (bytes[i + 3] < threshold && delta < 0)
                        continue;
                    const amount = delta > 0 ? Math.min(.58, delta / 194) : Math.min(.24, -delta / depth * .5);
                    color = mix(surface, delta > 0 ? mark : bevel, amount);
                    // A translucent cast shadow can share a color with
                    // opaque relief. Do not cache across the two cases.
                    bytes.set(color, i);
                    continue;
                }
                color = t < 0 ? mix(surface, bevel, -t * .62) : mix(surface, mark, t);
                if (colors.size < 1024)
                    colors.set(key, color);
            }
            bytes[i] = color[0];
            bytes[i + 1] = color[1];
            bytes[i + 2] = color[2];
        }
    }
    return bytes;
}
