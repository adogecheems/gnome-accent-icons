# Accent Icons

[简体中文](README.md) / **English**　[Download](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[Report an issue](https://github.com/adogecheems/gnome-accent-icons/issues)

Accent Icons brings the GNOME accent color to your app grid and dock. Choose a color in **Settings → Appearance** and the icons update while keeping their outlines and transparent edges. Install Accent Icons on its own and keep your current icon theme.

![Original icons, a pink accent in light mode and a blue accent in dark mode](docs/images/preview-en.png)

Compare WeChat and Telegram. WeChat gets colored bubbles on a pale background. Telegram keeps its white paper plane and changes the background. A multicolor mark like Chrome can keep its original palette.

## Install

[Upgrading from the older built-in color feature](docs/upgrade.md#english)

Preferences are available in English and Simplified Chinese. The extension declares support for GNOME Shell 45–51 and has been tested on 51.2. **Your desktop must expose a system accent color.** If both color switches are unavailable, the extension leaves icons unchanged.

Download `accent-icons@gnome.mmoe.work.shell-extension.zip` from [Releases](https://github.com/adogecheems/gnome-accent-icons/releases/latest) and run this command in the download directory.

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

Sign out and back in. Enable Accent Icons in the Extensions app and click the gear to open preferences, or run these commands.

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

## Choose which icons change color

Both round and non-round icons are eligible by default. Accent Icons uses contrast between the foreground and background to decide which areas to recolor. Switching between light and dark mode updates the palette automatically.

| Goal | In Accent Icons preferences |
| --- | --- |
| Recolor only round icons | Turn off **Non-round icons and newly rounded icons** and leave **Existing round icons** on |
| Keep the colors of existing round icons | Turn off **Existing round icons** |
| Always keep one app's original colors | Search for the app and turn its switch **on** under **Keep original colors** |

For example, to keep WeChat green, turn on its switch under **Keep original colors**. Turn it off to let WeChat follow the system accent again.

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
