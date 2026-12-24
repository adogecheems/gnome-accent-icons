// SPDX-License-Identifier: GPL-2.0-or-later
// Compare only rendering and PNG encoding. Decode once, warm up both
// implementations, then alternate order so the same one doesn't go first.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import {tint} from '../tint.js';

if (ARGV.length < 2)
    throw new Error('Usage: gjs -m tests/benchmark.js BASELINE_DIRECTORY ICON_FILES...');
const baseline = Gio.File.new_for_path(ARGV[0]).get_child('tint.js');
const {tint: previous} = await import(baseline.get_uri());
const inputs = ARGV.slice(1).map(file =>
    GdkPixbuf.Pixbuf.new_from_file_at_scale(file, 256, 256, true));
const accent = {name: 'pink', dark: false};
for (const [i, input] of inputs.entries()) {
    const a = previous(input, accent);
    const b = tint(input, accent);
    if (a ? !b || !a.get_bytes().equal(b.get_bytes()) : b)
        throw new Error('Different output for ' + ARGV[i + 1]);
}

function measure(fn, stats) {
    const start = GLib.get_monotonic_time();
    for (const input of inputs) {
        const t = GLib.get_monotonic_time();
        fn(input, accent);
        stats.icons.push((GLib.get_monotonic_time() - t) / 1000);
    }
    stats.batches.push((GLib.get_monotonic_time() - start) / 1000);
}

const before = {batches: [], icons: []};
const after = {batches: [], icons: []};
for (let i = 0; i < 8; i++) {
    if (i % 2 === 0)
        measure(previous, before);
    measure(tint, after);
    if (i % 2 !== 0)
        measure(previous, before);
}

function summary({batches, icons}) {
    batches.sort((a, b) => a - b);
    icons.sort((a, b) => a - b);
    const mid = batches.length / 2;
    return {
        medianBatchMs: (batches[mid - 1] + batches[mid]) / 2,
        p95IconMs: icons[Math.ceil(icons.length * .95) - 1],
        batches,
    };
}

print(JSON.stringify({count: inputs.length, before: summary(before), after: summary(after)}));
