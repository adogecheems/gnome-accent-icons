// SPDX-License-Identifier: GPL-2.0-or-later
// Only replace a flat, near-white field reaching the exterior. Every other
// pixel, including enclosed white lettering and multicolor artwork, is copied.
export function tintPaper(image, paper) {
    const {width: w, height: h, rowstride: row} = image;
    const data = image.get_pixels();
    const queue = new Uint32Array(w * h);
    const seen = new Uint8Array(w * h);
    let count = 0, visible = 0, border = 0, value = 0;
    const neutral = i => {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        return Math.min(r, g, b) >= 232 && Math.max(r, g, b) - Math.min(r, g, b) <= 6;
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * row + x * 4;
            if (data[i + 3] < 128)
                continue;
            visible++;
            if (x && y && x + 1 < w && y + 1 < h && data[i - 1] >= 128 &&
                data[i + 7] >= 128 && data[i + 3 - row] >= 128 && data[i + 3 + row] >= 128)
                continue;
            border++;
            if (neutral(i)) {
                value += data[i];
                queue[count++] = y * w + x;
            }
        }
    }
    if (count < 12 || count < border * .85)
        return null;
    value /= count;
    const matches = i => data[i + 3] && Math.abs(data[i] - value) <= 4 && neutral(i);
    for (let j = 0; j < count; j++) {
        const p = queue[j];
        if (!matches(Math.floor(p / w) * row + (p % w) * 4))
            return null;
        seen[p] = 1;
    }
    const steps = [-1, 1, -w, w];
    for (let j = 0; j < count; j++) {
        const p = queue[j];
        for (const d of steps) {
            const q = p + d;
            if (q < 0 || q >= w * h || seen[q] || (d === 1 && q % w === 0) ||
                (d === -1 && p % w === 0))
                continue;
            if (matches(Math.floor(q / w) * row + (q % w) * 4)) {
                queue[count++] = q;
                seen[q] = 1;
            }
        }
    }
    if (count < visible * .28 || count > visible * .95)
        return null;
    const result = data.slice();
    for (let j = 0; j < count; j++) {
        const p = queue[j];
        result.set(paper, Math.floor(p / w) * row + (p % w) * 4);
    }
    return result;
}
