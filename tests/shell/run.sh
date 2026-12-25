#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Run the packaged extension in a temporary headless GNOME Shell.
set -euo pipefail
umask 077
ulimit -c 0
cd "$(dirname "$0")/../.."
d=$(mktemp -d /tmp/accent-shell.XXXXXXXX)
trap 'rm -r -- "$d"' EXIT
mkdir "$d"/{src,home,runtime,tmp,config,data,cache,state}
cp -r *.js build.sh COPYING metadata.json po schemas "$d/src/"
cp tests/shell/probe.js "$d/"
cd "$d"

# No service activation, host D-Bus connections, or user settings.
cat >bus.conf <<BUS
<busconfig>
  <type>session</type><listen>unix:path=$d/runtime/bus</listen>
  <auth>EXTERNAL</auth>
  <policy context="default">
    <allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/>
  </policy>
</busconfig>
BUS
env -i PATH=/usr/bin:/bin LANG=C.UTF-8 HOME="$d/home" USER="$(id -un)" TMPDIR="$d/tmp" \
    XDG_RUNTIME_DIR="$d/runtime" XDG_CONFIG_HOME="$d/config" XDG_DATA_HOME="$d/data" \
    XDG_CACHE_HOME="$d/cache" XDG_STATE_HOME="$d/state" XDG_DATA_DIRS=/usr/share \
    GSETTINGS_BACKEND=keyfile GIO_USE_VFS=local GIO_USE_VOLUME_MONITOR=unix \
    DBUS_SYSTEM_BUS_ADDRESS="unix:path=$d/runtime/bus" \
    dbus-run-session --config-file="$d/bus.conf" -- bash -eu <<'SESSION'
uuid=accent-icons@gnome.mmoe.work
ext=data/gnome-shell/extensions
probe="$ext/probe@local"
mkdir -p "$probe" data/applications
sh src/build.sh
unzip -q "src/$uuid.shell-extension.zip" -d "$ext/$uuid"
glib-compile-schemas "$ext/$uuid/schemas"
version=$(gnome-shell --version)
echo "$version"
version=${version##* }
cat >"$probe/metadata.json" <<META
{"uuid":"probe@local","name":"Probe","description":"Regression test","shell-version":["${version%%.*}"]}
META
cp probe.js "$probe/extension.js"
cat >icon.svg <<SVG
<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">
  <rect width="96" height="96" fill="#2196f3"/>
  <circle cx="48" cy="48" r="22" fill="white"/>
</svg>
SVG
cat >data/applications/AccentFixture.desktop <<APP
[Desktop Entry]
Type=Application
Name=Accent Fixture
Exec=true
Icon=$PWD/icon.svg
APP
gsettings set org.gnome.desktop.interface accent-color pink
gsettings set org.gnome.shell welcome-dialog-last-shown-version "'$version'"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell disabled-extensions "[]"
gsettings set org.gnome.shell enabled-extensions "['$uuid','probe@local']"
gnome-shell --headless --no-x11 --wayland-display test --virtual-monitor 1280x800 >shell.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
# A software-rendered Shell can take most of 30 seconds to start under load.
for i in {1..600}; do
    grep -Eq 'ACCENT_(PASS|FAIL)|JS ERROR|Gjs-CRITICAL' shell.log && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
done
if grep -Eq 'ACCENT_FAIL|JS ERROR|Gjs-CRITICAL' shell.log || ! grep ACCENT_PASS shell.log; then
    tail -50 shell.log >&2
    exit 1
fi
SESSION
