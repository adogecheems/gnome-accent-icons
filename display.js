// SPDX-License-Identifier: GPL-2.0-or-later
// Keep the native GIcon as the source of truth. Replace only the reference
// on this particular child, never the pixels of a shared St.ImageContent.
export class IconDisplay {
    constructor(actor, changed, signal = 'notify::first-child') {
        this._actor = actor;
        this._changed = changed;
        this._added = actor.connect_after(signal, () => this._bind(true));
        this._bind(false);
    }

    _bind(notify) {
        const child = this._actor.get_first_child();
        if (this._child === child)
            return;
        this._unbind();
        if (!child)
            return;
        this._child = child;
        this._destroyed = child.connect_after('destroy', () => this._unbind(false));
        if (child.content) {
            if (notify)
                this._changed(child);
        } else {
            this._ready = child.connect_after('notify::content', () => {
                if (!child.content)
                    return;
                child.disconnect(this._ready);
                this._ready = 0;
                this._changed(child);
            });
        }
    }

    _unbind(restore = true) {
        if (!this._child)
            return;
        if (this._ready)
            this._child.disconnect(this._ready);
        this._child.disconnect(this._destroyed);
        this._ready = 0;
        this.clear(restore);
        this._child = null;
    }

    show(image) {
        const child = this._child;
        const content = child?.content;
        if (!content || content === image || child !== this._actor.get_first_child())
            return;
        if (!this._shown)
            this._original = content;
        else if (content !== this._shown)
            return;
        this._shown = image;
        child.content = image;
    }

    clear(restore = true) {
        if (restore && this._shown && this._child.content === this._shown)
            this._child.content = this._original;
        this._shown = this._original = null;
    }

    destroy(restore = true) {
        this._actor.disconnect(this._added);
        this._unbind(restore);
        this._actor = this._changed = null;
    }
}
