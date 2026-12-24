// SPDX-License-Identifier: GPL-2.0-or-later
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {choose, grade, palettes} from './palette.js';
import {tintPaper} from './paper.js';

function render(source, accent) {
    if (!accent || !Object.hasOwn(palettes, accent.name))
        return null;
    const base = source.has_alpha ? source : source.add_alpha(false, 0, 0, 0);
    const scale = Math.min(1, 80 / Math.max(base.width, base.height));
    const sample = scale === 1 ? base : base.scale_simple(
        Math.max(1, Math.round(base.width * scale)),
        Math.max(1, Math.round(base.height * scale)), GdkPixbuf.InterpType.BILINEAR);
    const data = sample.get_pixels();
    let peak = 0;
    // Sub-images may have opaque bytes in the unused part of each row.
    const {width: w, height: h, rowstride: row} = sample;
    for (let y = 0; y < h && peak < 255; y++) {
        for (let i = y * row + 3; i < y * row + w * 4; i += 4)
            peak = Math.max(peak, data[i]);
    }
    if (peak < 16)
        return null;
    const threshold = Math.ceil(peak * .52);
    const decision = choose({data, row, w, h, threshold}, accent);
    if (!decision)
        return null;
    const pixels = Object.hasOwn(decision, 'field') ? tintPaper(base, decision, threshold)
        : grade(base, decision, threshold);
    if (!pixels)
        return null;
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB, true, 8, base.width, base.height, base.rowstride);
}

// The preferences dialog only needs a few synchronous preview images.
export function tint(source, accent) {
    const output = render(source, accent);
    if (!output)
        return null;
    const [, png] = output.save_to_bufferv('png', ['compression'], ['1']);
    return Gio.BytesIcon.new(new GLib.Bytes(png));
}

// Let GdkPixbuf encode off the compositor thread. The native memory
// stream passes the PNG to Gio without a round trip through a JS array.
export function tintAsync(source, accent, cancel, finish) {
    const output = render(source, accent);
    if (!output) {
        finish(null);
        return;
    }
    const stream = Gio.MemoryOutputStream.new_resizable();
    output.save_to_streamv_async(stream, 'png', ['compression'], ['1'], cancel, (_buf, task) => {
        try {
            GdkPixbuf.Pixbuf.save_to_stream_finish(task);
            stream.close(null);
            if (!cancel.is_cancelled())
                finish(Gio.BytesIcon.new(stream.steal_as_bytes()));
        } catch (error) {
            if (!cancel.is_cancelled()) {
                console.debug(`Accent Icons: ${error.message}`);
                finish(null, false);
            }
        }
    });
}
