#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
set -eu
cd "$(dirname "$0")"
glib-compile-schemas --strict --dry-run schemas
msgfmt --check -o /dev/null po/zh_CN.po
gnome-extensions pack --force --extra-source=COPYING --extra-source=options.js \
    --extra-source=bindings.js --extra-source=artwork.js \
    --extra-source=locations.js --extra-source=previews.js --extra-source=display.js --extra-source=textures.js \
    --extra-source=queue.js --extra-source=cache.js --extra-source=sources.js --extra-source=paper.js --extra-source=layers.js \
    --extra-source=pigment.js --extra-source=strokes.js --extra-source=tint.js --extra-source=palette.js \
    --schema=schemas/org.gnome.shell.extensions.accent-icons.gschema.xml \
    --podir=po --gettext-domain=gnome-accent-icons .
