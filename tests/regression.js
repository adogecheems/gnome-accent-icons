// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import {compose} from '../pipeline.js';
import {readAccent} from '../options.js';
import {tint, protectFamily} from '../tint.js';

let checks = 0;
function check(ok, message) {
    if (!ok)
        throw Error(message);
    checks++;
}

for (const round of [false, true]) {
    const width = round ? 64 : 85;
    let src = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, 64);
    src.fill(0x303030ff);
    const raw = src.get_pixels();
    for (let y = 0; y < 64; y++) {
        for (let x = 0; x < width; x++) {
            const p = y * src.rowstride + 4 * x;
            const r = Math.hypot(x + .5 - width / 2, y - 31.5);
            if (round && r > 29)
                raw[p + 3] = 0;
            if (r < 12)
                raw.fill(255, p, p + 3);
        }
    }
    const original = raw.slice();
    src = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(raw), GdkPixbuf.Colorspace.RGB, true, 8, width, 64, src.rowstride);
    for (const name of ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate']) {
        for (const scheme of ['default', 'prefer-dark']) {
            const accent = readAccent({
                settings_schema: {has_key: () => true},
                get_string: key => key === 'accent-color' ? name : scheme,
            });
            const paint = opts => compose(src, opts, null, tint);
            check(!paint(round ? {accent} : {circleAccent: accent}), 'independent switches ' + round + name);
            const icon = paint(round ? {circleAccent: accent} : {accent});
            check(icon instanceof Gio.BytesIcon, 'colored output');
            const stream = Gio.MemoryInputStream.new_from_bytes(icon.get_bytes());
            const out = GdkPixbuf.Pixbuf.new_from_stream(stream, null);
            check(out.width === width && out.height === 64, 'dimensions');
            const bytes = out.get_pixels();
            check(bytes.every((v, i) => i % 4 !== 3 || original[i] === v), 'transparency');
            check(bytes.some((v, i) => v !== original[i]), 'color changed');
            check(src.get_pixels().every((v, i) => v === original[i]), 'source preserved');
        }
    }
}
check(readAccent(null) === null, 'missing system accent');
check(protectFamily('wps-office-wps.desktop'), 'WPS');
check(protectFamily('libreoffice-writer.desktop'), 'LibreOffice');
print(checks + ' checks passed');
