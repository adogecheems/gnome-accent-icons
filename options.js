// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';

import {palettes} from './palette.js';

export function systemColors() {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup('org.gnome.desktop.interface', true);
    return schema?.has_key('accent-color') ? new Gio.Settings({settings_schema: schema}) : null;
}

export function readAccent(system) {
    if (!system)
        return null;
    const name = system.get_string('accent-color');
    if (!Object.hasOwn(palettes, name))
        return null;
    const dark = system.settings_schema.has_key('color-scheme') &&
        system.get_string('color-scheme') === 'prefer-dark';
    return {name, dark};
}

export const schemaId = 'org.gnome.shell.extensions.accent-icons';
