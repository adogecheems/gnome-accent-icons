# Accent Icons

[简体中文](README.md) / **English**　[Download](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[Report an issue](https://github.com/adogecheems/gnome-accent-icons/issues)

Accent Icons brings the GNOME accent color to your app grid and dock. Choose a color in **Settings → Appearance** and the icons update while keeping their outlines and transparent edges. Install Accent Icons on its own and keep your current icon theme.

![Original icons, a pink accent in light mode and a blue accent in dark mode](docs/images/preview-en.png)

WeChat gets deep pink bubbles on a pale background. Different shades keep the folds of the VS Code mark distinct. Chrome keeps its multicolor logo.

## Install

[Upgrading from Accent Icons v1](docs/upgrade.md#english)

Preferences are available in English and Simplified Chinese. The extension declares support for GNOME Shell 45–51 and has been tested on 51.2. **Your desktop must expose a system accent color.** Without one, icons stay unchanged.

Download `accent-icons@gnome.mmoe.work.shell-extension.zip` from [Releases](https://github.com/adogecheems/gnome-accent-icons/releases/latest) and run this command in the download directory.

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

Sign out and back in. Enable Accent Icons in the Extensions app and click the gear to open preferences, or run these commands.

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

## How colors work

Choose a color in **Settings → Appearance**. Each of the nine accents has a fixed palette of eight swatches. Apps share the same dark tones, accent, pastels and white. Preferences show examples from your current icon theme.

- **Simple icons** use contrasting swatches for foreground and background to keep lettering and fine lines legible. Transparent edges stay intact.
- **Multicolor logos** keep their artwork. Only a clearly separate, near-white background can take on a light tint. Photos and low-contrast designs may stay unchanged.
- **Keep original colors** lets you exclude an app. Search for it in preferences and turn on its switch. Turn the switch off to resume automatic coloring.

## One accent across three icon themes

All three rows use the green accent. From left to right the apps are Calculator, Settings, Clocks, Files, Calendar, Text Editor and System Monitor.

![Tela-circle, Papirus and Adwaita retain their distinct outlines and details with a green accent](docs/images/themes.png)

Accent Icons rendered these previews on its own. The artwork depends on your theme version and available fallback icons. The extension only changes how GNOME Shell displays icons. Disable it to undo the colors. Theme files stay untouched.

## Build from source

Install the GNOME Shell command-line tools, GLib tools, GNU gettext, GJS and GdkPixbuf. Run the tests and build the ZIP from the repository root.

```sh
gjs -m tests/regression.js
./build.sh
```

Code is licensed under [GPL-2.0-or-later](COPYING). Icons and trademarks in the previews belong to their respective owners.
