// SPDX-License-Identifier: GPL-2.0-or-later
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BaseIcon} from 'resource:///org/gnome/shell/ui/iconGrid.js';
import {GridSearchResult, GridSearchResults, ListSearchResults} from 'resource:///org/gnome/shell/ui/search.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';
import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';
import {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Compare method identities during operation and after shutdown.
function untouchedMethods() {
    return [BaseIcon.prototype.setIconSize, WindowPreview.prototype._init,
        GridSearchResult.prototype._init, ListSearchResults.prototype._init,
        AltTab.WindowIcon.prototype._init];
}

function checkSearch(app, entries) {
    const stack = [global.stage];
    while (stack.length) {
        const actor = stack.pop();
        if (!(actor instanceof GridSearchResults)) {
            stack.push(...actor.get_children());
            continue;
        }

        const results = new ListSearchResults({appInfo: app.get_app_info()}, {});
        results.hide();
        actor.get_parent().add_child(results);
        const icon = results.providerInfo.get_child().get_first_child();
        if (!entries.has(icon))
            throw new Error('Missed a new search provider');
        results.destroy();
        if (entries.has(icon))
            throw new Error('Retained a removed search provider');
        return;
    }
    throw new Error('Missing built-in applications provider');
}

async function until(ready, message) {
    for (let i = 0; i < 100; i++) {
        if (ready())
            return;
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
    }
    throw new Error(message);
}

function geometry(actor) {
    return [...actor.get_transformed_position(), ...actor.get_transformed_size()];
}

// The file fixture has a white center. The replacement has its white
// stripe off-center so a stale texture cannot pass just by being pink.
function matches(image, pink, stripe = false) {
    if (!(image instanceof St.ImageContent) || !image.get_texture())
        return false;
    const [stream] = image.load(image.get_preferred_width(), null);
    try {
        const buf = GdkPixbuf.Pixbuf.new_from_stream(stream, null);
        const pixels = buf.get_pixels();
        const row = (buf.height >> 1) * buf.rowstride;
        const white = x => {
            const i = row + x * buf.get_n_channels();
            return Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 245;
        };
        return (pink ? pixels[0] > pixels[2] : pixels[0] < pixels[2]) &&
            white(buf.width >> 1) !== stripe && white(buf.width >> 2) === stripe;
    } finally {
        stream.close(null);
    }
}

function stripeIcon() {
    const buf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 160, 160);
    buf.fill(0x2196f3ff);
    buf.new_subpixbuf(28, 32, 24, 96).fill(0xffffffff);
    const [, png] = buf.save_to_bufferv('png', [], []);
    return Gio.BytesIcon.new(new GLib.Bytes(png));
}

export default class Probe extends Extension {
    enable() {
        this._run().then(() => console.log('ACCENT_PASS provider, hook scope, GIcon, grid, texture reuse, drag, folder preview, exclusions, source change, cleanup, restore'),
            error => console.error('ACCENT_FAIL', error.message, error.stack));
    }

    async _run() {
        const app = Shell.AppSystem.get_default().lookup_app('AccentFixture.desktop');
        const original = app.get_app_info().get_icon();
        const target = Main.extensionManager.lookup('accent-icons@gnome.mmoe.work');
        await until(() => target.stateObj?._icons?.textures, 'Accent Icons did not start');
        const extension = target.stateObj;
        this._item = new AppIcon(app, {isDraggable: false});
        global.stage.add_child(this._item);
        const base = this._item.icon;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const image = () => base.icon.get_first_child()?.content;
        const ready = () => !extension._icons.textures._pending.has(base.icon) && matches(image(), true);
        const checkLayout = size => {
            const bounds = base._iconBin.child.get_preferred_size();
            if (!(base.icon instanceof St.Icon) || base._iconBin.child !== base.icon ||
                !original.equal(base.icon.gicon) || bounds.some(n => n !== size * scale))
                throw new Error(`Changed native GIcon or unexpected layout at ${size}: ${bounds}`);
        };
        const checkReleased = actor => {
            if (extension._icons.entries.has(actor) || extension._icons.textures._pending.has(actor))
                throw new Error('Discarded actor still tracked');
        };
        base.setIconSize(96);
        await until(() => ready() && base.icon.mapped && base.icon.width === 96 * scale,
            'Missing recolored fixture');
        checkLayout(96);
        const large = image();
        const add = extension._queue.add;
        let submitted = false;
        extension._queue.add = function (...args) {
            if (args[2]?.actor === base.icon)
                submitted = true;
            return add.apply(this, args);
        };
        try {
            extension._icons.refresh();
        } finally {
            extension._queue.add = add;
        }
        if (submitted || image() !== large)
            throw new Error('Unchanged fixture submitted again or replaced');
        // Shell may recreate the St.Icon or load its native child later.
        // The already colored content should survive both operations.
        const checkReuse = async (size, expected) => {
            checkLayout(size);
            if (image() && image() !== expected)
                throw new Error(`Ready child missed the same-frame cache hit at ${size}`);
            await until(() => image() === expected, `Lost cached content at ${size}`);
            checkLayout(size);
        };
        for (let i = 0; i < 5; i++) {
            const previous = base.icon;
            base.update();
            if (previous !== base.icon)
                checkReleased(previous);
            await checkReuse(96, large);
        }

        // Shell tries several sizes in one frame before committing the layout.
        for (const size of [64, 48, 32, 24, 16, 96, 64]) {
            const previous = base.icon;
            base.setIconSize(size);
            if (previous !== base.icon)
                checkReleased(previous);
            checkLayout(size);
        }
        await until(() => image() !== large && ready(), 'Missing smaller texture');
        const small = image();
        if (small.get_texture().get_width() >= large.get_texture().get_width())
            throw new Error('Wrong texture size after layout');
        base.update();
        await checkReuse(64, small);
        for (const [size, expected] of [[96, large], [64, small]]) {
            base.setIconSize(size);
            await checkReuse(size, expected);
        }

        const source = this._item.getDragActorSource();
        const visible = base.icon;
        if (source !== visible)
            throw new Error('The native icon must be the drag source');
        const aligned = () => {
            const child = visible.get_first_child();
            const target = geometry(child);
            return source.mapped && child.mapped && target[2] > 0 && target[3] > 0 &&
                geometry(source).every((n, i) => Math.abs(n - target[i]) < 0.1);
        };
        await until(aligned, 'Drag source has no matching stage coordinates');
        this._item._showFolderPreview();
        await until(() => visible.scale_x < 1 && visible.scale_y < 1 && aligned(),
            'Folder preview did not shrink with the source');
        this._item._hideFolderPreview();
        await until(() => visible.scale_x === 1 && visible.scale_y === 1 && aligned(),
            'Folder preview did not recover its original size');

        const originalMethods = untouchedMethods();
        checkSearch(app, extension._icons.entries);
        const settings = extension.getSettings();
        const child = visible.get_first_child();
        let changes = 0;
        visible.connect('notify::gicon', () => changes++);
        settings.set_strv('excluded', [app.get_id()]);
        await until(() => matches(image(), false), 'Exclusion failed to restore the native pixels');
        const blue = image();
        settings.reset('excluded');
        await checkReuse(64, small);
        if (visible.get_first_child() !== child || changes || !aligned())
            throw new Error('Exclusion changed the native GIcon, child or geometry');

        const textures = extension._icons.textures;
        extension.disable();
        try {
            if (untouchedMethods().some((method, i) => method !== originalMethods[i]))
                throw new Error('An unrelated Shell method was overridden');
            if (base.icon !== visible || visible.get_first_child() !== child ||
                !original.equal(visible.gicon) || changes || image() !== blue)
                throw new Error('Disable did not restore the original content in place');
            if (textures._pending.size || textures._lru.size || textures._bytes)
                throw new Error('Disable did not clear the texture cache');
        } finally {
            extension.enable();
        }
        await until(ready, 'Re-enable did not process the existing icon');
        checkSearch(app, extension._icons.entries);
        const stripe = stripeIcon();
        visible.gicon = stripe;
        await until(() => matches(image(), true, true), 'Missed in-place GIcon replacement');
        settings.set_strv('excluded', [app.get_id()]);
        await until(() => matches(image(), false, true), 'Exclusion restored an obsolete source');
        if (changes !== 1 || !stripe.equal(visible.gicon))
            throw new Error('Recoloring changed the application-provided GIcon');
        settings.reset('excluded');
        await until(() => matches(image(), true, true), 'Re-enabling lost the new source');
        // This native image predates the current instance. There is no
        // previously decoded PNG to associate with this GIcon.
        visible.gicon = blue;
        await until(ready, 'Preloaded St.ImageContent was not recolored');
        settings.set_strv('excluded', [app.get_id()]);
        await until(() => matches(image(), false), 'Lost preloaded image after exclusion');
        if (changes !== 2 || visible.gicon !== blue)
            throw new Error('Recoloring replaced the preloaded GIcon');

        // During activation the previous child can still be on screen
        // while Shell is decoding a different GIcon.
        settings.reset('excluded');
        extension.disable();
        visible.gicon = stripe;
        extension.enable();
        await until(() => matches(image(), true, true), 'Lost the pending source during activation');
        visible.gicon = blue;
        await until(ready, 'Associated the previous texture with the pending GIcon');
        this._item.destroy();
        this._item = null;
        checkReleased(visible);
    }

    disable() {
        this._item?.destroy();
        this._item = null;
    }
}
