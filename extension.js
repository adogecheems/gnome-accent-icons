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
import {IconQueue} from './queue.js';
import {tint} from './tint.js';

// The Shell owns the source icon. Keep it alive and observe changes without
// writing to gicon, so that restoring the view always reveals the latest source.
function createView(source, bin, result) {
    const stack = new St.Widget({layout_manager: new Clutter.BinLayout()});
    const output = new St.Icon({gicon: result});
    const size = source.bind_property('icon-size', output, 'icon-size', GObject.BindingFlags.SYNC_CREATE);
    const input = new St.Bin({visible: false});
    stack.add_child(input);
    stack.add_child(output);
    bin.child = stack;
    input.child = source;
    return {
        output,
        destroy() {
            size.unbind();
            if (input.child === source) {
                input.child = null;
                if (bin.child === stack)
                    bin.child = source;
            }
            // The stack owns both the hidden input bin and the display icon.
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
        this._nextKey = 0;
        this._context = St.ThemeContext.get_for_stage(global.stage);
        this._cache = St.TextureCache.get_default();
        this._themeSignal = this._cache.connect('icon-theme-changed', () => this._refresh());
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
                // Release a previous presentation before Shell replaces its
                // icon on resize. Ordinary actor destruction owns the stack.
                if (extension._icons?.has(this.icon))
                    extension._show(this.icon, null);
                const result = original.apply(this, args);
                if (extension._icons)
                    extension._observe(this);
                return result;
            });
        const stack = [global.stage];
        while (stack.length) {
            const actor = stack.pop();
            if (actor instanceof BaseIcon)
                this._observe(actor);
            else
                stack.push(...actor.get_children());
        }
    }

    _observe(base) {
        try {
            let owner = base.get_parent();
            while (owner && owner.icon !== base)
                owner = owner.get_parent();
            if (owner instanceof AppIcon) {
                this._track(base.icon, owner.app.get_id());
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

    _track(source, id) {
        if (!(source instanceof St.Icon) || this._icons.has(source))
            return;
        const bin = source.get_parent();
        if (!(bin instanceof St.Bin) || bin.child !== source)
            return;
        const entry = {bin, id, view: null, key: null};
        entry.changed = source.connect('notify::gicon', () => this._request(source, entry));
        entry.destroy = source.connect('destroy', () => {
            this._queue?.remove(entry.key, source);
            this._icons.delete(source);
        });
        this._icons.set(source, entry);
        this._request(source, entry);
    }

    _updateExclusions() {
        const previous = this._excluded;
        this._excluded = new Set(this._settings.get_strv('excluded'));
        for (const [source, entry] of this._icons) {
            if (previous.has(entry.id) !== this._excluded.has(entry.id))
                this._request(source, entry);
        }
    }

    _refresh() {
        this._queue?.dispose();
        this._queue = null;
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            this._timer = 0;
            this._reset();
            return GLib.SOURCE_REMOVE;
        });
    }

    _reset() {
        this._accent = readAccent(this._system);
        this._theme = St.IconTheme.new();
        this._size = Math.min(384, Math.max(160, 128 * this._context.scale_factor));
        this._queue = new IconQueue(this._load.bind(this), this._show.bind(this));
        for (const [source, entry] of this._icons)
            this._request(source, entry);
    }

    _request(source, entry) {
        this._queue?.remove(entry.key, source);
        const icon = source.gicon;
        // Use object identity for in-memory icons. Serializing them would
        // keep large copies of the input PNGs in the string keys.
        if (icon instanceof Gio.BytesIcon) {
            if (!this._byteKeys.has(icon))
                this._byteKeys.set(icon, ++this._nextKey);
            entry.key = this._byteKeys.get(icon);
        } else {
            entry.key = icon instanceof Gio.ThemedIcon || icon instanceof Gio.FileIcon
                ? icon.to_string() : null;
        }
        if (!entry.key || !this._accent || this._excluded.has(entry.id)) {
            this._show(source, null);
            return;
        }
        this._queue?.add(entry.key, icon, source);
    }

    _show(source, result) {
        const entry = this._icons.get(source);
        if (!entry)
            return;
        if (!result) {
            entry.view?.destroy();
            entry.view = null;
        } else if (entry.view) {
            entry.view.output.gicon = result;
        } else if (entry.bin.child === source) {
            entry.view = createView(source, entry.bin, result);
        }
    }

    _load(icon, cancel, finish) {
        const done = (source, task) => {
            try {
                const input = source ? source.load_icon_finish(task)
                    : GdkPixbuf.Pixbuf.new_from_stream_finish(task);
                if (!cancel.is_cancelled())
                    finish(tint(input, this._accent));
            } catch (error) {
                if (!cancel.is_cancelled()) {
                    console.debug(`Accent Icons: ${error.message}`);
                    finish(null, false);
                }
            }
        };
        if (icon instanceof Gio.BytesIcon) {
            const stream = Gio.MemoryInputStream.new_from_bytes(icon.get_bytes());
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, this._size, this._size,
                true, cancel, (_stream, task) => done(null, task));
            return;
        }
        const info = this._theme.lookup_by_gicon(icon, this._size, St.IconLookupFlags.FORCE_SIZE);
        if (!info || info.is_symbolic())
            finish(null, false);
        else
            info.load_icon_async(cancel, done);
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
        for (const [source, entry] of this._icons) {
            source.disconnect(entry.changed);
            source.disconnect(entry.destroy);
            entry.view?.destroy();
        }
        this._icons = null;
        this._byteKeys = null;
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
