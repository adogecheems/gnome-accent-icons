// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {IconDisplay} from './display.js';
import {createLocations} from './locations.js';
import {Textures} from './textures.js';

const indexLimit = 256;
const same = (icon, other) => icon === other || !!(icon && other && icon.equal(other));

export class IconBindings {
    constructor(queue, request) {
        this._queue = queue;
        this._request = request;
        this._locations = createLocations(this._track.bind(this), this._release.bind(this));
        this.entries = new Map();
        this.textures = new Textures();
        this._index = new Map();
        this._pngs = new WeakMap();
        this._unsettled = new Set();
        this._idle = 0;
        this._childSignal = St.Icon.find_property('first-child') ? 'notify::first-child' : 'actor-added';
    }

    observe() {
        this._locations.start();
    }

    _track(actor, id, previews) {
        if (this.entries.has(actor))
            return;

        const entry = {actor, id, source: actor.gicon, previews};
        this.entries.set(actor, entry);
        // An existing child may still show the previous source. Its
        // association lasts only until Shell supplies a fresh child.
        if (entry.source instanceof Gio.BytesIcon) {
            const existing = actor.get_first_child()?.content;
            if (existing instanceof St.ImageContent && !this._pngs.has(existing)) {
                entry.initial = existing;
                this._pngs.set(existing, new WeakRef(entry.source));
            }
            this._observeChild(entry);
        }
        entry.changed = actor.connect_after('notify::gicon', () => {
            const source = actor.gicon;
            if (source === entry.source)
                return;
            this._forgetInitial(entry);
            const old = this._input(entry);
            entry.source = source;
            if (same(old, this._input(entry))) {
                if (entry.result)
                    this.textures.paint(entry);
                else if (!entry.target && !entry.key)
                    this._start(entry);
                return;
            }
            this._cancel(entry);
            entry.display?.clear();
            entry.result = entry.identity = entry.key = null;
            if (source instanceof Gio.BytesIcon)
                this._observeChild(entry);
            this._start(entry);
        });
        entry.destroy = actor.connect('destroy', () => this._release(actor, false));
        this._start(entry, true);
    }

    _observeChild(entry) {
        const {actor} = entry;
        entry.display ??= new IconDisplay(actor, child => {
            this._forgetInitial(entry);
            const icon = actor.gicon;
            if (icon instanceof Gio.BytesIcon && child.content instanceof St.ImageContent)
                this._pngs.set(child.content, new WeakRef(icon));
            if (icon === entry.source && entry.result)
                this.textures.paint(entry);
        }, this._childSignal);
    }

    _forgetInitial(entry) {
        if (entry.initial) {
            this._pngs.delete(entry.initial);
            entry.initial = null;
        }
    }

    _input(entry) {
        // Prefer the original PNG if Shell reuses a decoded texture as a GIcon.
        return this._pngs.get(entry.source)?.deref() ?? entry.source;
    }

    _show(entry, result) {
        entry.result = result;
        if (result) {
            this._observeChild(entry);
            this.textures.paint(entry);
        } else {
            entry.display?.clear();
        }
    }

    _start(entry, initial = false) {
        const {actor, id, previews} = entry;
        const icon = this._input(entry);
        const saved = this._index.get(id);
        const previous = saved?.original ?? saved?.image?.deref();
        const matches = previous && same(icon, previous);
        if (matches) {
            const result = saved.result?.deref();
            if (result || !saved.result) {
                previews?.cancel(actor);
                entry.identity = saved.identity;
                entry.key = saved.key;
                this._show(entry, result);
                return;
            }
        }

        if (previews)
            previews.schedule(actor, () => this._request(entry, this._input(entry)));
        else if (initial && saved?.image && !matches)
            this._defer(entry);
        else
            this._request(entry, icon);
    }

    // A factory can replace the theme icon with its final image before it
    // returns. Do not recolor the intermediate source on each rebuild.
    _defer(entry) {
        this._unsettled.add(entry);
        if (this._idle)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            for (const pending of this._unsettled) {
                this._unsettled.delete(pending);
                this._start(pending);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancel(entry) {
        this._unsettled.delete(entry);
        if (entry.target) {
            this._queue.remove(entry.target.key, entry.target);
            entry.target = null;
        }
        this.textures.cancel(entry.actor);
    }

    _release(actor, restore = true) {
        const entry = this.entries.get(actor);
        if (!entry)
            return;
        this.entries.delete(actor);
        entry.previews?.cancel(actor);
        this._cancel(entry);
        actor.disconnect(entry.changed);
        actor.disconnect(entry.destroy);
        entry.display?.destroy(restore);
    }

    submit(entry, key = null, request = null) {
        this._cancel(entry);
        entry.key = key;
        entry.result = null;
        entry.identity = request?.identity;
        if (!request) {
            entry.display?.clear();
            return;
        }
        entry.target = {actor: entry.actor, key};
        this._queue.add(key, request, entry.target, request.identity);
    }

    deliver(target, result, cacheable) {
        const entry = this.entries.get(target.actor);
        if (entry?.target !== target)
            return;
        entry.target = null;
        // notify::gicon may still be frozen. Do not mark a discarded
        // completion as a hit when the new source has the same key.
        if (entry.source !== target.actor.gicon) {
            entry.key = null;
            return;
        }
        if (cacheable) {
            if (!this._index.has(entry.id) && this._index.size >= indexLimit)
                this._index.delete(this._index.keys().next().value);
            const icon = this._input(entry);
            // Retain light source descriptors without pinning PNGs or GPU textures.
            const saved = {id: entry.id, key: target.key, identity: entry.identity, result: result && new WeakRef(result)};
            if (icon instanceof Gio.BytesIcon || icon instanceof St.ImageContent)
                saved.image = new WeakRef(icon);
            else
                saved.original = icon;
            this._index.set(entry.id, saved);
        } else {
            entry.key = null;
            this._index.delete(entry.id);
        }
        this._show(entry, result);
    }

    invalidatePreviews() {
        this._index.clear();
        for (const entry of this.entries.values())
            entry.key = null;
    }

    refresh(matches = null) {
        if (matches) {
            for (const [id, saved] of this._index) {
                if (matches(saved))
                    this._index.delete(id);
            }
        }
        // Source, theme and color changes invalidate the key before refresh.
        // A matching rule or file change invalidates only its own entries.
        for (const entry of this.entries.values()) {
            if (matches ? !matches(entry) : entry.key)
                continue;
            entry.key = null;
            if (!entry.previews?.has(entry.actor))
                this._request(entry, this._input(entry));
        }
    }

    artworkChanged(ids) {
        this._queue.invalidate(ids);
        this.refresh(entry => ids.has(entry.identity));
    }

    destroy() {
        if (this._idle)
            GLib.Source.remove(this._idle);
        this._locations.clear();
        for (const actor of this.entries.keys())
            this._release(actor);
        this.textures.clear();
        this._index.clear();
    }
}
