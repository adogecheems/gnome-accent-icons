// SPDX-License-Identifier: GPL-2.0-or-later
// Sample the first visible pixels from each direction. Interior cutouts
// and white lettering cannot supply seeds for the exterior background.
export function findField({data, row, w, h, threshold}, agreement = .68) {
    const edge = [], inset = [];
    function ray(i, step, length) {
        for (let j = 0; j < length; j++, i += step) {
            if (data[i + 3] < threshold)
                continue;
            const depth = Math.max(2, Math.round(length * .04));
            let side = i;
            for (let d = 1; d <= depth && j + d < length && data[i + step + 3] >= threshold; d++) {
                i += step;
                if (d === 1)
                    side = i;
            }
            edge.push(side);
            inset.push(i);
            break;
        }
    }
    for (let y = 0; y < h; y++) {
        ray(y * row, 4, w);
        ray(y * row + 4 * (w - 1), -4, w);
    }
    for (let x = 0; x < w; x++) {
        ray(x * 4, row, h);
        ray(x * 4 + (h - 1) * row, -row, h);
    }
    if (edge.length < 12)
        return null;
    // A narrow highlight can obscure the underlying paint. Look just
    // inside it, but require agreement across most sides of the icon.
    // Reuse a single 256-bin histogram for the channel medians. The
    // upper middle sample is the same one selected by sorting the bytes.
    const bins = new Uint32Array(256);
    function median(samples, channel) {
        bins.fill(0);
        for (let j = 0; j < samples.length; j++)
            bins[data[samples[j] + channel]]++;
        let i = 0, rank = samples.length >> 1;
        while (rank >= bins[i])
            rank -= bins[i++];
        return i;
    }
    for (const samples of [edge, inset]) {
        const rgb = [median(samples, 0), median(samples, 1), median(samples, 2)];
        const near = samples.filter(i => distance(data, i, rgb) <= 12);
        if (near.length >= samples.length * agreement)
            return [median(near, 0), median(near, 1), median(near, 2)];
    }
    return null;
}

function distance(data, i, rgb) {
    return Math.max(Math.abs(data[i] - rgb[0]), Math.abs(data[i + 1] - rgb[1]),
        Math.abs(data[i + 2] - rgb[2]));
}

// Follow only continuous paint from the outside. No hue, name,
// geometry or position is assumed for the artwork inside the field.
export function tintPaper(image, {field, paper, ink, solid, partial, lettering, night}, threshold = 128) {
    // A neutral or highly saturated field is equally eligible. A dark
    // outline on a transparent logo is not evidence for a background.
    if (!field || Math.max(...field) < 22)
        return null;
    const dark = Math.max(...field) <= 94;
    const {width: w, height: h, rowstride: row} = image;
    const data = image.get_pixels();
    const queue = new Uint32Array(w * h);
    const seen = new Uint8Array(w * h);
    let count = 0, visible = 0, edges = 0, matching = 0;
    // Most RGBA images are tightly packed. Only subimages and padded
    // rows need a row lookup for every queue entry.
    const pad = row - 4 * w;
    const index = pad === 0 ? p => 4 * p : p => 4 * p + Math.floor(p / w) * pad;
    const rays = [0, 0, 0, 0], hits = [0, 0, 0, 0];
    function seed(p, step, length, side) {
        for (let j = 0; j < length; j++, p += step) {
            const i = index(p);
            if (data[i + 3] < threshold)
                continue;
            edges++;
            rays[side]++;
            const limit = Math.min(length - j, Math.ceil(length * .04) + 1);
            for (let d = 0; d < limit; d++, p += step) {
                const at = index(p);
                if (data[at + 3] < threshold)
                    break;
                if (distance(data, at, field) > 6)
                    continue;
                matching++;
                hits[side]++;
                if (!seen[p]) {
                    queue[count++] = p;
                    seen[p] = 1;
                }
                break;
            }
            break;
        }
    }
    for (let y = 0; y < h; y++) {
        seed(y * w, 1, w, 0);
        seed(y * w + w - 1, -1, w, 1);
        for (let i = y * row; i < y * row + w * 4; i += 4) {
            if (data[i + 3] < threshold)
                continue;
            visible++;
        }
    }
    for (let x = 0; x < w; x++) {
        seed(x, w, h, 2);
        seed(x + (h - 1) * w, -w, h, 3);
    }
    if (count < 8 || matching < edges * (dark ? .90 : .55))
        return null;
    if (partial && (matching < edges * .60 ||
        hits.filter((v, i) => v > 0 && v >= rays[i] * .55).length < 3))
        return null;
    const inspect = lettering && matching < edges * .95;
    let white = 0, contacts = 0, covered = 0;
    const colored = Math.max(...field) - Math.min(...field) > 30;
    const fringe = [];
    const neighbors = new Uint32Array(256);
    const tone = (r, g, b) => (54 * r + 183 * g + 19 * b) >> 8;
    const steps = [-1, 1, -w, w];
    function flood(start) {
        for (let j = start; j < count; j++) {
            const p = queue[j];
            if (data[index(p) + 3] >= threshold)
                covered++;
            for (let k = 0; k < 4; k++) {
                const d = steps[k];
                const q = p + d;
                if (q < 0 || q >= w * h || seen[q] || (d === 1 && q % w === 0) ||
                    (d === -1 && p % w === 0))
                    continue;
                const i = index(q);
                if (!data[i + 3])
                    continue;
                const gap = distance(data, i, field);
                if (gap <= (data[i + 3] < threshold ? 12 : 6) ||
                    (colored && gap <= 30 && relatedShade(data, i, field))) {
                    queue[count++] = q;
                    seen[q] = 1;
                } else if ((colored || inspect) && data[i + 3] >= threshold) {
                    // Sample just inside the artwork. White enclosed by
                    // another color has no effect on the surface contrast.
                    const next = q + d;
                    if (next < 0 || next >= w * h || (d === 1 && next % w === 0) ||
                        (d === -1 && q % w === 0))
                        continue;
                    const t = index(next);
                    if (data[t + 3] < threshold || distance(data, t, field) < 30)
                        continue;
                    if (!colored && Math.max(data[t], data[t + 1], data[t + 2]) -
                        Math.min(data[t], data[t + 1], data[t + 2]) < 32)
                        continue;
                    contacts++;
                    neighbors[tone(data[t], data[t + 1], data[t + 2])]++;
                    if (Math.min(data[t], data[t + 1], data[t + 2]) > 222)
                        white++;
                    const portion = fieldPortion(data, i, t, field);
                    if (portion > 0)
                        fringe.push(i, portion);
                }
            }
        }
    }
    flood(0);
    if (covered < visible * (partial ? .35 : .22) || covered > visible * .96)
        return null;
    const brightInk = colored && Math.min(...field) < 174 && white > contacts * .30;
    // Strong paint behind white lettering can also appear in closed
    // counters. Do not propagate this rule to greys, whites or outlines.
    if (brightInk && Math.max(...field) - Math.min(...field) > 135 && matching > edges * .64) {
        const start = count;
        for (let p = 0; p < w * h; p++) {
            const i = index(p);
            if (!seen[p] && data[i + 3] >= threshold && distance(data, i, field) <= 2) {
                queue[count++] = p;
                seen[p] = 1;
            }
        }
        flood(start);
    }
    let surface = dark ? ink : brightInk ? solid : paper;
    if (colored && contacts >= 8) {
        // The background may actually border a pale colored stroke.
        // Score the original edges, not the average of the whole logo.
        const before = tone(...field);
        const loss = candidate => {
            const after = tone(...candidate);
            let total = 0;
            for (let v = 0; v < neighbors.length; v++) {
                if (!neighbors[v] || Math.abs(before - v) < 32)
                    continue;
                const wanted = Math.min(115, Math.abs(before - v) * .80);
                const contrast = (after - v) * Math.sign(before - v);
                total += neighbors[v] * Math.max(0, wanted - contrast);
            }
            return total;
        };
        let best = loss(surface);
        for (const candidate of [solid, ink, paper]) {
            const penalty = loss(candidate);
            if (penalty + contacts * 8 < best) {
                best = penalty;
                surface = candidate;
            }
        }
    }
    const result = data.slice();
    if (inspect && covered >= visible * .35) {
        surface = detachedInk({w, h, data, index, queue, seen, count, visible, threshold},
            {field, paper, ink, solid, night}, result);
    }
    for (let j = 0; j < count; j++) {
        const p = queue[j];
        const i = index(p);
        if (colored && distance(data, i, field) > 6) {
            // Preserve shallow relief without letting the old hue leak.
            const delta = (data[i] + data[i + 1] + data[i + 2] -
                field[0] - field[1] - field[2]) / 3;
            for (let k = 0; k < 3; k++)
                result[i + k] = Math.max(0, Math.min(255, Math.round(surface[k] + delta)));
        } else {
            result[i] = surface[0];
            result[i + 1] = surface[1];
            result[i + 2] = surface[2];
        }
    }
    for (let j = 0; j < fringe.length; j += 2) {
        const i = fringe[j], amount = fringe[j + 1];
        for (let k = 0; k < 3; k++) {
            const v = data[i + k] + amount * (surface[k] - field[k]);
            result[i + k] = Math.max(0, Math.min(255, Math.round(v)));
        }
    }
    return result;
}

// A neutral inscription can be independent of the colorful artwork. Trace
// neutral components and measure what surrounds each one. A few contacts
// with color are normal when a gap shrinks below one pixel. Enclosed grey
// regions in a multicolor logo have no contact with the exterior paper.
function detachedInk({w, h, data, index, queue, seen, count, visible, threshold},
    {field, paper, ink, solid, night}, result) {
    const base = (field[0] + field[1] + field[2]) / 3;
    const steps = [-1, 1, -w, w];
    const components = [];
    let end = count, largest = 0, highlights = 0;
    function neutral(i) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        return Math.max(r, g, b) - Math.min(r, g, b) <= 16;
    }
    // Reuse the unused tail of the background flood queue.
    for (let p = 0; p < seen.length; p++) {
        if (seen[p])
            continue;
        const at = index(p);
        if (data[at + 3] < threshold || !neutral(at))
            continue;
        let minimum = 255, contacts = 0, colored = 0, white = 0, open = false;
        const start = end;
        seen[p] = 2;
        queue[end++] = p;
        for (let j = start; j < end; j++) {
            const pos = queue[j], i = index(pos);
            const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
            minimum = Math.min(minimum, v);
            if (v > base + 8)
                white++;
            for (let k = 0; k < 4; k++) {
                const d = steps[k];
                const q = pos + d;
                if (q < 0 || q >= seen.length || (d === 1 && q % w === 0) ||
                    (d === -1 && pos % w === 0) || data[index(q) + 3] < threshold) {
                    open = true;
                } else if (seen[q] === 1) {
                    contacts++;
                } else if (!seen[q]) {
                    if (neutral(index(q))) {
                        seen[q] = 2;
                        queue[end++] = q;
                    } else {
                        colored++;
                    }
                }
            }
        }
        if (open || base - minimum < 55 || contacts < 4 || colored > contacts * .25 + 3 ||
            end - start < Math.max(3, visible * .003))
            continue;
        largest = Math.max(largest, end - start);
        highlights += white;
        components.push({start, end, minimum});
    }
    // A few isolated fasteners on an illustration are not a wordmark.
    if (largest < visible * .016)
        return paper;
    const invert = night && highlights < visible * .005;
    const surface = invert ? ink : paper;
    const mark = invert ? paper : solid;
    for (const part of components) {
        for (let j = part.start; j < part.end; j++) {
            const i = index(queue[j]);
            const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
            const u = Math.max(0, (base - v) / (base - part.minimum));
            const glow = !invert && v > base ? (v - base) / (255 - base) : 0;
            for (let k = 0; k < 3; k++) {
                result[i + k] = Math.round(surface[k] + (mark[k] - surface[k]) * u +
                    (255 - surface[k]) * glow);
            }
        }
    }
    return surface;
}

// Remove the old field contribution from an antialiased boundary pixel
// only when all three channels agree with the same two-color blend.
function fieldPortion(data, i, t, field) {
    let delta = 0, amount = 0;
    for (let k = 0; k < 3; k++) {
        const d = field[k] - data[t + k];
        if (Math.abs(d) > delta) {
            delta = Math.abs(d);
            amount = (data[i + k] - data[t + k]) / d;
        }
    }
    if (delta < 50 || amount < .035 || amount > 1)
        return 0;
    for (let k = 0; k < 3; k++) {
        const expected = data[t + k] + amount * (field[k] - data[t + k]);
        if (Math.abs(data[i + k] - expected) > 3)
            return 0;
    }
    return amount;
}

// Accept mild shadows and highlights on a colored field. The three
// channels have to agree on the amount of black or white paint.
function relatedShade(data, i, field) {
    const peak = field.indexOf(Math.max(...field));
    const ratio = data[i + peak] / field[peak];
    if (ratio >= .80 && ratio <= 1.16 &&
        field.every((v, j) => Math.abs(data[i + j] - v * ratio) < 6))
        return true;
    const k = field.indexOf(Math.min(...field));
    const fraction = (data[i + k] - field[k]) / (255 - field[k]);
    return fraction > 0 && fraction <= .14 && field.every((channel, j) =>
        Math.abs(data[i + j] - channel - fraction * (255 - channel)) < 4);
}
