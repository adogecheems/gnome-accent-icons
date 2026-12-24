// SPDX-License-Identifier: GPL-2.0-or-later
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';
import * as Search from 'resource:///org/gnome/shell/ui/search.js';
import * as Preview from 'resource:///org/gnome/shell/ui/windowPreview.js';
import {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';

// Observe the app identity at the owning widget. Never scan arbitrary
// St.Icons, search thumbnails, window clones or status buttons.
export function observeLocations(hooks, track, release) {
    const locations = [
        [AppIcon, 'getDragActor', (actor, icon) =>
            track(icon, actor.app?.get_id(), true)],
        [AltTab.AppIcon, 'set_size', actor =>
            track(actor.icon, actor.app?.get_id())],
        [AltTab.WindowIcon, '_init', actor => {
            for (const child of actor._icon?.get_children() ?? []) {
                if (child instanceof St.Icon)
                    track(child, actor.app?.get_id(), true);
            }
        }],
        [Preview.WindowPreview, '_init', actor => {
            if (actor.metaWindow && actor._icon instanceof St.Icon) {
                const app = Shell.WindowTracker.get_default().get_window_app(actor.metaWindow);
                track(actor._icon, app?.get_id(), true);
            }
        }],
        [Search.ListSearchResults, '_init', actor => {
            const header = actor.providerInfo;
            const info = header?.provider?.appInfo;
            const icon = header?._content?.get_first_child();
            if (icon instanceof St.Icon && icon.gicon && info?.get_icon()?.equal(icon.gicon))
                track(icon, info.get_id(), true);
        }],
        [Search.GridSearchResult, '_init', actor => {
            if (actor.provider?.id === 'applications' && actor.metaInfo?.id?.endsWith('.desktop'))
                track(actor.icon?.icon, actor.metaInfo.id);
        }],
    ];
    const observers = new Map();
    function observe(actor, fn, result) {
        try {
            fn(actor, result);
        } catch (error) {
            console.debug(`Accent Icons: ${error.message}`);
        }
    }
    for (const [type, method, fn] of locations) {
        if (typeof type?.prototype?.[method] !== 'function')
            continue;
        if (type !== AppIcon)
            observers.set(type, fn);
        hooks.overrideMethod(type.prototype, method, original => function (...args) {
            // set_size replaces the bin child without destroying the old icon.
            if (type === AltTab.AppIcon && this.icon)
                release(this.icon);
            const result = original.apply(this, args);
            observe(this, fn, result);
            return result;
        });
    }
    return actor => {
        const fn = observers.get(actor.constructor);
        if (fn)
            observe(actor, fn);
    };
}
