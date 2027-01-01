// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import St from 'gi://St';

const maxTextures = 256;
const maxBytes = 16 * 1024 * 1024;

// Decode a colored PNG once per display size. The temporary loader never
// enters the stage or participates in layout.
export class Textures {
    constructor() {
        this._entries = new WeakMap();
        this._lru = new Set();
        this._pending = new Map();
        this._bytes = 0;
    }

    _size(actor) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const resourceScale = actor.get_resource_scale();
        const size = actor.icon_size;
        return {key: `${size}:${scale}:${resourceScale}`, size, scale, resourceScale};
    }

    paint(entry) {
        const {actor, result: png} = entry;
        const {key, size, scale, resourceScale} = this._size(actor);
        const entries = this._entries.get(png) ?? new Map();
        let job = entries.get(key);
        const pending = this._pending.get(actor);
        if (pending && pending !== job)
            this.cancel(actor);
        if (job?.image) {
            this._lru.delete(job);
            this._lru.add(job);
            entry.display.show(job.image);
            return;
        }
        if (!job) {
            if (size <= 0)
                return;
            const loader = St.TextureCache.get_default().load_gicon(null, png, size, scale, resourceScale);
            if (!loader) {
                entry.display.clear();
                return;
            }
            this._entries.set(png, entries);
            job = {entries, key, loader, targets: new Map()};
            entries.set(key, job);
            job.ready = loader.connect('notify::content', () => this._finish(job, loader.content));
            job.timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
                job.timeout = 0;
                this._finish(job, null);
                return GLib.SOURCE_REMOVE;
            });
        }
        if (pending !== job) {
            job.targets.set(actor, entry);
            this._pending.set(actor, job);
        }
        if (job.loader.content) {
            this._finish(job, job.loader.content);
        } else if (entry.previews || actor.mapped) {
            // A native child can become ready while a new size is decoding.
            // Use the same artwork until the exact texture is available.
            for (const cached of entries.values()) {
                if (cached.image) {
                    entry.display.show(cached.image);
                    break;
                }
            }
        }
    }

    _finish(job, image) {
        const {loader, targets, entries, key} = job;
        job.loader = null;
        if (job.timeout)
            GLib.Source.remove(job.timeout);
        loader.disconnect(job.ready);
        loader.destroy();
        entries.delete(key);
        if (image)
            this._insert(entries, key, image);
        // Showing one texture may synchronously release another target.
        for (const [actor, entry] of targets) {
            this._pending.delete(actor);
            if (actor.gicon !== entry.source)
                continue;
            if (!image)
                entry.display.clear();
            else if (key === this._size(actor).key)
                entry.display.show(image);
            else
                this.paint(entry);
        }
    }

    cancel(actor) {
        const job = this._pending.get(actor);
        if (!job)
            return;
        this._pending.delete(actor);
        job.targets.delete(actor);
        if (!job.targets.size && job.loader)
            this._finish(job, null);
    }

    _insert(entries, key, image) {
        const texture = image.get_texture();
        if (!texture)
            return;
        const bytes = texture.get_width() * texture.get_height() * 4;
        if (!bytes || bytes > maxBytes)
            return;
        const record = {entries, key, image, bytes};
        entries.set(key, record);
        this._lru.add(record);
        this._bytes += bytes;
        while (this._lru.size > maxTextures || this._bytes > maxBytes) {
            const oldest = this._lru.values().next().value;
            this._lru.delete(oldest);
            oldest.entries.delete(oldest.key);
            this._bytes -= oldest.bytes;
        }
    }

    clear() {
        for (const actor of this._pending.keys())
            this.cancel(actor);
        this._lru.clear();
        this._entries = new WeakMap();
        this._bytes = 0;
    }
}
