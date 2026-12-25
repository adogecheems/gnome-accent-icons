// SPDX-License-Identifier: GPL-2.0-or-later
// Run with gjs -m tests/cache.js. Only a private temporary tree is used.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {DiskCache, cacheKey} from '../cache.js';
import {tint} from '../tint.js';

let checks = 0;
function check(ok, message) {
    if (!ok)
        throw new Error(message);
    checks++;
}

function fixture(width = 16, height = 16, rgba = 0x555555ff) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, height);
    pixbuf.fill(rgba);
    return pixbuf;
}

const accent = {name: 'pink', dark: false};
const source = fixture();
const key = cacheKey(source, accent);
const blue = cacheKey(source, {name: 'blue', dark: false});
const dark = cacheKey(source, {name: 'pink', dark: true});
check(/^[0-9a-f]{64}$/i.test(key), 'Invalid cache key');
check(cacheKey(source.copy(), {...accent}) === key, 'Key depends on object identity');
check(new Set([key, blue, dark]).size === 3, 'Accent or appearance missing from key');
check(cacheKey(fixture(8, 32), accent) !== key, 'Equal buffers with different geometry collided');
for (const rgba of [0x555554ff, 0x555555fe]) {
    const changed = source.copy();
    changed.new_subpixbuf(15, 15, 1, 1).fill(rgba);
    check(cacheKey(changed, accent) !== key, 'Last pixel or alpha missing from key');
}

const icon = tint(source, accent);
check(icon instanceof Gio.BytesIcon, 'Expected a rendered PNG');
const same = result => result instanceof Gio.BytesIcon && icon.get_bytes().equal(result.get_bytes());
const root = Gio.File.new_for_path(GLib.dir_make_tmp('accent-icons-test-XXXXXX'));
const flags = Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS;

function children(dir) {
    const files = [];
    const items = dir.enumerate_children('standard::name', flags, null);
    try {
        for (let info; (info = items.next_file(null));)
            files.push(items.get_child(info));
    } finally {
        items.close(null);
    }
    return files;
}

function cleanup(file) {
    if (file.query_file_type(flags, null) === Gio.FileType.DIRECTORY) {
        for (const child of children(file))
            cleanup(child);
    }
    file.delete(null);
}

let cache;
async function open(name, options = {limit: 2, byteLimit: 1024}) {
    cache?.dispose();
    cache = new DiskCache(root.get_child(name), options);
    await cache.ready;
}
const get = (id, cancel = new Gio.Cancellable()) => cache.get(id, cancel);

try {
    await open('persistent');
    check(await get(key) === undefined, 'Cold miss mistaken for an original icon');
    await cache.put(key, icon);
    await cache.put(blue, null);
    check(same(await get(key)), 'Write/read mismatch');
    check(await get(blue) === null, 'Original icon marker lost');
    cache.dispose();
    cache = new DiskCache(root.get_child('persistent'));
    // Issue real requests before the asynchronous index has finished.
    const early = await Promise.all([get(key), get(blue)]);
    check(same(early[0]) && early[1] === null, 'Startup rendered before the index was ready');
    check(same(await get(key)), 'PNG did not survive reopening');
    check(await get(blue) === null, 'Original icon marker did not survive reopening');
    check(await get(dark) === undefined, 'Stale result returned for another appearance');
    const cancelled = new Gio.Cancellable();
    cancelled.cancel();
    check(await get(key, cancelled) === undefined, 'Cancelled read delivered data');
    check(same(await get(key)), 'Cancelled read poisoned a valid entry');

    await open('repair');
    await cache.put(key, icon);
    const png = () => children(root.get_child('repair')).find(f => f.get_basename().endsWith('.png'));
    const stored = png();
    check(stored, 'Missing PNG on disk');
    // Keep the length unchanged to exercise content validation.
    GLib.file_set_contents(stored.get_path(), new Uint8Array(icon.get_bytes().get_size()));
    check(await get(key) === undefined, 'Corrupt PNG returned as a cache hit');
    await cache.put(key, icon);
    check(same(await get(key)), 'Could not replace a corrupt file');
    png().delete(null);
    check(await get(key) === undefined, 'Deleted file returned as a cache hit');
    await cache.put(key, icon);
    check(same(await get(key)), 'Could not regenerate a missing file');
    const slow = get(key);
    cache.dispose();
    check(await slow === undefined, 'A late disk read survived disposal');

    await open('repair');
    GLib.file_set_contents(png().get_path(), 'short');
    check(await get(key) === undefined, 'Truncated PNG returned as a cache hit');
    await Promise.all([cache.put(key, icon), cache.put(key, icon)]);
    await open('repair');
    check(same(await get(key)), 'A late delete removed the regenerated PNG');

    // Hold an open descriptor across eviction and replacement. It still
    // contains a valid PNG, but the newer marker must win.
    await open('concurrent', {limit: 1});
    await cache.put(key, icon);
    const entry = cache._entries.get(key);
    const file = entry.file;
    let resume;
    const opened = new Promise(resolve => {
        entry.file = {
            read_async(priority, cancel, done) {
                file.read_async(priority, cancel, (source, task) => {
                    resume = () => done(source, task);
                    resolve();
                });
            },
        };
    });
    const pending = get(key);
    await opened;
    entry.file = file;
    await cache.put(blue, icon);
    await cache.put(key, null);
    resume();
    check(await pending === undefined, 'A stale read delivered an evicted PNG');
    check(await get(key) === null, 'A stale read removed the replacement marker');

    await open('entries');
    for (const id of [key, blue, dark])
        await cache.put(id, icon);
    check(same(await get(dark)), 'Newest entry not retained');
    await open('entries');
    const hits = await Promise.all([key, blue, dark].map(id => get(id)));
    check(hits.filter(same).length === 2, 'Entry bound not enforced across restarts');

    const bytes = icon.get_bytes().get_size();
    await open('bytes', {limit: 10, byteLimit: bytes + Math.floor(bytes / 2)});
    await cache.put(key, icon);
    await cache.put(blue, icon);
    check(same(await get(blue)) && await get(key) === undefined, 'Byte bound not enforced');
    await open('oversize', {limit: 10, byteLimit: bytes - 1});
    await cache.put(key, icon);
    check(await get(key) === undefined, 'Oversized entry was cached');

    await open('burst', {limit: 16});
    const keys = Array.from({length: 8}, (_, i) => String(i).repeat(64));
    await Promise.all(keys.map(id => cache.put(id, null)));
    const duplicates = keys.map(id => cache.put(id, icon));
    await Promise.all([...duplicates, cache.put(key, icon)]);
    check(same(await get(key)), 'Duplicate writes starved new cache entries');
    check(await get(keys[0]) === null, 'Duplicate writes replaced an existing result');

    // A file in place of the cache directory fails even under a privileged test runner.
    const blocker = root.get_child('blocked');
    GLib.file_set_contents(blocker.get_path(), 'keep');
    await open('blocked');
    await cache.put(key, icon);
    check(await get(key) === undefined, 'Invalid cache path should fall back to rendering');
    check(new TextDecoder().decode(GLib.file_get_contents(blocker.get_path())[1]) === 'keep',
        'Existing non-directory overwritten');
    const elsewhere = root.get_child('elsewhere');
    elsewhere.make_directory(null);
    root.get_child('linked').make_symbolic_link(elsewhere.get_path(), null);
    await open('linked');
    await cache.put(key, icon);
    check(children(elsewhere).length === 0, 'Followed a redirected cache directory');
} finally {
    cache?.dispose();
    cleanup(root);
}
print(checks + ' disk cache checks passed');
