// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {systemColors, readAccent} from './options.js';
import {tint} from './tint.js';

const samples = [
    'org.gnome.Settings', 'org.gnome.Calculator', 'org.gnome.Nautilus',
    'org.gnome.Calendar', 'org.gnome.Console', 'utilities-terminal',
];

function loadIcon(theme, name, size) {
    if (!theme.has_icon(name))
        return null;
    const icon = theme.lookup_icon(name, null, size, 1, Gtk.TextDirection.NONE,
        Gtk.IconLookupFlags.FORCE_REGULAR);
    const path = icon.get_file()?.get_path();
    if (!path || icon.get_icon_name()?.endsWith('-symbolic'))
        return null;
    try {
        return GdkPixbuf.Pixbuf.new_from_file_at_scale(path, size, size, true);
    } catch (error) {
        console.debug(`Accent Icons preview (${name}): ${error.message}`);
        return null;
    }
}

function addPreview(group, system, settings) {
    const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
    const box = new Gtk.Box({
        spacing: 18,
        halign: Gtk.Align.CENTER,
        margin_top: 12,
        margin_bottom: 12,
    });
    const previews = [];
    let themeChanged, appearanceChanged, exclusionsChanged;

    // Changing an exclusion needs no decoding or recoloring.
    function show() {
        const excluded = new Set(settings.get_strv('excluded'));
        for (const {id, image, original, colored} of previews) {
            const icon = excluded.has(id) ? original : colored;
            if (!image.gicon || !icon.equal(image.gicon))
                image.set_from_gicon(icon);
        }
    }

    function update() {
        const accent = readAccent(system);
        for (const item of previews)
            item.colored = tint(item.source, accent) ?? item.original;
        show();
    }

    function reload() {
        for (const {image} of previews)
            box.remove(image);
        previews.length = 0;
        const size = Math.min(384, Math.max(160, 128 * box.get_scale_factor()));
        for (const name of samples) {
            const source = loadIcon(theme, name, size);
            if (!source)
                continue;
            const image = new Gtk.Image({pixel_size: 40});
            box.append(image);
            previews.push({id: name + '.desktop', source, image, original: Gio.ThemedIcon.new(name)});
            if (previews.length === 4)
                break;
        }
        update();
    }

    box.connect('map', () => {
        themeChanged = theme.connect('changed', reload);
        exclusionsChanged = settings.connect('changed::excluded', show);
        appearanceChanged = system.connect('changed', (_settings, key) => {
            if (key === 'accent-color' || key === 'color-scheme')
                update();
        });
        reload();
    });
    box.connect('unmap', () => {
        system.disconnect(appearanceChanged);
        settings.disconnect(exclusionsChanged);
        theme.disconnect(themeChanged);
    });
    box.connect('notify::scale-factor', () => {
        if (box.get_mapped())
            reload();
    });
    group.add(box);
}

function addExclusions(page, settings, _) {
    const group = new Adw.PreferencesGroup({
        title: _('Keep original colors'),
        description: _('Turn on an app’s switch to keep its original colors.'),
    });
    page.add(group);
    const excluded = new Set(settings.get_strv('excluded'));
    const apps = [];
    for (const app of Gio.AppInfo.get_all()) {
        const id = app.get_id();
        if (id && app.should_show())
            apps.push({id, title: app.get_display_name(), icon: app.get_icon(), custom: excluded.has(id)});
    }
    apps.sort((a, b) => b.custom - a.custom || a.title.localeCompare(b.title));

    for (const {id, title, icon, custom} of apps) {
        const row = new Adw.SwitchRow({
            title,
            subtitle: id,
            use_markup: false,
            active: custom,
        });
        if (icon)
            row.add_prefix(new Gtk.Image({gicon: icon, pixel_size: 32}));
        row.connect('notify::active', item => {
            const current = new Set(settings.get_strv('excluded'));
            if (item.active)
                current.add(id);
            else
                current.delete(id);
            settings.set_strv('excluded', [...current]);
        });
        group.add(row);
    }
}

export default class AccentIconsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const _ = this.gettext.bind(this);
        const settings = this.getSettings();
        const system = systemColors();
        const page = new Adw.PreferencesPage({
            title: _('Appearance'),
            icon_name: 'preferences-desktop-appearance-symbolic',
        });
        window.add(page);
        window.set_search_enabled(true);

        const group = new Adw.PreferencesGroup({
            title: _('System accent'),
            description: system
                ? _('Choose a color in Settings → Appearance. App icons follow your system accent automatically.')
                : _('This desktop does not provide a system accent color. Icons will stay unchanged.'),
        });
        page.add(group);
        if (system)
            addPreview(group, system, settings);
        addExclusions(page, settings, _);
    }
}
