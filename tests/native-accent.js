// SPDX-License-Identifier: GPL-2.0-or-later
// Optional local integration check: gjs -m tests/native-accent.js
// Only the reference images know the theme or file name. The renderer
// receives an ordinary pixbuf and the requested desktop accent.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {tint} from '../tint.js';

const themes = ['pink', 'blue', 'green', 'purple', 'orange', 'red', 'yellow'];
const roots = [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()];
const regular = path => GLib.file_test(path, GLib.FileTest.IS_REGULAR) &&
    !GLib.file_test(path, GLib.FileTest.IS_SYMLINK);

function* pairs() {
    for (const root of roots) {
        const dir = name => `${root}/icons/Tela-circle-${name}/scalable/apps`;
        if (!['pink', 'blue'].every(name => GLib.file_test(dir(name), GLib.FileTest.IS_DIR)))
            continue;
        const entries = Gio.File.new_for_path(dir('pink')).enumerate_children(
            'standard::name,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        try {
            for (let info; (info = entries.next_file(null));) {
                const name = info.get_name();
                if (info.get_file_type() !== Gio.FileType.REGULAR || !name.endsWith('.svg'))
                    continue;
                const file = theme => `${dir(theme)}/${name}`;
                if (!regular(file('blue')))
                    continue;
                // Avoid rasterizing identical files. Different SVGs can still
                // produce identical pixels, so also check the rendered pair.
                const bytes = theme => new GLib.Bytes(GLib.file_get_contents(file(theme))[1]);
                if (!bytes('pink').equal(bytes('blue')))
                    yield {name, file};
            }
        } finally {
            entries.close(null);
        }
    }
}

function load(path, size) {
    const image = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, size, size, true);
    return image.has_alpha ? image : image.add_alpha(false, 0, 0, 0);
}

function distance(a, b, i) {
    return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]),
        Math.abs(a[i + 2] - b[i + 2]));
}

function masks(pink, blue) {
    const main = [], white = [], color = [];
    const p = pink.get_pixels(), b = blue.get_pixels();
    if (pink.width !== blue.width || pink.height !== blue.height || pink.rowstride !== blue.rowstride)
        return null;
    for (let i = 0; i < p.length; i += 4) {
        if (p[i + 3] !== 255 || b[i + 3] !== 255)
            continue;
        // Sample solid paint, ignoring translucent edges and minor changes
        // from rounding or shadows across the two reference renders.
        const delta = distance(p, b, i);
        if (delta >= 80)
            main.push(i);
        if (delta > 1)
            continue;
        const low = Math.min(p[i], p[i + 1], p[i + 2]);
        if (low === 255)
            white.push(i);
        else if (Math.max(p[i], p[i + 1], p[i + 2]) - low >= 40)
            color.push(i);
    }
    return main.length ? {main, white, color} : null;
}

let runs = 0, failures = 0;
const totals = {main: 0, white: 0, color: 0};
function verify(source, pink, regions, label) {
    runs++;
    const original = source.get_pixels().slice();
    const icon = tint(source, {name: 'pink', dark: false});
    const image = icon ? GdkPixbuf.Pixbuf.new_from_stream(
        Gio.MemoryInputStream.new_from_bytes(icon.get_bytes()), null) : source;
    if (image.width !== pink.width || image.height !== pink.height ||
        image.rowstride !== pink.rowstride || image.n_channels !== 4)
        throw Error(`${label} unexpected image layout`);
    const out = image.get_pixels(), ref = pink.get_pixels();
    const issues = [];
    for (let i = 3; i < original.length; i += 4) {
        if (out[i] !== original[i]) {
            issues.push('alpha changed');
            break;
        }
    }
    for (const [role, indices] of Object.entries(regions)) {
        let checked = 0, missed = 0;
        for (const i of indices) {
            // Protect only pixels shared by all three versions of this icon.
            if (role !== 'main' && distance(original, ref, i) > 1)
                continue;
            checked++;
            // Permit a one-eighth channel variation in accent paint. White
            // and independent colors should survive nearly unchanged.
            if (distance(out, ref, i) > (role === 'main' ? 32 : 5))
                missed++;
        }
        totals[role] += checked;
        // Allow small differences at paint boundaries, never lost alpha.
        if (missed > checked * .01)
            issues.push(`${role} ${missed}/${checked}`);
    }
    if (issues.length) {
        printerr(`${label} ${issues.join(', ')}`);
        failures++;
    }
}

for (const {name, file} of pairs()) {
    for (const size of [160, 256, 384]) {
        const pink = load(file('pink'), size), blue = load(file('blue'), size);
        const regions = masks(pink, blue);
        if (!regions)
            continue;
        for (const theme of themes) {
            if (!regular(file(theme)))
                continue;
            const src = theme === 'pink' ? pink : theme === 'blue' ? blue : load(file(theme), size);
            verify(src, pink, regions, `${name} ${theme} ${size}px`);
        }
    }
}
if (runs)
    print(`${runs} renders, ${failures} failed, pixels ${JSON.stringify(totals)}`);
else
    print('SKIP No compatible Tela-circle reference pairs installed');
if (failures)
    throw Error('Native accent regression');
