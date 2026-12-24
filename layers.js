// SPDX-License-Identifier: GPL-2.0-or-later
// A white glyph and its antialiased edge lie on the segment from the
// field color to white in RGB space. Check whether the remaining paint
// forms a compact two-tone accessory, separate from the glyph.
const white = [255, 255, 255];
const light = ([r, g, b]) => (54 * r + 183 * g + 19 * b) / 256;

function segment(a, b, left, right) {
    const delta = b.map((v, i) => v - a[i]);
    return {a, delta, norm: Math.max(1, delta.reduce((sum, v) => sum + v * v, 0)), left, right};
}

function project(r, g, b, {a, delta, norm}) {
    return Math.min(1, Math.max(0, ((r - a[0]) * delta[0] +
        (g - a[1]) * delta[1] + (b - a[2]) * delta[2]) / norm));
}

function error(r, g, b, {a, delta}, u) {
    return (r - a[0] - u * delta[0]) ** 2 + (g - a[1] - u * delta[1]) ** 2 +
        (b - a[2] - u * delta[2]) ** 2;
}

// Walk the residual paint without assuming a corner, orientation or
// silhouette. A peripheral layer must be connected and touch the exterior.
function peripheral(mask, w, size) {
    const stack = [mask.indexOf(1)];
    const steps = [-w, w, -1, 1];
    let reached = 0, exposed = 0;
    mask[stack[0]] = 2;
    while (stack.length) {
        const p = stack.pop();
        reached++;
        for (const step of steps) {
            const q = p + step;
            if (q < 0 || q >= mask.length || (step === 1 && q % w === 0) ||
                (step === -1 && p % w === 0) || !mask[q]) {
                exposed++;
            } else if (mask[q] === 1) {
                mask[q] = 2;
                stack.push(q);
            }
        }
    }
    return reached >= size * .96 && exposed >= Math.sqrt(size) * .5;
}

export function accessory({w, h, row, data, threshold}, field, background, mark, soft, deep) {
    if (!field || Math.max(...field) - Math.min(...field) < 75)
        return null;
    const base = segment(field, white, background, mark);
    const bins = new Map();
    const mask = new Uint8Array(w * h);
    let x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0, extra = 0, ink = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * row + x * 4;
            if (data[i + 3] < threshold)
                continue;
            count++;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const u = project(r, g, b, base);
            if (error(r, g, b, base, u) < 32 ** 2) {
                mask[y * w + x] = 3;
                if (u > .87)
                    ink++;
                continue;
            }
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
            if (x1 - x0 > w * .40 || y1 - y0 > h * .40)
                return null;
            mask[y * w + x] = 1;
            extra++;
            const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
            if (!bins.has(key))
                bins.set(key, {rgb: [r, g, b], n: 0});
            bins.get(key).n++;
        }
    }
    // Reject central logos, scattered colors, and badges with an inner
    // white symbol of their own. Preserve these as original artwork.
    if (extra < count * .02 || extra > count * .18 || ink < count * .06 ||
        extra < (x1 - x0 + 1) * (y1 - y0 + 1) * .65 ||
        !peripheral(mask, w, extra))
        return null;
    for (let y = y0 + 1; y < y1; y++) {
        for (let x = x0 + 1; x < x1; x++) {
            const i = y * row + x * 4;
            if (data[i + 3] >= threshold && Math.min(data[i], data[i + 1], data[i + 2]) > 230)
                return null;
        }
    }
    const colors = [...bins.values()].sort((a, b) => b.n - a.n);
    const face = colors[0];
    const detail = colors.find(c => c.n >= extra * .045 &&
        Math.abs(light(c.rgb) - light(face.rgb)) > 24);
    if (!detail || face.n < extra * .50 ||
        face.rgb.indexOf(Math.max(...face.rgb)) !== detail.rgb.indexOf(Math.max(...detail.rgb)))
        return null;
    const t = Math.min(1, Math.abs(light(face.rgb) - light(detail.rgb)) / 55);
    const edge = deep.map((v, k) => Math.round(soft[k] + (v - soft[k]) * t));
    return {layers: [base, segment(face.rgb, detail.rgb, soft, edge),
        segment(field, face.rgb, background, soft), segment(field, detail.rgb, background, edge),
        segment(white, face.rgb, mark, soft), segment(white, detail.rgb, mark, edge)]};
}

// Recover partial coverage from the closest pair of source colors. This
// handles a badge crossing the field, the lettering and transparent space.
export function paintLayers(image, layers) {
    const pixels = image.get_pixels().slice();
    const {width, height, rowstride} = image;
    let previous = -1, red, green, blue;
    for (let y = 0; y < height; y++) {
        const start = y * rowstride;
        for (let i = start; i < start + width * 4; i += 4) {
            if (!pixels[i + 3])
                continue;
            const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
            // Neighboring solid pixels have the same nearest segment.
            const key = r << 16 | g << 8 | b;
            if (key === previous) {
                pixels[i] = red;
                pixels[i + 1] = green;
                pixels[i + 2] = blue;
                continue;
            }
            let best = Infinity, layer, amount;
            for (let j = 0; j < layers.length; j++) {
                const candidate = layers[j];
                const u = project(r, g, b, candidate);
                const loss = error(r, g, b, candidate, u);
                if (loss < best) {
                    best = loss;
                    layer = candidate;
                    amount = u;
                }
                if (best < 1)
                    break;
            }
            for (let k = 0; k < 3; k++)
                pixels[i + k] = Math.round(layer.left[k] * (1 - amount) + layer.right[k] * amount);
            previous = key;
            red = pixels[i];
            green = pixels[i + 1];
            blue = pixels[i + 2];
        }
    }
    return pixels;
}
