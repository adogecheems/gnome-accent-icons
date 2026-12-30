// SPDX-License-Identifier: GPL-2.0-or-later
// Run with gjs -m tests/display.js. No Shell or graphical session needed.
import {IconDisplay} from '../display.js';

let checks = 0;
function check(value, reason) {
    if (!value)
        throw new Error(reason);
    checks++;
}

class Signals {
    handlers = new Map();
    _id = 0;

    connect_after(name, callback) {
        this.handlers.set(++this._id, {name, callback});
        return this._id;
    }

    disconnect(id) {
        if (!this.handlers.delete(id))
            throw new Error('Removed an unknown handler');
    }

    emit(name) {
        for (const [id, handler] of [...this.handlers]) {
            if (handler.name === name && this.handlers.has(id))
                handler.callback(this);
        }
    }
}

class Icon extends Signals {
    constructor(child) {
        super();
        this.child = child;
        Object.defineProperty(this, 'gicon', {value: 'native GIcon'});
    }

    get_first_child() {
        return this.child;
    }

    replace(child) {
        this.child = child;
        this.emit('notify::first-child');
    }
}

class Child extends Signals {
    writes = 0;

    constructor(original) {
        super();
        this._content = original;
    }

    get content() {
        return this._content;
    }

    set content(value) {
        this.writes++;
        this._content = value;
        this.emit('notify::content');
    }

    destroy() {
        this.emit('destroy');
        this.handlers.clear();
        Object.freeze(this);
    }
}

const blue = {}, pink = {}, green = {}, external = {};

{
    const child = new Child(blue);
    const actor = new Icon(child);
    const display = new IconDisplay(actor, () => {});
    display.show(blue);
    display.clear();
    check(!child.writes, 'A matching native image was rewritten during cleanup');
    display.show(pink);
    child.destroy();
    check(child.writes === 1, 'Restored content on a child being destroyed');
    const replacement = new Child(green);
    actor.replace(replacement);
    display.show(pink);
    display.destroy();
    check(replacement.content === green, 'A dead child supplied the replacement’s original');
}

{
    const child = new Child(blue);
    const actor = new Icon(child);
    let calls = 0;
    const display = new IconDisplay(actor, () => calls++);
    display.show(pink);
    display.show(pink);
    check(child.writes === 1 && child.content === pink, 'Repeated display wrote the same texture twice');
    display.show(green);
    display.clear();
    check(child.content === blue, 'Clearing restored the previous accent instead of the original');
    check(!calls, 'Displaying a texture requested another recolor');
    display.show(pink);
    display.destroy();
    check(child.content === blue, 'Destroy did not restore the original content');
    check(!actor.handlers.size && !child.handlers.size, 'Destroy leaked a signal connection');
}

// Content ownership can change without replacing the entire St.Icon.
for (const clear of [true, false]) {
    const child = new Child(blue);
    const actor = new Icon(child);
    const display = new IconDisplay(actor, () => {});
    display.show(pink);
    child.content = external;
    display.show(green);
    check(child.content === external, 'Recoloring reclaimed content owned externally');
    if (clear)
        display.clear();
    display.destroy();
    check(child.content === external, 'Overwrote externally installed content');
}

{
    const actor = new Icon(null);
    const calls = [];
    const display = new IconDisplay(actor, child => {
        calls.push(child);
        display.show(pink);
    });
    const waiting = new Child(null);
    actor.replace(waiting);
    display.show(pink);
    check(!calls.length && !waiting.content, 'Replaced a placeholder before native content arrived');
    const next = new Child(null);
    actor.replace(next);
    check(!waiting.handlers.size, 'Detached placeholder remained connected');
    waiting.content = external;
    check(!calls.length && !next.content, 'A late callback colored the wrong child');
    next.content = blue;
    check(calls.length === 1 && calls[0] === next && next.content === pink,
        'Delayed content did not trigger exactly one update');
    actor.replace(null);
    check(!next.handlers.size && next.content === blue, 'Detached child remained connected or colored');
    const ready = new Child(green);
    actor.replace(ready);
    check(calls.length === 2 && calls[1] === ready && ready.content === pink,
        'Missed an already loaded replacement');
    display.destroy();
    check(ready.content === green, 'Restored the original content of a different child');
    check(!actor.handlers.size && !ready.handlers.size, 'Replacement leaked signal handlers');
}

// A source can change before first-child is signaled. An in-flight
// texture must not be applied to either the old or the future child.
{
    const child = new Child(blue);
    const actor = new Icon(child);
    const display = new IconDisplay(actor, () => {});
    actor.child = new Child(external);
    display.show(pink);
    check(child.content === blue && actor.child.content === external,
        'Stale delivery overwrote a pending replacement');
    actor.emit('notify::first-child');
    display.show(green);
    check(actor.child.content === green, 'Updated binding ignored the new child');
    display.destroy();
    check(actor.child.content === external, 'Lost replacement during teardown');
}

{
    const actor = new Icon(null);
    const child = new Child(blue);
    let calls = 0;
    const display = new IconDisplay(actor, () => calls++, 'actor-added');
    actor.child = child;
    actor.emit('actor-added');
    actor.emit('actor-added');
    check(calls === 1, 'Duplicate notices for the same child triggered extra work');
    display.destroy();
    check(!child.handlers.size && !actor.handlers.size, 'Fallback signal leaked');
}

for (const original of [null, blue]) {
    const child = new Child(original);
    const actor = new Icon(child);
    const display = new IconDisplay(actor, () => {});
    if (original)
        display.show(pink);
    // St.Icon can destroy the old child before notifying first-child.
    child.destroy();
    actor.replace(null);
    display.destroy();
    check(!actor.handlers.size, 'Parent still observed after child destruction');
}

{
    const waiting = new Child(null);
    const actor = new Icon(waiting);
    let calls = 0;
    const display = new IconDisplay(actor, () => calls++);
    display.destroy();
    waiting.content = blue;
    actor.replace(new Child(green));
    check(!calls && !waiting.handlers.size && !actor.handlers.size, 'Update survived display destruction');
}

{
    const child = new Child(blue);
    const actor = new Icon(child);
    const display = new IconDisplay(actor, () => {});
    display.show(pink);
    display.destroy(false);
    check(child.writes === 1, 'Repainted a disappearing actor');
    check(!child.handlers.size && !actor.handlers.size, 'Destroy leaked a display listener');
}

print(checks + ' display checks passed');
