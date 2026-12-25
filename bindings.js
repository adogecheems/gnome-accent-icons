// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import St from 'gi://St';

import {IconDisplay} from './display.js';
import {createLocations} from './locations.js';
import {Textures} from './textures.js';

const previewLimit = 128;

export class IconBindings {
    constructor(queue, request) {
        this._queue = queue;
        this._request = request;
        this._locations = createLocations(this._track.bind(this), this._release.bind(this));
        this.entries = new Map();
        this.textures = new Textures();
        this._index = new Map();
        this._pngs = new WeakMap();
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
        const existing = entry.source instanceof Gio.BytesIcon && actor.get_first_child()?.content;
        if (existing instanceof St.ImageContent && !this._pngs.has(existing)) {
            entry.initial = existing;
            this._pngs.set(existing, new WeakRef(entry.source));
        }
        entry.display = new IconDisplay(actor, child => {
            this._forgetInitial(entry);
            const icon = actor.gicon;
            if (icon instanceof Gio.BytesIcon && child.content instanceof St.ImageContent)
                this._pngs.set(child.content, new WeakRef(icon));
            if (icon === entry.source && entry.result)
                this.textures.paint(entry);
        }, this._childSignal);

        entry.changed = actor.connect_after('notify::gicon', () => {
            if (actor.gicon === entry.source)
                return;
            this._forgetInitial(entry);
            this._cancel(entry);
            entry.display.clear();
            entry.source = actor.gicon;
            entry.result = null;
            this._start(entry);
        });
        entry.destroy = actor.connect('destroy', () => this._release(actor));
        this._start(entry);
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

    _start(entry) {
        const {actor, id, previews} = entry;
        const icon = this._input(entry);
        if (!previews) {
            this._request(entry, icon);
            return;
        }

        const saved = this._index.get(id);
        const previous = saved?.original ?? saved?.image?.deref();
        if (previous && icon?.equal(previous)) {
            const result = saved.result?.deref();
            const image = result && this.textures.lookup(actor, result);
            if (image || !saved.result) {
                previews.cancel(actor);
                entry.identity = saved.identity;
                entry.result = result;
                if (image)
                    entry.display.show(image);
                return;
            }
        }

        previews.schedule(actor, () => this._request(entry, this._input(entry)));
    }

    _cancel(entry) {
        if (entry.target) {
            this._queue.remove(entry.target.key, entry.target);
            entry.target = null;
        }
        this.textures.cancel(entry.actor);
    }

    _release(actor) {
        const entry = this.entries.get(actor);
        if (!entry)
            return;
        this.entries.delete(actor);
        entry.previews?.cancel(actor);
        this._cancel(entry);
        actor.disconnect(entry.changed);
        actor.disconnect(entry.destroy);
        entry.display.destroy();
    }

    submit(entry, key = null, request = null) {
        this._cancel(entry);
        entry.result = null;
        entry.identity = request?.identity;
        if (!request) {
            entry.display.clear();
            return;
        }
        entry.target = {actor: entry.actor, key};
        this._queue.add(key, request, entry.target, request.identity);
    }

    deliver(target, result, cacheable) {
        const entry = this.entries.get(target.actor);
        if (entry?.target !== target || entry.source !== target.actor.gicon)
            return;
        entry.target = null;
        entry.result = result;
        if (cacheable) {
            if (!this._index.has(entry.id) && this._index.size >= previewLimit)
                this._index.delete(this._index.keys().next().value);
            const icon = this._input(entry);
            // Retain light source descriptors without pinning PNGs or GPU textures.
            const saved = {identity: entry.identity, result: result && new WeakRef(result)};
            if (icon instanceof Gio.BytesIcon || icon instanceof St.ImageContent)
                saved.image = new WeakRef(icon);
            else
                saved.original = icon;
            this._index.set(entry.id, saved);
        } else {
            this._index.delete(entry.id);
        }
        if (result)
            this.textures.paint(entry);
        else
            entry.display.clear();
    }

    invalidatePreviews() {
        this._index.clear();
    }

    refresh(matches = null) {
        for (const entry of this.entries.values()) {
            if (matches && !matches(entry))
                continue;
            if (!entry.previews?.has(entry.actor))
                this._request(entry, this._input(entry));
        }
    }

    artworkChanged(ids) {
        this.invalidatePreviews();
        this._queue.invalidate(ids);
        this.refresh(entry => ids.has(entry.identity));
    }

    destroy() {
        this._locations.clear();
        for (const actor of this.entries.keys())
            this._release(actor);
        this.textures.clear();
        this._index.clear();
    }
}
