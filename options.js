// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';

import {palettes} from './palette.js';

export function systemColors() {
    const system = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    return system.settings_schema.has_key('accent-color') ? system : null;
}

export function readAccent(system) {
    if (!system)
        return null;
    const name = system.get_string('accent-color');
    if (!Object.hasOwn(palettes, name))
        return null;
    const dark = system.get_string('color-scheme') === 'prefer-dark';
    return {name, dark};
}
