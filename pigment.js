// SPDX-License-Identifier: GPL-2.0-or-later
// All evidence comes from the current image. A recurring color may belong
// to a panel inside a neutral frame, a glyph or the exterior surface.
const keyAt = (data, i) => data[i] << 16 | data[i + 1] << 8 | data[i + 2];
const rgb = c => [c >> 16, (c >> 8) & 255, c & 255];
const peak = c => Math.max(c[0], c[1], c[2]);
const minimum = c => Math.min(c[0], c[1], c[2]);
const spread = c => peak(c) - minimum(c);
const clamp = u => Math.max(0, Math.min(1, u));
const mix = (a, b, u) => [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
];
const difference = (a, b) => Math.max(Math.abs(a[0] - b[0]),
    Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const white = [255, 255, 255];
const level = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];

function hue(r, g, b, hi, d) {
    const h = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d;
    return ((h + 6) % 6) * 60;
}

function separation(a, b) {
    const angle = Math.abs(a - b);
    return Math.min(angle, 360 - angle);
}

const direction = c => hue(c[0], c[1], c[2], peak(c), spread(c));

// Locate a family before choosing a representative paint. Accumulate
// nearby hues across gradients and the red wraparound. Ignore greys.
function family(a) {
    const {data, w, h, row, threshold} = a;
    const bins = new Uint16Array(72);
    let visible = 0, colored = 0, perimeter = 0;
    for (let y = 0; y < h; y++) {
        for (let i = y * row; i < y * row + w * 4; i += 4) {
            if (data[i + 3] < threshold)
                continue;
            visible++;
            if (i === y * row || data[i - 1] < threshold)
                perimeter++;
            if (i === y * row + w * 4 - 4 || data[i + 7] < threshold)
                perimeter++;
            if (!y || data[i - row + 3] < threshold)
                perimeter++;
            if (y === h - 1 || data[i + row + 3] < threshold)
                perimeter++;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
            if (d < 40)
                continue;
            colored++;
            bins[Math.round(hue(r, g, b, hi, d) / 5) % 72]++;
        }
    }
    if (visible < 16 || colored < visible * .07)
        return null;
    let best = 0, center = 0;
    for (let i = 0; i < 72; i++) {
        let weight = 0;
        for (let j = -4; j <= 4; j++)
            weight += (5 - Math.abs(j)) * bins[(i + j + 72) % 72];
        if (weight > best) {
            center = i;
            best = weight;
        }
    }
    let primary = 0;
    for (let j = -4; j <= 4; j++)
        primary += bins[(center + j + 72) % 72];
    const other = colored - primary;
    if (primary < visible * .035)
        return null;
    const open = perimeter > 5.35 * Math.sqrt(visible);
    const multiple = other > primary * .40 || other > visible * .235;
    return {angle: center * 5, visible, fraction: primary / visible, other: other / visible,
        open, multiple, bins};
}

// A long antialiased boundary can be more frequent than a small emblem.
// Require an interior for each swatch. For continuously shaded artwork,
// also estimate a mode from local color bins, without quantizing the output.
function samples({data, w, h, row, threshold}, group, field) {
    const counts = new Map(), interiors = new Set();
    const bins = new Map();
    let best = null;
    for (let y = 0; y < h; y++) {
        const end = y * row + w * 4;
        for (let i = y * row; i < end;) {
            if (data[i + 3] < threshold) {
                i += 4;
                continue;
            }
            const k = keyAt(data, i), start = i;
            do {
                i += 4;
            } while (i < end && data[i + 3] >= threshold && keyAt(data, i) === k);
            const length = (i - start) / 4;
            counts.set(k, (counts.get(k) ?? 0) + length);
            // A two-pixel overlap with the previous row is a 2x2 interior.
            if (y && length > 1 && !interiors.has(k)) {
                let previous = false;
                for (let j = start - row; j < i - row; j += 4) {
                    const same = data[j + 3] >= threshold && keyAt(data, j) === k;
                    if (previous && same) {
                        interiors.add(k);
                        break;
                    }
                    previous = same;
                }
            }
            const r = data[start], g = data[start + 1], b = data[start + 2];
            const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
            if (d < 40 || separation(hue(r, g, b, hi, d), group.angle) > 20)
                continue;
            const index = k & 0xf0f0f0;
            let bin = bins.get(index);
            if (!bin) {
                bin = {n: 0, r: 0, g: 0, b: 0};
                bins.set(index, bin);
            }
            bin.n += length;
            bin.r += r * length;
            bin.g += g * length;
            bin.b += b * length;
            if (!best || bin.n > best.n)
                best = bin;
        }
    }
    const swatches = [];
    for (const k of interiors) {
        const area = counts.get(k) / group.visible;
        if (area >= .002)
            swatches.push({color: rgb(k), area});
    }
    swatches.sort((a, b) => b.area - a.area);
    const stable = swatches.slice(0, 10);
    const candidates = stable.filter(s =>
        spread(s.color) >= 40 && separation(direction(s.color), group.angle) <= 20);
    let base = candidates[0];
    // An uncovered strip of paint is more chromatic than the interior
    // behind a translucent overlay. Prefer it to a slightly larger shadow.
    if (base && base.area > group.fraction * .13) {
        for (const s of candidates) {
            if (s.area < candidates[0].area * .26)
                break;
            const exposed = field && difference(field, s.color) <= 4;
            if ((exposed || s.area >= candidates[0].area * .4) &&
                spread(s.color) > spread(base.color) * 1.05 &&
                separation(direction(s.color), group.angle) < 10)
                base = s;
        }
        return {swatches: stable, base: base.color};
    }
    if (!best || best.n < group.visible * .025)
        return null;
    return {swatches: stable, gradient: true,
        base: [best.r, best.g, best.b].map(v => Math.round(v / best.n))};
}

// Hue outliers include interpolated edges and shades. Require two distinct
// families with solid interiors before changing an exposed or framed mark.
function secondPaint({swatches, base}, group, field) {
    const a = direction(base);
    const colors = swatches.filter(s => spread(s.color) >= 40);
    const second = colors.find(s => separation(direction(s.color), a) > 24);
    if (!second)
        return null;
    const b = direction(second.color);
    let firstArea = 0, secondArea = 0;
    for (const {color, area} of colors) {
        const h = direction(color);
        const first = separation(a, h), next = separation(b, h);
        if (Math.min(first, next) > 20)
            return null;
        if (first < next)
            firstArea += area;
        else
            secondArea += area;
    }
    const small = Math.min(firstArea, secondArea), large = Math.max(firstArea, secondArea);
    if (small < Math.max(.015, large * .08) || small + large < (group.fraction + group.other) * .50)
        return null;
    // A small status light beside a larger neutral glyph is an accessory.
    // Two little colored bars on a detailed neutral illustration are, too.
    const neutrals = swatches.filter(s => spread(s.color) < 40 && s.area > small);
    // A broad exterior plate frames both paints. A narrow rim, in
    // contrast, can surround a colored panel with its own status light.
    const plate = neutrals.length === 1 && colors.length === 2 && field &&
        neutrals[0].area > large && difference(neutrals[0].color, field) <= 5;
    if (neutrals.length > 2 || (neutrals.length && small < large * .30 && !plate))
        return null;
    return second.color;
}

// A shaded layer can be visible only in narrow strips, with no repeated
// RGB value. Split the circular hue histogram at gaps between paints.
// Small holes inside a ramp are common where another layer covers it.
function shadedPair({bins, visible, fraction, other}, {swatches}, field) {
    if (field && spread(field) >= 40)
        return null;
    // Separate solid colors are stronger evidence than overlapping
    // hue ranges. Do not merge a third pigment into a shaded layer.
    const paints = swatches.filter(s => spread(s.color) >= 40);
    if (paints.filter(s => s.area >= .01).length > 2 ||
        paints.reduce((n, s) => n + s.area, 0) > (fraction + other) * .85)
        return null;
    const minCount = Math.max(2, visible * .001);
    const peaks = [];
    for (let i = 0; i < bins.length; i++) {
        if (bins[i] >= minCount)
            peaks.push(i);
    }
    const gaps = peaks.map((start, i) => ({
        start, width: start - (i ? peaks[i - 1] : peaks.at(-1) - bins.length),
    })).sort((x, y) => y.width - x.width);
    if (gaps.length < 2 || gaps[1].width < 9 || gaps[2]?.width > 9)
        return null;

    function band(start, end) {
        let count = 0, last = start;
        for (const i of peaks) {
            const at = i < start ? i + bins.length : i;
            if (at < end) {
                last = Math.max(last, at);
                count += bins[i];
            }
        }
        return {angle: (start + last) * 2.5 % 360, span: (last - start) * 5, count};
    }
    const [a, b] = [gaps[0].start, gaps[1].start].sort((x, y) => x - y);
    const bands = [band(a, b), band(b, a + bins.length)].sort((x, y) => y.count - x.count);
    const [main, side] = bands;
    if (paints.length > 2 && paints.some(({color}) =>
        bands.every(band => separation(direction(color), band.angle) > 22)))
        return null;
    if (side.count < Math.max(visible * .022, main.count * .12) ||
        bands.some(s => s.span > 90) || Math.max(main.span, side.span) < 15)
        return null;

    return bands;
}

export function paintProfile(a, field) {
    const group = family(a);
    if (!group)
        return null;
    const sample = samples(a, group, field);
    if (sample && group.other >= .015) {
        const duo = !sample.gradient && secondPaint(sample, group, field);
        if (duo)
            return {...sample, duo, field};
        const bands = shadedPair(group, sample, field);
        if (bands)
            return {...sample, bands, field};
    }
    if (group.fraction < .08 || group.fraction + group.other < .085)
        return null;
    if (group.open && group.other > .032)
        return {protect: true};
    if (group.multiple)
        return {exterior: true};
    if (!sample)
        return null;
    const {base, swatches} = sample;
    const whiteField = field && Math.min(...field) > 244 &&
        swatches.some(s => difference(s.color, field) <= 5 && s.area > .42);
    const outside = field && spread(field) > 38 &&
        separation(direction(field), group.angle) < 21;
    // Ambiguous artwork can still have a clear exterior surface.
    const chromatic = swatches.filter(s => spread(s.color) >= 40);
    const paleField = outside && Math.min(...field) > 160;
    if (paleField && group.other > .035 ||
        !outside && (group.other > .015 && group.fraction < .34 ||
            group.other > .05 && group.fraction < .48) ||
        spread(base) < 65 && group.fraction < .25 && chromatic.length > 1)
        return {exterior: true};
    const gradient = group.other < .006 && group.fraction > .58 &&
        (sample.gradient || (!outside && group.open && group.fraction > .9));
    const panel = !gradient && field && spread(field) <= 32 && level(field) < 144
        ? swatches.find(s => s.area > .40 && difference(s.color, field) <= 5) : null;
    return {base, swatches, whiteField, gradient, panel,
        coverage: panel ? flatPanel(a, panel, base, swatches) : null};
}

// On a dark neutral panel, separate the coverage of three paints (ground,
// symbol, white). Solve in the two most distinct channels of the symbol.
// The third channel and the swatch interiors guard against treating shadows,
// other pigments or texture as antialiasing. Only simple panels can flip.
function flatPanel({data, w, h, row, threshold}, panel, base, swatches) {
    const ground = panel.color;
    if (swatches.some(s => s !== panel && difference(s.color, base) > 5 && Math.min(...s.color) < 245))
        return null;
    const high = base.indexOf(Math.max(...base)), low = base.indexOf(Math.min(...base));
    const mid = 3 - high - low;
    const a = 255 - ground[high], b = 255 - base[high];
    const c = 255 - ground[low], d = 255 - base[low];
    const det = a * d - b * c;
    if (det < 5000)
        return null;
    function weights(p, i) {
        const x = 255 - p[i + high], y = 255 - p[i + low];
        const surface = (d * x - b * y) / det;
        const symbol = (a * y - c * x) / det;
        const error = 255 - p[i + mid] - surface * (255 - ground[mid]) - symbol * (255 - base[mid]);
        if (Math.abs(error) > 6 || surface < -.04 || symbol < -.04 || surface + symbol > 1.04)
            return null;
        return [clamp(surface), clamp(symbol)];
    }

    // Accumulate changes in coverage instead of counting white pixels.
    // A white cutout inside a colored shape does not touch the panel.
    const above = new Array(w);
    let edges = 0, whiteEdges = 0, artwork = 0, missed = 0;
    function edge(u, v) {
        if (!u || !v)
            return;
        const change = u[0] - v[0];
        if (Math.abs(change) < .04)
            return;
        edges += Math.abs(change);
        whiteEdges += Math.abs(change) * clamp(1 + (u[1] - v[1]) / change);
    }
    for (let y = 0; y < h; y++) {
        let left = null;
        for (let x = 0; x < w; x++) {
            const i = y * row + x * 4;
            const visible = data[i + 3] >= threshold;
            const current = visible ? weights(data, i) : null;
            if (visible && !current)
                missed++;
            else if (current)
                artwork += current[1];
            edge(current, left);
            edge(current, above[x]);
            above[x] = left = current;
        }
    }
    return edges > 4 && missed <= artwork * .03 ? {weights, whiteShare: whiteEdges / edges} : null;
}

function luminance(c) {
    const linear = c.map(v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4);
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}

// The color of an antialiased boundary lies between the two original
// fills. Interpolate their replacements at the same coverage. Otherwise
// thin outlines can retain the old hue, even with a correct interior.
function transitions(fills) {
    const pairs = [];
    for (let i = 0; i < fills.length; i++) {
        const a = fills[i];
        for (let j = i + 1; j < fills.length; j++) {
            const b = fills[j];
            const [r, g, blue] = b.color.map((v, k) => v - a.color[k]);
            const length = r * r + g * g + blue * blue;
            if (length >= 144)
                pairs.push({a, b, r, g, blue, length});
        }
    }
    return color => {
        let best = 14, match = null, fraction = 0;
        for (let i = 0; i < pairs.length; i++) {
            const {a, r, g, blue, length} = pairs[i];
            const dr = color[0] - a.color[0], dg = color[1] - a.color[1];
            const db = color[2] - a.color[2];
            const u = (dr * r + dg * g + db * blue) / length;
            if (u < 0 || u > 1)
                continue;
            const error = (dr - u * r) ** 2 + (dg - u * g) ** 2 + (db - u * blue) ** 2;
            if (error < best) {
                best = error;
                match = pairs[i];
                fraction = u;
            }
        }
        return match ? mix(match.a.out, match.b.out, fraction) : null;
    };
}

export function accentFace([, ink, main], dark) {
    // A little more chroma than the desktop swatch, with a luminance
    // ceiling for white strokes. Avoid pushing muted accents into neon.
    const lo = Math.min(...main), hi = Math.max(...main);
    const range = hi - lo, boost = clamp(range / 110);
    const floor = lo * (1 - .1 * boost);
    const ceiling = hi + .48 * (255 - hi) * boost;
    const power = 1 + .35 * boost * clamp(lo / 95);
    const target = range ? main.map(v =>
        Math.round(floor + (ceiling - floor) * ((v - lo) / range) ** power)) : main;
    let face = target;
    for (let i = 1; i <= 14 && luminance(face) > (dark ? .29 : .265); i++)
        face = mix(target, ink, .04 * i);
    return face;
}

// Choose the tone on an accent ramp by relative luminance. This keeps a
// bright yellow and a dim purple legible against both the panel and white.
function atLight(lower, upper, target) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 9; i++) {
        const t = (lo + hi) / 2;
        if (luminance(mix(lower, upper, t)) < target)
            lo = t;
        else
            hi = t;
    }
    return mix(lower, upper, (lo + hi) / 2);
}

// Increase chroma before choosing the tone. Muted accents stay muted.
function vivid(c) {
    const boost = .28 * clamp((spread(c) - 46) / 76);
    const y = level(c);
    return c.map(v => Math.max(0, Math.min(255, v + (v - y) * boost)));
}

// Keep the luminance of shaded detail relative to each paint. Paper,
// lettering and outlines retain their own tones.
function shadedMapper({bands, field}, palette, dark) {
    const [paper, ink] = palette;
    const face = accentFace(palette, dark);
    const backing = field && level(field) < 128 ? ink : paper;
    const rear = backing === ink ? mix(face, paper, .55) : mix(ink, face, .26);
    const [main, side] = bands;
    return c => {
        if (field && difference(c, field) <= 4)
            return backing;
        const chroma = spread(c);
        if (chroma < 28)
            return c;
        const h = direction(c);
        const primary = separation(h, main.angle) < separation(h, side.angle);
        const band = primary ? main : side;
        if (separation(h, band.angle) > band.span / 2 + 15)
            return c;
        const target = primary ? face : rear;
        const light = level(c);
        const shade = mix(target, light < 128 ? ink : white, Math.abs(light - 128) / 280);
        return mix([light, light, light], shade, clamp(chroma / 140));
    };
}

// Reserve contrast for the surrounding paper or dark backing. Assign two
// distinct tones even when the original paints have the same luminance.
function duoMapper({base, duo, swatches, field}, palette, dark) {
    const [paper, ink] = palette;
    const face = accentFace(palette, dark);
    const [low, high] = level(base) <= level(duo) ? [base, duo] : [duo, base];
    const nearBlack = swatches.some(s => spread(s.color) < 40 && level(s.color) < 105);
    const nearWhite = swatches.some(s => spread(s.color) < 40 && level(s.color) > 190);
    const shadow = nearBlack ? mix(ink, face, nearWhite ? .54 : 1) : ink;
    const shine = nearWhite ? mix(face, paper, nearBlack ? .32 : 0) : paper;
    const left = direction(low), right = direction(high);
    function map(c) {
        if (spread(c) < 32) {
            if (field && difference(field, c) < 4)
                return level(c) < 128 ? ink : paper;
            if (minimum(c) >= 245)
                return white;
            return level(c) < 128 ? mix(c, ink, .50) : mix(c, paper, .75);
        }
        const hue = direction(c);
        const dl = separation(hue, left), dr = separation(hue, right);
        if (Math.min(dl, dr) > 24)
            return c;
        const lower = dl < dr;
        const delta = level(c) - level(lower ? low : high);
        return mix(lower ? shadow : shine, delta < 0 ? [12, 9, 18] : white, clamp(Math.abs(delta) / 160));
    }
    const fills = swatches.map(({color}) => ({color, out: map(color)}));
    const interpolate = transitions(fills);
    return c => interpolate(c) ?? map(c);
}

function mapper({base, swatches, whiteField, gradient, high, panel, coverage}, palette, dark) {
    const [paper, ink] = palette;
    const top = base.indexOf(Math.max(...base)), low = base.indexOf(Math.min(...base));
    const mid = 3 - top - low;
    const angle = direction(base);
    function separate(c) {
        // Solve c = amount * base + highlight * white + shadow * black.
        const amount = (c[top] - c[low]) / (base[top] - base[low]);
        const highlight = (c[low] - base[low] * amount) / 255;
        const shadow = 1 - amount - highlight;
        const error = Math.abs(c[mid] - base[mid] * amount - 255 * highlight);
        return {amount, highlight, shadow, error};
    }
    function secondary({color, area}) {
        const {amount, highlight, shadow, error} = separate(color);
        const gap = separation(direction(color), angle);
        if (gradient || high)
            return false;
        // Closely related light ink can drift substantially in hue.
        if (area >= .09 && color[top] === Math.max(...color) &&
            Math.min(...color) > 75 && level(color) > level(base) + 30)
            return false;
        if (area < .11 && amount > .65 && highlight > .08 && shadow > .08 && error > 1.5)
            return true;
        if (gap > (area >= .09 ? 24 : 11))
            return true;
        // A tiny outlier among otherwise accurately modeled highlights
        // is more likely to be an independent mark than another shade.
        return area < .015 && error > 4 && gap > 2.5 && swatches.some(s => {
            if (s.area < .05 || difference(s.color, base) < 8)
                return false;
            const t = separate(s.color);
            return t.amount > .4 && t.error <= 2 && Math.abs(t.shadow) < .02;
        });
    }
    // Multiple small, strongly colored tabs of comparable size can form
    // a single legend. Protect the whole group even if one tab happens
    // to look like a highlight of the current theme.
    const marks = swatches.filter(s => spread(s.color) > 40 && secondary(s));
    const protectedFill = s => marks.includes(s) ||
        (s.area < .055 && spread(s.color) > 65 && difference(s.color, base) > 10 &&
        marks.filter(m => m.area > s.area * .4 && m.area < s.area * 2.5).length >= 2);

    let face = accentFace(palette, dark);
    // Separate a status light from a similar accent. With white ink
    // the field can only get darker. Otherwise choose the lighter side.
    const mark = marks.find(m => m.area > .035 && difference(face, m.color) < 110);
    if (mark) {
        const source = face;
        const target = swatches.some(s => Math.min(...s.color) > 245) ? ink : white;
        const reference = luminance(mark.color) + .05;
        for (let i = 1; i <= 12; i++) {
            const ratio = (luminance(face) + .05) / reference;
            if (ratio <= 1 / 1.46 || ratio >= 1.46)
                break;
            face = mix(source, target, .04 * i);
        }
    }
    if (high)
        face = mix(face, ink, .32);
    let surface;
    if (panel) {
        const light = !dark && coverage && coverage.whiteShare < .30;
        const low = vivid(ink), middle = vivid(face);
        const pivot = luminance(middle);
        const tone = target => target < pivot ? atLight(low, middle, target) : atLight(middle, paper, target);
        if (light) {
            surface = tone(.64);
            face = tone(.145);
        } else {
            // Shaded symbols need room for intermediate tones. A white
            // stripe instead needs the symbol to stay well below white.
            const shaded = !coverage && swatches.some(s => !protectedFill(s) &&
                spread(s.color) > 40 && s.area > .02 && level(s.color) < level(base) - 10);
            const bright = shaded && !swatches.some(s => Math.min(...s.color) > 228);
            surface = tone(shaded ? .035 : .058);
            if (!mark)
                face = tone(bright ? .43 : .29);
        }
    }
    const stroke = mix(ink, [10, 9, 14], .26);
    const edge = mix([39, 40, 50], ink, .16);
    const light = mix(white, paper, .73);
    const stops = [[0, [10, 9, 14]], [52, edge], [90, mix(edge, face, .19)],
        [146, mix(ink, face, .63)], [204, mix(face, ink, .19)],
        [225, mix(face, light, .74)], [240, light], [255, white]];
    function neutral(c) {
        const level = .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
        let j = 1;
        while (j < stops.length - 1 && level > stops[j][0])
            j++;
        const [start, a] = stops[j - 1], [end, b] = stops[j];
        return mix(a, b, clamp((level - start) / (end - start)));
    }
    const whiteInk = whiteField ? paper : white;
    const tonal = c => (2 * level(c) + peak(c)) / 3;
    const center = tonal(base);
    // A continuous gradient has no reliable flat anchor. Use a single
    // continuous transfer function to avoid contour bands at the point
    // where a dark shade becomes a light one. White ink stays white.
    if (gradient) {
        const pivot = Math.min(232, Math.max(30, center));
        return c => {
            const v = tonal(c);
            return v < pivot ? mix(stroke, face, v / pivot)
                : mix(face, white, (v - pivot) / (255 - pivot));
        };
    }
    function shade(c) {
        const {amount, highlight, shadow, error} = separate(c);
        const chroma = spread(c);
        if (chroma < 3)
            return neutral(c);
        if (amount > 0 && highlight >= -.025 && shadow >= -.025 && error <= 4) {
            // Highlights can be painted over a shadow. Keep both layers.
            const density = clamp(shadow / (1 - highlight));
            const under = mix(face, stroke, density < .01 ? 0 : density ** .60);
            return mix(under, whiteInk, highlight < .01 ? 0 : clamp(highlight) ** .74);
        }
        // Related paints need not lie exactly on the RGB line. Use a
        // monotone tone scale for shaded folds and continuous gradients.
        if (chroma < 32)
            return neutral(c);
        const gap = separation(direction(c), angle);
        if (!high && gap > 26 && !(c[top] === peak(c) &&
            minimum(c) > 75 && level(c) > level(base) + 30))
            return c;
        const v = tonal(c);
        return v < center ? mix(face, stroke, clamp((center - v) / center) ** .67)
            : mix(face, whiteInk, clamp((v - center) / (255 - center)) ** .84);
    }
    const fills = swatches.map(s => ({
        color: s.color,
        out: panel === s ? surface : high === s.color ? paper : protectedFill(s) ? s.color :
            Math.min(...s.color) >= 244 ? whiteInk : spread(s.color) < 32 ? neutral(s.color) : shade(s.color),
    }));
    // Two solid paints may collapse to nearly the same tone. Reuse the
    // light-ink mapping for a related or neutral stroke, including its
    // antialiased edges. An unrelated colored badge retains its own hue.
    if (!high && !panel && fills.length === 2 && swatches[0].area + swatches[1].area > .68 &&
        swatches[1].area > .035) {
        const [lo, hi] = level(fills[0].color) < level(fills[1].color) ? fills : [fills[1], fills[0]];
        const ratio = (a, b) => (luminance(b) + .05) / (luminance(a) + .05);
        const before = ratio(lo.color, hi.color);
        const after = ratio(lo.out, hi.out);
        if (base === lo.color && before > 2.2 && Math.max(after, 1 / after) < Math.min(1.9, before * .60) &&
            (spread(hi.color) < 32 || separation(direction(hi.color), angle) <= 32))
            return mapper({base, swatches, high: hi.color}, palette, dark);
    }
    const interpolate = transitions(fills);
    return c => {
        if (coverage) {
            const weights = coverage.weights(c, 0);
            if (weights) {
                const [background, symbol] = weights;
                const sum = Math.max(1, background + symbol);
                return surface.map((v, k) => Math.round(255 -
                    ((255 - v) * background + (255 - face[k]) * symbol) / sum));
            }
        }
        for (let i = 0; i < fills.length; i++) {
            if (difference(c, fills[i].color) <= 2)
                return fills[i].out;
        }
        const blended = interpolate(c);
        if (blended)
            return blended;
        // Do not leak color into an independently colored mark when
        // its edge is softened against white or a transparent contour.
        if (marks.length && spread(c) > 35) {
            const h = direction(c);
            if (marks.some(m => separation(direction(m.color), h) + 3 < separation(angle, h) &&
                separation(direction(m.color), h) < 4))
                return c;
        }
        return shade(c);
    };
}

// A strongly saturated accent can have very little headroom above its
// dark shades. If those shades swallowed the design, use the original
// tonal ordering along the accent ramp. Keep independent colors intact
// by declining the conversion when a second family is present.
function recoverTones(buf, data, profile, palette, dark, low, high) {
    const angle = direction(profile.base);
    if (profile.swatches.some(({color}) =>
        spread(color) > 40 && separation(angle, direction(color)) > 32))
        return null;
    const [paper, ink] = palette;
    const face = accentFace(palette, dark);
    const pivot = (level(face) - level(ink)) / (level(paper) - level(ink));
    const table = Array.from({length: 256}, (_, v) => {
        const position = .08 + .80 * clamp((v - low) / (high - low));
        return position < pivot ? mix(ink, face, position / pivot)
            : mix(face, paper, (position - pivot) / (1 - pivot));
    });
    const source = buf.get_pixels();
    const {width, height, rowstride} = buf;
    for (let y = 0; y < height; y++) {
        for (let i = y * rowstride; i < y * rowstride + 4 * width; i += 4) {
            if (source[i + 3])
                data.set(table[toneAt(source, i)], i);
        }
    }
    return data;
}

function toneAt(pixels, i) {
    return (54 * pixels[i] + 183 * pixels[i + 1] + 19 * pixels[i + 2]) >> 8;
}

// A bright glint or a stray dark pixel can hide an otherwise illegible
// result. Ignore only the outer 1% when estimating each tonal span.
function limits(levels, count) {
    let low = 0, high = 255;
    const tail = Math.floor(count * .01);
    for (let n = tail; n >= levels[low]; low++)
        n -= levels[low];
    for (let n = tail; n >= levels[high]; high--)
        n -= levels[high];
    return [low, high];
}

export function paintIcon(buf, profile, palette, dark, threshold = 128) {
    const makeMapper = profile.bands ? shadedMapper : profile.duo ? duoMapper : mapper;
    const transform = makeMapper(profile, palette, dark);
    const data = buf.get_pixels().slice();
    const {width, height, rowstride} = buf;
    const colors = new Map();
    const before = new Uint32Array(256), after = new Uint32Array(256);
    let visible = 0;
    // Solid paints form long horizontal runs. Reuse the mapped color and
    // count each run once without changing how edge coverage is measured.
    for (let y = 0; y < height; y++) {
        const end = y * rowstride + width * 4;
        for (let i = y * rowstride; i < end;) {
            if (!data[i + 3]) {
                i += 4;
                continue;
            }
            const key = keyAt(data, i);
            let out = colors.get(key);
            if (!out) {
                out = transform(rgb(key));
                if (colors.size < 4096)
                    colors.set(key, out);
            }
            const tone = toneAt(data, i);
            const r = out[0], g = out[1], b = out[2];
            let count = 0;
            do {
                if (data[i + 3] >= threshold)
                    count++;
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
                i += 4;
            } while (i < end && data[i + 3] &&
                keyAt(data, i) === key);
            before[tone] += count;
            after[toneAt(out, 0)] += count;
            visible += count;
        }
    }
    if (visible) {
        const [low, high] = limits(before, visible);
        const [outLow, outHigh] = limits(after, visible);
        if (high - low > 68 && outHigh - outLow < Math.min(64, (high - low) * .40))
            return recoverTones(buf, data, profile, palette, dark, low, high);
    }
    return data;
}

// Keep the surface close to the desktop palette. Thin glyphs need more
// separation than large solid fills, especially at dock and folder sizes.
export function strokeColors(palette, dark, fraction) {
    const [paper, ink] = palette;
    const face = vivid(accentFace(palette, dark));
    const fine = clamp((.15 - fraction) / .12);
    if (dark) {
        const surface = mix(ink, face, .26 - fine * .09);
        const mark = mix(paper, white, .13 + fine * .36);
        return {surface, mark, bevel: [12, 9, 18]};
    }
    const target = (luminance(paper) + .05) / (4.8 + 1.4 * fine) - .05;
    return {surface: paper, mark: atLight(vivid(ink), face, target), bevel: ink};
}
