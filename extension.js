// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import {BaseIcon} from 'resource:///org/gnome/shell/ui/iconGrid.js';
import {schemaId, systemColors, readAccent} from './options.js';
import {observeLocations} from './locations.js';
import {IconQueue} from './queue.js';
import {ArtworkWatch, SourceCache, iconKey, fileKey, isAppPng, isInstalledIcon} from './sources.js';
import {artworkKey, cacheKey, DiskCache} from './cache.js';
import {tintAsync} from './tint.js';

// The Shell owns the source icon. Keep it alive and observe changes without
// writing to gicon, so that restoring the view always reveals the latest source.
function createView(result) {
    const stack = new St.Widget({layout_manager: new Clutter.BinLayout()});
    const output = new St.Icon({gicon: result});
    // GNOME still uses the source for drag coordinates and animates it
    // when creating a folder. Keep it mapped, without painting it twice.
    const input = new St.Bin({opacity: 0});
    stack.add_child(input);
    stack.add_child(output);
    let bindings = null;
    let iconSize = 0;
    let scale = 0;
    return {
        output,
        get attached() {
            return !!bindings;
        },
        fits(source, scaleFactor) {
            // Shell measures the first grid item immediately after trying
            // each size. A resized St.Icon can still report the old texture's
            // dimensions until the next frame, skewing the entire page.
            return iconSize > 0 && iconSize === source.icon_size &&
                output.icon_size === iconSize && scale === scaleFactor;
        },
        attach(source, bin, scaleFactor) {
            iconSize = source.icon_size;
            scale = scaleFactor;
            bindings = ['icon-size', 'scale-x', 'scale-y'].map(name =>
                source.bind_property(name, output, name, GObject.BindingFlags.SYNC_CREATE));
            bin.child = stack;
            input.child = source;
        },
        detach() {
            bindings?.forEach(binding => binding.unbind());
            bindings = null;
            input.child = null;
        },
        destroy() {
            if (this.attached) {
                const source = input.child;
                const bin = stack.get_parent();
                this.detach();
                if (source && bin instanceof St.Bin && bin.child === stack)
                    bin.child = source;
            }
            stack.destroy();
        },
    };
}

export default class AccentIcons extends Extension {
    enable() {
        this._system = systemColors();
        if (!this._system)
            return;
        this._settings = this.getSettings(schemaId);
        this._icons = new Map();
        this._byteKeys = new WeakMap();
        this._sources = new SourceCache();
        this._watch = new ArtworkWatch(changed => {
            this._queue?.invalidate(changed);
            this._theme = St.IconTheme.new();
            for (const [source, entry] of this._icons) {
                if (changed.has(entry.identity))
                    this._request(source, entry);
            }
        });
        this._context = St.ThemeContext.get_for_stage(global.stage);
        this._cache = St.TextureCache.get_default();
        this._disk = new DiskCache(Gio.File.new_for_path(GLib.get_user_cache_dir()).get_child(this.uuid));
        this._themeSignal = this._cache.connect('icon-theme-changed', () => this._refresh(true));
        this._scaleSignal = this._context.connect('notify::scale-factor', () => this._refresh());
        this._systemSignal = this._system.connect('changed', (_s, key) => {
            if (key === 'accent-color' || key === 'color-scheme')
                this._refresh();
        });
        this._appSignal = this._settings.connect('changed::excluded', () => this._updateExclusions());
        this._excluded = new Set(this._settings.get_strv('excluded'));
        this._reset();

        const extension = this;
        this._hooks = new InjectionManager();
        this._hooks.overrideMethod(BaseIcon.prototype, '_createIconTexture', original =>
            function (...args) {
                // Shell must still run its icon factory (the artwork may
                // have changed). Recycle only our presentation, never the
                // previous source or a pending asynchronous result.
                const old = this.icon;
                const entry = extension._icons?.get(old);
                // Keep in-flight work alive until the replacement has had
                // a chance to subscribe to the same queue item.
                if (entry)
                    entry.replacing = true;
                const spare = entry?.view;
                if (spare) {
                    spare.detach();
                    entry.view = null;
                }
                try {
                    const result = original.apply(this, args);
                    if (extension._icons)
                        extension._observe(this, spare);
                    return result;
                } finally {
                    if (entry) {
                        entry.replacing = false;
                        if (!extension._icons?.has(old))
                            extension._queue?.remove(entry.key, old);
                    }
                    if (spare && !spare.attached)
                        spare.destroy();
                }
            });
        const observe = observeLocations(this._hooks, this._track.bind(this), this._release.bind(this));
        const stack = [global.stage];
        while (stack.length) {
            const actor = stack.pop();
            if (actor instanceof BaseIcon)
                this._observe(actor);
            else {
                observe(actor);
                stack.push(...actor.get_children());
            }
        }
    }

    _observe(base, spare = null) {
        try {
            let owner = base.get_parent();
            while (owner && owner.icon !== base)
                owner = owner.get_parent();
            if (owner instanceof AppIcon) {
                this._track(base.icon, owner.app.get_id(), false, spare);
            } else if (owner?.provider?.id === 'applications' && owner.metaInfo?.id?.endsWith('.desktop')) {
                this._track(base.icon, owner.metaInfo.id, false, spare);
            } else if (owner?.view?._orderedItems && base.icon instanceof St.Widget) {
                // Folder previews contain one bin for each miniature.
                const apps = owner.view._orderedItems;
                for (const [i, bin] of base.icon.get_children().entries()) {
                    const app = apps[i]?.app;
                    if (app && bin instanceof St.Bin)
                        this._track(bin.child, app.get_id());
                }
            }
        } catch (error) {
            console.debug(`Accent Icons: ${error.message}`);
        }
    }

    _track(source, id, direct = false, spare = null) {
        if (!id || !this._icons || !(source instanceof St.Icon) || this._icons.has(source))
            return;
        const bin = direct ? null : source.get_parent();
        if (!direct && (!(bin instanceof St.Bin) || bin.child !== source))
            return;
        // Window and drag icons have layout constraints or input handlers.
        // Keep their actor in place and remember the latest external icon.
        const entry = {bin, id, view: null, key: null, direct, original: source.gicon, written: null};
        entry.changed = source.connect('notify::gicon', () => {
            const current = source.gicon;
            if (current && (entry.written ?? entry.original)?.equal(current))
                return;
            entry.original = current;
            entry.written = null;
            this._request(source, entry);
        });
        entry.destroy = source.connect('destroy', () => {
            if (!entry.replacing)
                this._queue?.remove(entry.key, source);
            this._icons.delete(source);
        });
        this._icons.set(source, entry);
        // A synchronous cache hit can keep the existing output actor.
        entry.spare = spare;
        this._request(source, entry);
        entry.spare = null;
    }

    _release(source) {
        const entry = this._icons?.get(source);
        if (!entry)
            return;
        this._icons.delete(source);
        this._queue?.remove(entry.key, source);
        source.disconnect(entry.changed);
        source.disconnect(entry.destroy);
        if (entry.direct && entry.written && source.gicon && entry.written.equal(source.gicon))
            source.gicon = entry.original;
        entry.view?.destroy();
    }

    _updateExclusions() {
        const previous = this._excluded;
        this._excluded = new Set(this._settings.get_strv('excluded'));
        for (const [source, entry] of this._icons) {
            if (previous.has(entry.id) !== this._excluded.has(entry.id))
                this._request(source, entry);
        }
    }

    _refresh(themeChanged = false) {
        if (themeChanged) {
            this._theme = null;
            this._watch.clear();
            this._sources.clear();
            this._queue?.dispose();
            this._queue = null;
        } else {
            this._queue?.cancelPending();
        }
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            this._timer = 0;
            this._reset();
            return GLib.SOURCE_REMOVE;
        });
    }

    _reset() {
        this._theme ??= St.IconTheme.new();
        this._accent = readAccent(this._system);
        this._size = Math.min(384, Math.max(160, 128 * this._context.scale_factor));
        this._queue ??= new IconQueue(this._load.bind(this), this._show.bind(this));
        for (const [source, entry] of this._icons)
            this._request(source, entry);
    }

    _request(source, entry) {
        const icon = entry.original;
        const identity = this._accent && !this._excluded.has(entry.id)
            ? iconKey(icon, this._byteKeys) : null;
        entry.identity = identity;
        const {name, dark} = this._accent ?? {};
        const appPng = identity && icon instanceof Gio.BytesIcon &&
            entry.id.endsWith('.desktop') && isAppPng(icon, this._size);
        const key = identity ? `${this._size}:${name}:${dark}:${appPng ? 'app:' : ''}${identity}` : null;
        if (entry.key !== key) {
            this._queue?.remove(entry.key, source);
            entry.key = key;
        }
        if (!key) {
            this._show(source, null);
            return;
        }
        if (this._timer)
            return;
        // Persistence for normalized PNGs is limited to application icons.
        // Dynamic locations and incidental in-memory pictures stay transient.
        this._queue?.add(key, appPng ? {appPng: icon} : icon, source, identity);
    }

    _show(source, result) {
        const entry = this._icons.get(source);
        if (!entry)
            return;
        if (entry.direct) {
            if (result && !result.equal(source.gicon)) {
                entry.written = result;
                source.gicon = result;
            } else if (!result && entry.written) {
                entry.written = null;
                source.gicon = entry.original;
            }
            return;
        }
        if (!result) {
            entry.view?.destroy();
            entry.view = null;
        } else if (entry.view || entry.bin.child === source) {
            const scale = this._context.scale_factor;
            const reusable = entry.spare?.fits(source, scale);
            const view = entry.view ?? (reusable ? entry.spare : createView(result));
            if (!result.equal(view.output.gicon))
                view.output.gicon = result;
            if (!view.attached)
                view.attach(source, entry.bin, scale);
            entry.view = view;
        }
    }

    async _load(request, cancel, finish) {
        const icon = request.appPng ?? request;
        const size = this._size, accent = this._accent;
        const disk = this._disk, sources = this._sources;
        const bytes = icon instanceof Gio.BytesIcon;
        const themed = icon instanceof Gio.ThemedIcon || isInstalledIcon(icon);
        try {
            const info = bytes ? null : this._theme.lookup_by_gicon(icon, size, St.IconLookupFlags.FORCE_SIZE);
            if (!bytes && (!info || info.is_symbolic())) {
                finish(null, false);
                return;
            }

            // The source is independent of the accent. Use the resolved
            // artwork instead of the name to detect in-place theme updates.
            let art = null;
            const path = info?.get_filename?.();
            const identity = path ? iconKey(icon) : null;
            if (path)
                this._watch.track(path, identity);
            if (themed) {
                art = await fileKey(path, cancel, this._watch, identity);
                if (art)
                    art += `:${info.get_base_size?.() ?? 0}:${info.get_base_scale?.() ?? 1}`;
            } else if (bytes)
                art = iconKey(icon, this._byteKeys);
            if (cancel.is_cancelled())
                return;

            const sourceKey = art ? `${size}:${art}` : null;
            const persistent = themed || !!request.appPng;
            let key = art && persistent ? artworkKey(art, size, accent) : null;
            if (key) {
                const cached = await disk.get(key, cancel);
                if (cancel.is_cancelled())
                    return;
                if (cached !== undefined) {
                    finish(cached);
                    return;
                }
            }

            let input = sourceKey ? sources.get(sourceKey) : null;
            if (!input) {
                input = await this._decode(icon, info, size, cancel);
                if (cancel.is_cancelled())
                    return;
                if (sourceKey)
                    sources.put(sourceKey, input);
            }
            if (themed && !key) {
                // Embedded resources and large themes may not have a
                // small native file. Preserve the exact pixel fallback.
                key = cacheKey(input, accent);
                const cached = await disk.get(key, cancel);
                if (cancel.is_cancelled())
                    return;
                if (cached !== undefined) {
                    finish(cached);
                    return;
                }
            }
            tintAsync(input, accent, cancel, (result, valid = true) => {
                finish(result, valid);
                if (valid && key)
                    disk.put(key, result);
            });
        } catch (error) {
            if (!cancel.is_cancelled()) {
                console.debug(`Accent Icons: ${error.message}`);
                finish(null, false);
            }
        }
    }

    _decode(icon, info, size, cancel) {
        return new Promise((resolve, reject) => {
            const done = (_source, task) => {
                try {
                    resolve(info ? info.load_icon_finish(task)
                        : GdkPixbuf.Pixbuf.new_from_stream_finish(task));
                } catch (error) {
                    reject(error);
                }
            };
            if (info) {
                info.load_icon_async(cancel, done);
            } else {
                const stream = Gio.MemoryInputStream.new_from_bytes(icon.get_bytes());
                GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, size, size, true, cancel, done);
            }
        });
    }

    disable() {
        if (!this._system)
            return;
        this._hooks.clear();
        this._settings.disconnect(this._appSignal);
        this._system.disconnect(this._systemSignal);
        this._cache.disconnect(this._themeSignal);
        this._context.disconnect(this._scaleSignal);
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
        this._queue?.dispose();
        this._watch.clear();
        this._watch = null;
        this._disk.dispose();
        this._disk = null;
        for (const source of this._icons.keys())
            this._release(source);
        this._icons = null;
        this._byteKeys = null;
        this._sources.clear();
        this._sources = null;
        this._queue = null;
        this._hooks = null;
        this._theme = null;
        this._settings = null;
        this._system = null;
        this._context = null;
        this._cache = null;
        this._accent = null;
        this._excluded = null;
    }
}
