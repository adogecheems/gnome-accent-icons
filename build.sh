#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
set -eu
cd "$(dirname "$0")"
glib-compile-schemas --strict --dry-run schemas
msgfmt --check -o /dev/null po/zh_CN.po
gnome-extensions pack --force --extra-source=COPYING --extra-source=options.js \
    --extra-source=runtime.js --extra-source=queue.js --extra-source=outline.js \
    --extra-source=pipeline.js --extra-source=tint.js --extra-source=palette.js \
    --extra-source=background.js --schema=schemas/org.gnome.shell.extensions.accent-icons.gschema.xml \
    --podir=po --gettext-domain=gnome-accent-icons .
