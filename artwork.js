// SPDX-License-Identifier: GPL-2.0-or-later
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {artworkKey, cacheKey, DiskCache, io} from './cache.js';
import {ArtworkWatch, SourceCache, fileKey, isInstalledIcon} from './sources.js';
import {tintAsync} from './tint.js';

function decodeIcon(icon, size, cancel) {
    // Only an unfamiliar preloaded image needs a texture readback. Keep
    // Cogl access on the Shell thread, then decode the stream off-thread.
    let stream;
    if (icon instanceof Gio.BytesIcon) {
        stream = Gio.MemoryInputStream.new_from_bytes(icon.get_bytes());
    } else {
        const texture = icon.get_texture();
        const edge = Math.max(texture.get_width(), texture.get_height());
        size = Math.min(size, edge);
        [stream] = icon.load(size, cancel);
    }
    return new Promise((resolve, reject) => {
        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, size, size, true,
            cancel, (_stream, task) => {
                try {
                    resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(task));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

export class Artwork {
    constructor(uuid, changed) {
        const root = Gio.File.new_for_path(GLib.get_user_cache_dir());
        this._disk = new DiskCache(root.get_child(uuid));
        this._sources = new SourceCache();
        this._watch = new ArtworkWatch(ids => {
            this._theme = null;
            changed(ids);
        });
    }

    clear() {
        this._watch.clear();
        this._sources.clear();
        this._theme = null;
    }

    destroy() {
        this.clear();
        this._disk.dispose();
    }

    async load({icon, identity, size, appPng, accent}, cancel, finish) {
        const memory = icon instanceof Gio.BytesIcon || icon instanceof St.ImageContent;
        const themed = icon instanceof Gio.ThemedIcon || isInstalledIcon(icon);
        let art = memory ? identity : null;
        let info = null;
        if (!memory) {
            this._theme ??= St.IconTheme.new();
            info = this._theme.lookup_by_gicon(icon, size, St.IconLookupFlags.FORCE_SIZE);
            if (!info || info.is_symbolic()) {
                finish(null, false);
                return;
            }
            const path = info.get_filename();
            if (themed) {
                const file = await fileKey(path, cancel, this._watch, identity);
                if (cancel.is_cancelled())
                    return;
                if (file)
                    art = `${file}:${info.get_base_size()}:${info.get_base_scale()}`;
            } else if (path && GLib.path_is_absolute(path)) {
                this._watch.track(Gio.File.new_for_path(path), identity);
            }
        }

        // Ordinary file icons and incidental in-memory artwork stay transient.
        let input;
        let key;
        if (themed || appPng) {
            if (art) {
                key = artworkKey(art, size, accent);
            } else {
                // Embedded resources and large files require a pixel key.
                input = await io(info, 'load_icon', cancel);
                if (cancel.is_cancelled())
                    return;
                key = cacheKey(input, accent);
            }
            const cached = await this._disk.get(key, cancel);
            if (cancel.is_cancelled())
                return;
            if (cached !== undefined) {
                finish(cached);
                return;
            }
        }

        const source = art && `${size}:${art}`;
        if (source)
            input = this._sources.get(source);
        if (!input) {
            input = info ? await io(info, 'load_icon', cancel) : await decodeIcon(icon, size, cancel);
            if (cancel.is_cancelled())
                return;
            if (source)
                this._sources.put(source, input);
        }

        tintAsync(input, accent, cancel, (result, valid = true) => {
            finish(result, valid);
            if (valid && key)
                this._disk.put(key, result);
        });
    }
}
