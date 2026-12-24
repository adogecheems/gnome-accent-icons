// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';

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

export default class Probe extends Extension {
    enable() {
        this._run().then(() => console.log('ACCENT_PASS grid, reuse, drag, folder preview'),
            error => console.error('ACCENT_FAIL', error.message, error.stack));
    }

    async _run() {
        const app = Shell.AppSystem.get_default().lookup_app('AccentFixture.desktop');
        this._item = new AppIcon(app, {isDraggable: false});
        global.stage.add_child(this._item);
        const base = this._item.icon;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const output = () => base._iconBin.child.get_last_child();
        base.setIconSize(96);
        await until(() => output() instanceof St.Icon && output().gicon instanceof Gio.BytesIcon &&
            output().mapped && output().width === 96 * scale, 'Missing recolored fixture');
        const first = output();
        base.update();
        if (output() !== first)
            throw new Error('Same-size update discarded the colored icon');

        // Shell tries several sizes in one frame before committing the layout.
        for (const size of [64, 48, 32, 24, 16, 96, 64]) {
            base.setIconSize(size);
            const bounds = base._iconBin.child.get_preferred_size();
            if (!(output()?.gicon instanceof Gio.BytesIcon) || bounds.some(n => n !== size * scale))
                throw new Error(`Expected ${size * scale} immediately, got ${bounds}`);
        }

        const source = this._item.getDragActorSource();
        const visible = output();
        const aligned = () => {
            const target = geometry(visible);
            return source.mapped && visible.mapped && target[2] > 0 && target[3] > 0 &&
                geometry(source).every((n, i) => Math.abs(n - target[i]) < 0.1);
        };
        await until(aligned, 'Drag source has no matching stage coordinates');
        this._item._showFolderPreview();
        await until(() => visible.scale_x < 1 && visible.scale_y < 1 && aligned(),
            'Folder preview did not shrink with the source');
        this._item._hideFolderPreview();
        await until(() => visible.scale_x === 1 && visible.scale_y === 1 && aligned(),
            'Folder preview did not recover its original size');
    }

    disable() {
        this._item?.destroy();
        this._item = null;
    }
}
