// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import GdkPixbuf from 'gi://GdkPixbuf';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {schemaId, systemColors, readAccent} from './options.js';
import {tint} from './tint.js';

// Show the installed theme's artwork and update it live with the desktop.
function addPreview(group, system) {
    const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
    const box = new Gtk.Box({spacing: 18, halign: Gtk.Align.CENTER,
        margin_top: 12, margin_bottom: 12});
    const previews = [];
    for (const name of ['org.gnome.Settings', 'org.gnome.Calculator',
        'org.gnome.Nautilus', 'org.gnome.Calendar', 'utilities-terminal']) {
        if (!theme.has_icon(name))
            continue;
        try {
            const path = theme.lookup_icon(name, null, 80, 1, Gtk.TextDirection.NONE,
                Gtk.IconLookupFlags.FORCE_REGULAR).get_file()?.get_path();
            if (!path)
                continue;
            const source = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 80, 80, true);
            const image = new Gtk.Image({pixel_size: 40});
            box.append(image);
            previews.push({source, image});
            if (previews.length === 4)
                break;
        } catch (error) {
            console.debug(`Accent Icons preview: ${error.message}`);
        }
    }
    if (!previews.length)
        return;
    const update = () => {
        const accent = readAccent(system);
        for (const {source, image} of previews) {
            const icon = tint(source, accent);
            if (icon)
                image.set_from_gicon(icon);
            else
                image.set_from_pixbuf(source);
        }
    };
    let signal;
    box.connect('map', () => {
        signal = system.connect('changed', update);
        update();
    });
    box.connect('unmap', () => system.disconnect(signal));
    group.add(box);
}

export default class AccentIconsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const _ = this.gettext.bind(this);
        const settings = this.getSettings(schemaId);
        const system = systemColors();
        const page = new Adw.PreferencesPage({title: _('Appearance'), icon_name: 'preferences-desktop-appearance-symbolic'});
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
            addPreview(group, system);

        const apps = new Adw.PreferencesGroup({
            title: _('Keep original colors'),
            description: _('Turn on an app’s switch to keep its original colors.'),
        });
        page.add(apps);
        const excluded = new Set(settings.get_strv('excluded'));
        const list = Gio.AppInfo.get_all().filter(app => app.should_show() && app.get_id());
        list.sort((a, b) => Number(excluded.has(b.get_id())) - Number(excluded.has(a.get_id())) ||
            a.get_display_name().localeCompare(b.get_display_name()));
        for (const app of list) {
            const id = app.get_id();
            const row = new Adw.SwitchRow({
                title: GLib.markup_escape_text(app.get_display_name(), -1),
                subtitle: GLib.markup_escape_text(id, -1),
                active: excluded.has(id),
            });
            if (app.get_icon()) {
                const image = Gtk.Image.new_from_gicon(app.get_icon());
                image.pixel_size = 32;
                row.add_prefix(image);
            }
            row.connect('notify::active', () => {
                const current = new Set(settings.get_strv('excluded'));
                if (row.active)
                    current.add(id);
                else
                    current.delete(id);
                settings.set_strv('excluded', [...current]);
            });
            apps.add(row);
        }
    }
}
