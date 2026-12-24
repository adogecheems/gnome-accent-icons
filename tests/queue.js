// SPDX-License-Identifier: GPL-2.0-or-later
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {IconQueue} from '../queue.js';
import {tint, tintAsync} from '../tint.js';

let checks = 0;
function check(valid, message) {
    if (!valid)
        throw new Error(message);
    checks++;
}

function until(ready) {
    const deadline = GLib.get_monotonic_time() + 3000000;
    const loop = new GLib.MainLoop(null, false);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2, () => {
        if (!ready() && GLib.get_monotonic_time() < deadline)
            return GLib.SOURCE_CONTINUE;
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
    check(ready(), 'Queue did not settle');
}

function fixture(options) {
    const tasks = [];
    const results = [];
    const queue = new IconQueue(
        (request, cancel, finish) => tasks.push({request, cancel, finish}),
        (target, value) => results.push([target, value]), options);
    return {tasks, results, queue};
}

{
    const {queue, tasks, results} = fixture();
    queue.add('a', 'first', 1);
    queue.add('a', 'first', 2);
    queue.add('b', 'second', 3);
    queue.add('c', 'third', 4);
    queue.add('d', 'fourth', 5);
    queue.remove('d', 5);
    until(() => tasks.length === 2);
    check(tasks[1].request === 'second', 'Duplicate load');
    queue.remove('a', 1);
    check(!tasks[0].cancel.is_cancelled(), 'Still has a target');
    tasks[1].finish('ready');
    until(() => tasks.length === 3);
    check(tasks[2].request === 'third', 'Wrong queue order');
    queue.remove('a', 2);
    check(tasks[0].cancel.is_cancelled(), 'Orphan load not cancelled');
    tasks[0].finish('late');
    queue.cancelPending();
    check(tasks[2].cancel.is_cancelled(), 'Unfinished load not cancelled');
    queue.add('c', 'replacement', 6);
    queue.add('b', 'second', 7);
    tasks[2].finish('late');
    check(results.length === 2 && results[1][0] === 7, 'Old result or lost cache');
    until(() => tasks.length === 4);
    tasks[3].finish('fresh');
    check(results[2][1] === 'fresh', 'Replacement lost');
    queue.add('x', 'new', 8);
    queue.add('y', 'new', 9);
    until(() => tasks.length === 6);
    queue.dispose();
    check(tasks.slice(4).every(t => t.cancel.is_cancelled()), 'Active tasks survived dispose');
    tasks[4].finish('late');
    queue.add('c', 'replacement', 6);
    check(results.length === 3, 'Delivered after dispose');
}

// Updating the first actor can invalidate the rest of a shared batch,
// including when a sibling already received its new value from memory.
for (const action of ['replace', 'invalidate', 'refresh', 'dispose']) {
    const results = [];
    const queue = new IconQueue((request, _cancel, finish) => finish(request),
        (target, value) => {
            results.push(target + '=' + value);
            if (target !== 'first')
                return;
            if (action === 'replace') {
                queue.remove('a', 'second');
                queue.add('b', 'new', 'second');
            } else if (action === 'invalidate') {
                queue.invalidate(new Set(['source']));
            } else if (action === 'refresh') {
                queue.cancelPending();
            } else {
                queue.dispose();
            }
        });
    queue.add('b', 'new', 'prime');
    until(() => results.length === 1);
    queue.add('a', 'old', 'first', 'source');
    queue.add('a', 'old', 'second', 'source');
    until(() => results.length >= 2);
    check(results.join(',') === 'prime=new,first=old' + (action === 'replace' ? ',second=new' : ''),
        'Obsolete delivery during ' + action);
    queue.dispose();
}

{
    const {queue, tasks, results} = fixture({timeout: 40});
    queue.add('a', 'slow', 1);
    until(() => results.length === 1);
    check(results[0][1] === null && tasks[0].cancel.is_cancelled(), 'Timeout fallback');
    queue.add('a', 'retry', 2);
    until(() => tasks.length === 2);
    tasks[0].finish('expired');
    tasks[1].finish('ok');
    check(results.length === 2 && results[1][1] === 'ok', 'Timeout retry');
    queue.dispose();
}

{
    const {queue, tasks, results} = fixture({limit: 2, byteLimit: 6});
    function load(key, bytes, request = key) {
        const index = tasks.length;
        queue.add(key, request, key);
        until(() => tasks.length === index + 1);
        tasks[index].finish(Gio.BytesIcon.new(new GLib.Bytes(new Uint8Array(bytes))));
    }
    load('a', 2);
    load('b', 2);
    queue.add('a', 'a', 2);
    load('c', 2);
    queue.add('a', 'a', 3);
    check(results.length === 5, 'Cache hits must update recency');
    load('b', 6);
    load('a', 2);
    load('file', 4, Gio.FileIcon.new(Gio.File.new_for_path('/tmp/queue-test.svg')));
    queue.cancelPending();
    load('file', 4);
    queue.add('a', 'a', 4);
    check(results.length === 10, 'Wrong byte accounting on refresh');
    queue.dispose();
}

{
    const {queue, tasks, results} = fixture();
    queue.add('blue', 1, 1, 'app');
    queue.add('other', 2, 2, 'unchanged');
    until(() => tasks.length === 2);
    tasks[0].finish('outdated');
    tasks[1].finish('stable');
    queue.add('pink', 3, 3, 'app');
    until(() => tasks.length === 3);
    queue.invalidate(new Set(['app']));
    check(tasks[2].cancel.is_cancelled(), 'Stale in-flight color survived replacement');
    queue.add('blue', 4, 4, 'app');
    queue.add('pink', 5, 5, 'app');
    queue.add('other', 6, 6, 'unchanged');
    check(results.length === 3 && results[2][1] === 'stable', 'Unrelated cache entry lost');
    until(() => tasks.length === 5);
    tasks[2].finish('obsolete');
    tasks[3].finish('fresh');
    tasks[4].finish('fresh');
    check(results.length === 5 && results.slice(3).every(x => x[1] === 'fresh'),
        'Invalidation affected unrelated jobs or delivered stale data');
    queue.dispose();
}

{
    const src = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 64, 64);
    src.fill(0x555555ff);
    const accent = {name: 'pink', dark: false};
    const sync = tint(src, accent);
    check(sync instanceof Gio.BytesIcon, 'Expected a converted icon');
    let cancelled = false;
    const cancel = new Gio.Cancellable();
    tintAsync(src, accent, cancel, () => cancelled = true);
    cancel.cancel();
    let asyncResult;
    tintAsync(src, accent, new Gio.Cancellable(), icon => asyncResult = icon);
    until(() => asyncResult !== undefined);
    check(!cancelled, 'Cancelled encoder delivered an icon');
    check(sync.get_bytes().equal(asyncResult.get_bytes()), 'PNG output changed');
}
print(`Icon queue and encoding: ${checks} checks passed`);
