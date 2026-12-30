// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Artwork} from './artwork.js';
import {IconBindings} from './bindings.js';
import {readAccent, systemColors} from './options.js';
import {IconQueue} from './queue.js';
import {iconKey, isAppPng} from './sources.js';

export default class AccentIcons extends Extension {
    enable() {
        this._system = systemColors();
        if (!this._system)
            return;

        this._settings = this.getSettings();
        this._context = St.ThemeContext.get_for_stage(global.stage);
        this._artwork = new Artwork(this.uuid, ids => this._icons.artworkChanged(ids));
        this._queue = new IconQueue(this._artwork.load.bind(this._artwork),
            (actor, result, valid) => this._icons.deliver(actor, result, valid));
        this._icons = new IconBindings(this._queue, this._request.bind(this));
        this._byteKeys = new WeakMap();
        this._imageSerial = 0;
        this._excluded = new Set(this._settings.get_strv('excluded'));

        this._settings.connectObject('changed::excluded', () => this._updateExclusions(), this);
        St.TextureCache.get_default().connectObject('icon-theme-changed', () => this._reload(true), this);
        const reload = () => this._reload();
        this._context.connectObject('notify::scale-factor', reload, this);
        const colorsChanged = () => {
            const next = readAccent(this._system);
            if (this._timer || next?.name !== this._accent?.name || next?.dark !== this._accent?.dark)
                this._reload();
        };
        this._system.connectObject('changed::accent-color', colorsChanged, 'changed::color-scheme', colorsChanged, this);
        // A partial activation can leave overrides and existing icons to restore.
        try {
            this._reset();
            this._icons.observe();
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    disable() {
        if (!this._system)
            return;
        this._cancelReload();
        this._settings.disconnectObject(this);
        this._system.disconnectObject(this);
        this._context.disconnectObject(this);
        St.TextureCache.get_default().disconnectObject(this);
        this._queue.dispose();
        this._icons.destroy();
        this._artwork.destroy();
        this._icons = null;
        this._queue = null;
        this._artwork = null;
        this._settings = null;
        this._system = null;
        this._context = null;
        this._accent = null;
        this._excluded = null;
        this._byteKeys = null;
    }

    _cancelReload() {
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
    }

    _reload(themeChanged = false) {
        this._cancelReload();
        this._icons.invalidatePreviews();
        if (themeChanged) {
            this._queue.clear();
            this._artwork.clear();
            this._icons.textures.clear();
        } else {
            this._queue.cancelPending();
        }
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            this._timer = 0;
            this._reset();
            return GLib.SOURCE_REMOVE;
        });
    }

    _updateExclusions() {
        const previous = this._excluded;
        this._excluded = new Set(this._settings.get_strv('excluded'));
        this._icons.refresh(({id}) => previous.has(id) !== this._excluded.has(id));
    }

    _reset() {
        this._accent = readAccent(this._system);
        this._size = Math.min(384, Math.max(160, 128 * this._context.scale_factor));
        this._icons.refresh();
    }

    _request(entry, icon) {
        const accent = this._accent;
        let identity;
        if (accent && !this._excluded.has(entry.id)) {
            if (icon instanceof St.ImageContent) {
                // A preloaded texture has no filename or stable serialized form.
                if (!this._byteKeys.has(icon))
                    this._byteKeys.set(icon, 'image:' + ++this._imageSerial);
                identity = this._byteKeys.get(icon);
            } else {
                identity = iconKey(icon, this._byteKeys);
            }
        }
        if (!identity) {
            if (entry.target || entry.identity || entry.result)
                this._icons.submit(entry);
            return;
        }
        if (this._timer)
            return;
        const size = this._size;
        const appPng = icon instanceof Gio.BytesIcon &&
            entry.id.endsWith('.desktop') && isAppPng(icon, size);
        const key = `${size}:${accent.name}:${accent.dark}:${appPng ? 'app:' : ''}${identity}`;
        if (entry.key !== key)
            this._icons.submit(entry, key, {icon, identity, appPng, size, accent});
    }
}
