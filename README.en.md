# Accent Icons

[简体中文](README.md) / **English**　[Download](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[Report an issue](https://github.com/adogecheems/gnome-accent-icons/issues)

Apply the GNOME accent color to app icons in the grid and dock while preserving their outlines and transparency. Pair it with [Round Icons v11](https://github.com/adogecheems/gnome-round-icons/releases/tag/v11) for circular icons.

![Original icons, Round Icons alone, Accent Icons alone and both together](docs/images/split-en.png)

## Install

Download the ZIP from Releases and run this command in the download directory.

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

Sign out and back in, then enable the extension and open preferences.

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

The package declares GNOME Shell 45–51 and has been tested on 51.2. If your desktop does not expose an accent color, icons stay unchanged. Upgrade Round Icons v10 to v11 or turn off v10 before enabling Accent Icons.

## Colors and exceptions

Choose a color in GNOME Settings → Appearance. Simple white marks can become colored symbols on light backgrounds. Complex logos can retain their original colors or receive a new background based on edge contrast.

- Two switches are on by default. One controls non-round icons, the other icons that were already round.
- When both extensions are enabled, shaping runs first regardless of activation order. Newly rounded icons use the first switch.
- Enable **Keep original colors** for an individual app to skip coloring while retaining shape settings.

Disabling Accent Icons removes coloring and leaves Round Icons active. The extension does not edit theme files.

## Build

Install the GNOME Shell command-line tools, GLib, GNU gettext, GJS and GdkPixbuf. Run `gjs -m tests/regression.js` to test and `./build.sh` to produce the standalone archive.

Code is licensed under [GPL-2.0-or-later](COPYING). Icons and trademarks in the preview belong to their respective owners.
