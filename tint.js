// SPDX-License-Identifier: GPL-2.0-or-later
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {choose, grade} from './palette.js';
import {tintPaper} from './paper.js';

export function tint(source, accent) {
    if (!accent)
        return null;
    const base = source.has_alpha ? source : source.add_alpha(false, 0, 0, 0);
    const scale = Math.min(1, 80 / Math.max(base.width, base.height));
    const sample = scale === 1 ? base : base.scale_simple(
        Math.max(1, Math.round(base.width * scale)),
        Math.max(1, Math.round(base.height * scale)), GdkPixbuf.InterpType.BILINEAR);
    const data = sample.get_pixels();
    let peak = 0;
    for (let i = 3; i < data.length && peak < 255; i += 4)
        peak = Math.max(peak, data[i]);
    if (peak < 16)
        return null;
    const decision = choose({
        data, row: sample.rowstride, w: sample.width, h: sample.height,
        threshold: Math.ceil(peak * .52),
    }, accent);
    if (!decision)
        return null;
    const pixels = decision.paper ? tintPaper(base, decision.paper) : grade(base, decision);
    if (!pixels)
        return null;
    const output = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB, true, 8, base.width, base.height, base.rowstride);
    const [, png] = output.save_to_bufferv('png', ['compression'], ['1']);
    return Gio.BytesIcon.new(new GLib.Bytes(png));
}
