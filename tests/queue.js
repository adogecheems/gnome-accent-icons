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
    until(() => tasks[0].cancel.is_cancelled());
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

// Replacing a view in the same frame must not restart native decoding.
{
    const {queue, tasks, results} = fixture();
    queue.add('app', 'png', 1);
    until(() => tasks.length === 1);
    queue.remove('app', 1);
    queue.add('app', 'png', 2);
    queue.add('other', 'png', 3);
    until(() => tasks.length >= 2);
    check(!tasks[0].cancel.is_cancelled(), 'Lost shared work on actor replacement');
    tasks[0].finish('ready');
    check(results.length === 1 && results[0][0] === 2, 'Wrong owner after actor replacement');
    queue.dispose();
}

// A settings change while delivering a result can synchronously submit
// the same key again. Do not reuse its old value or lose the new idle source.
{
    const results = [];
    const queue = new IconQueue((request, _cancel, done) => done(request),
        (target, value, cacheable) => {
            results.push([target, value, cacheable]);
            if (target === 1) {
                queue.clear();
                queue.add('app', 'fresh', 3);
            }
        });
    queue.add('app', 'old', 1);
    queue.add('app', 'old', 2);
    until(() => results.length >= 2);
    queue.add('app', 'unused', 4);
    check(results.map(([target]) => target).join() === '1,3,4', 'Obsolete or missing delivery after clear');
    check(results[1][1] === 'fresh' && results[2][1] === 'fresh', 'Cleared result reappeared');
    check(results.every(([, , cacheable]) => cacheable), 'Lost the cacheable flag');
    queue.dispose();
}

{
    const {queue, tasks, results} = fixture();
    queue.add('app', 'old', 1);
    until(() => tasks.length === 1);
    queue.clear();
    check(tasks[0].cancel.is_cancelled(), 'Clearing did not cancel active work');
    queue.add('app', 'replacement', 2);
    tasks[0].finish('expired');
    until(() => tasks.length === 2);
    tasks[1].finish('valid');
    check(results.length === 1 && results[0][1] === 'valid', 'Late completion crossed a clear');
    queue.dispose();
}

// Gio cancellation is synchronous. Resubmitting the same key during a
// cancellation must neither reuse the old task nor lose its replacement.
{
    const {queue, tasks, results} = fixture();
    queue.add('a', 'old', 1);
    queue.add('b', 'old', 2);
    until(() => tasks.length === 2);
    tasks[0].cancel.connect(() => queue.add('b', 'fresh', 3));
    queue.cancelPending();
    check(tasks[1].cancel.is_cancelled(), 'Second job survived cancellation');
    tasks[1].finish('stale');
    until(() => tasks.length === 3);
    tasks[2].finish(tasks[2].request);
    check(results.length === 1 && results[0].join() === '3,fresh', 'Lost job submitted during cancellation');
    queue.dispose();
}

{
    const results = [];
    const queue = new IconQueue((request, _cancel, done) => {
        if (request === 'error')
            throw new Error('simulated synchronous decode failure');
        done(request);
    }, (_target, value, cacheable) => results.push({value, cacheable}));
    queue.add('app', 'error', 1);
    until(() => results.length === 1);
    check(results[0].value === null && !results[0].cacheable, 'Failure reported as a reusable result');
    queue.add('app', 'retry', 1);
    until(() => results.length === 2);
    check(results[1].value === 'retry' && results[1].cacheable, 'Retry was not cached');
    queue.dispose();
}

{
    const {queue, tasks} = fixture();
    const icon = Gio.FileIcon.new(Gio.File.new_for_path('/tmp/queue-test.svg'));
    queue.add('file', {icon}, 1);
    until(() => tasks.length === 1);
    tasks[0].finish('old');
    queue.cancelPending();
    queue.add('file', {icon}, 2);
    until(() => tasks.length === 2);
    queue.dispose();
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
    load('file', 4, {icon: Gio.FileIcon.new(Gio.File.new_for_path('/tmp/queue-test.svg'))});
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
