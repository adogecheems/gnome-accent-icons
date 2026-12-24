// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// Overlap native loading and encoding, starting at most one job per idle
// dispatch. Only completed results enter the cache, never actor references.
export class IconQueue {
    constructor(load, apply, {limit = 256, timeout = 4000, byteLimit = 12 * 1024 * 1024} = {}) {
        this._load = load;
        this._apply = apply;
        this._limit = limit;
        this._byteLimit = byteLimit;
        this._bytes = 0;
        this._timeout = timeout;
        this._results = new Map();
        this._jobs = new Map();
        this._delivering = new Set();
        this._idle = 0;
        this._active = 0;
    }

    add(key, request, target, identity = key) {
        if (!this._load)
            return;
        if (this._results.has(key)) {
            const result = this._results.get(key);
            this._results.delete(key);
            this._results.set(key, result);
            this._deliver(target, result.value);
            return;
        }
        let job = this._jobs.get(key);
        if (!job) {
            job = {key, request, identity, targets: new Set()};
            this._jobs.set(key, job);
        }
        job.targets.add(target);
        this._schedule();
    }

    remove(key, target) {
        // Applying one result can synchronously change a sibling icon or
        // exclude it. Its batch may have left _jobs but still be iterating.
        for (const batch of this._delivering) {
            if (batch.key === key)
                batch.targets.delete(target);
        }
        const job = this._jobs.get(key);
        if (!job)
            return;
        job.targets.delete(target);
        if (job.targets.size)
            return;
        this._cancelJob(job);
    }

    _cancelJob(job) {
        this._jobs.delete(job.key);
        job.targets.clear();
        if (job.cancel) {
            GLib.Source.remove(job.timer);
            this._active--;
            job.cancel.cancel();
            this._schedule();
        }
    }

    _deliver(target, result) {
        try {
            this._apply(target, result);
        } catch (error) {
            console.debug(`Accent Icons: ${error.message}`);
        }
    }

    _schedule() {
        if (!this._load || this._jobs.size === this._active || this._idle || this._active >= 2)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            for (const job of this._jobs.values()) {
                if (job.cancel)
                    continue;
                this._start(job);
                break;
            }
            this._schedule();
            return GLib.SOURCE_REMOVE;
        });
    }

    _start(job) {
        this._active++;
        job.cancel = new Gio.Cancellable();
        const finish = (result, cache = true) => {
            if (this._jobs.get(job.key) !== job)
                return;
            if (job.timer)
                GLib.Source.remove(job.timer);
            this._active--;
            this._jobs.delete(job.key);
            if (cache) {
                const bytes = result instanceof Gio.BytesIcon ? result.get_bytes().get_size() : 0;
                const transient = job.request instanceof Gio.FileIcon;
                this._results.set(job.key, {value: result, bytes, transient, identity: job.identity});
                this._bytes += bytes;
                while (this._results.size > this._limit || this._bytes > this._byteLimit) {
                    const oldest = this._results.keys().next().value;
                    this._bytes -= this._results.get(oldest).bytes;
                    this._results.delete(oldest);
                }
            }
            this._delivering.add(job);
            for (const target of job.targets)
                this._deliver(target, result);
            this._delivering.delete(job);
            job.targets.clear();
            this._schedule();
        };
        job.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._timeout, () => {
            job.timer = 0;
            finish(null, false);
            job.cancel.cancel();
            return GLib.SOURCE_REMOVE;
        });
        try {
            this._load(job.request, job.cancel, finish);
        } catch (error) {
            console.debug(`Accent Icons: ${error.message}`);
            finish(null, false);
        }
    }

    invalidate(identities) {
        for (const job of this._delivering) {
            if (identities.has(job.identity))
                job.targets.clear();
        }
        for (const job of this._jobs.values()) {
            if (identities.has(job.identity))
                this._cancelJob(job);
        }
        for (const [key, result] of this._results) {
            if (identities.has(result.identity)) {
                this._results.delete(key);
                this._bytes -= result.bytes;
            }
        }
    }

    cancelPending() {
        for (const job of this._delivering)
            job.targets.clear();
        if (this._idle)
            GLib.Source.remove(this._idle);
        this._idle = 0;
        // Paths may be overwritten without a change to the icon theme.
        for (const [key, result] of this._results) {
            if (result.transient) {
                this._results.delete(key);
                this._bytes -= result.bytes;
            }
        }
        // Invalidate identities before cancelling. A late callback must
        // never complete a newer request with the same key.
        const jobs = this._jobs;
        this._jobs = new Map();
        this._active = 0;
        for (const job of jobs.values()) {
            if (job.timer)
                GLib.Source.remove(job.timer);
            job.targets.clear();
            job.cancel?.cancel();
        }
    }

    dispose() {
        this._load = this._apply = null;
        this.cancelPending();
        this._results.clear();
        this._bytes = 0;
    }
}
