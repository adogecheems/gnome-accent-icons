# Accent Icons

[简体中文](README.md) / **English**　[Download](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[Report an issue](https://github.com/adogecheems/gnome-accent-icons/issues)

Accent Icons brings the GNOME accent color to your app grid and dock. Choose a color in **Settings → Appearance** and the icons update while keeping their outlines and transparent edges. Install Accent Icons on its own and keep your current icon theme.

![Original icons, a pink accent in light mode and a blue accent in dark mode](docs/images/preview-en.png)

WeChat keeps its white bubbles on an accent-colored background. The folds of the VS Code mark keep their distinct shades. Chrome keeps its multicolor logo.

## Install

[Upgrading from earlier versions](docs/upgrade.md#english)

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

## Where the accent appears

- The app grid, folder previews, dock and icons dragged from the grid
- Application search results and search provider icons next to sections such as Files
- App icons in the Alt+Tab app switcher and the window switcher
- App badges on window previews in the Activities overview

These locations share the cache and the **Keep original colors** setting. Window thumbnails, search content, system actions and status icons stay unchanged. Coverage may vary with GNOME Shell versions and third-party interfaces.

## How colors work

Choose a color in **Settings → Appearance**. Icons share similar background tones. Foreground shades vary continuously with the original artwork. Darker backgrounds keep white lettering legible. Preferences show examples from your current icon theme.

- **Color and shading** come from the artwork in each icon. The extension recolors related fills, shadows and highlights together while keeping white lettering and distinct colored badges legible. It works without a specific icon theme, application name or icon shape.
- **Simple icons** use contrasting tones for foreground and background to keep lettering and fine lines legible. Transparent edges stay intact.
- **Single-color symbols on dark gray backgrounds** can switch to a dark symbol on a light background in light mode. White strokes that touch the background and layered shadows favor a deeper tone. In dark mode, the symbol brightens against the darker background.
- **Two main colors** can become two shades of the system accent. The extension identifies the background separately and groups related colors in a gradient, even when one layer partly covers another.
- **Logos with three or more main colors** keep their artwork. A distinct background can follow the accent whether it starts out white, gray or colored. Photos and low-contrast designs may stay unchanged.
- **Keep original colors** lets you exclude an app. Search for it in preferences and turn on its switch. Turn the switch off to resume automatic coloring. If that app appears in the preview, its icon updates too.

## One accent across three icon themes

All three rows use the green accent. From left to right the apps are Calculator, Settings, Clocks, Files, Calendar, Text Editor and System Monitor.

![Tela-circle, Papirus and Adwaita retain their distinct outlines and details with a green accent](docs/images/themes.png)

Accent Icons rendered these previews on its own. The artwork depends on your theme version and available fallback icons. The extension only changes how GNOME Shell displays icons. Disable it to undo the colors. Theme files stay untouched.

## Icon cache

GNOME chooses the icon size. Recently decoded originals can also serve other accents.

- **App grid** prepares icons for up to 48 apps during idle time. Folders do not count toward this limit. Icons that GNOME already created are left in place. The extension remembers which icons to leave alone and reuses that decision across locations while the source and settings match.
- **Window previews** use a matching texture immediately when you open the overview. When no matching result is available, GNOME may show the original icon until the transition ends. Closing the preview cancels deferred work.
- **Display** changes the content of each icon widget while preserving the original icon source and GNOME sizing. A cache of up to 256 textures and 16 MiB of pixels allows reuse when the artwork, size and scale match. Changing the icon theme or disabling the extension clears this cache.
- **Memory** holds up to 256 results and 12 MiB of PNG data. A separate on-demand cache holds up to 128 decoded originals and 16 MiB of pixel data. Changing icon themes clears both.
- **After sign-in** the extension checks artwork content, size, color scheme and rendering version. A disk hit can skip decoding and recoloring for common icons. Large files and embedded resources may require decoding first to verify the pixels.
- **Disk storage** covers theme artwork, app icons under system icon directories and application PNGs matching the processing size. Only the rendered result or a marker to keep the original is saved. Ordinary local files and other temporary images stay in memory. Damaged PNGs are regenerated. The extension monitors theme icons referenced by symbolic links and their targets. In-memory icons over 4 MiB keep their original colors.

The disk cache holds up to 512 entries and 24 MiB of file contents. It lives in `~/.cache/accent-icons@gnome.mmoe.work/` by default and respects `XDG_CACHE_HOME`. To clear it, disable the extension and delete that cache subdirectory.

## Build from source

Install the GNOME Shell command-line tools, GLib tools, GNU gettext, GJS and GdkPixbuf. Run the tests and build the ZIP from the repository root.

```sh
gjs -m tests/regression.js
gjs -m tests/universal.js
gjs -m tests/boundaries.js
gjs -m tests/strokes.js
gjs -m tests/queue.js
gjs -m tests/display.js
gjs -m tests/cache.js
gjs -m tests/sources.js
gjs -m tests/stress.js
./build.sh
```

On a GNOME Shell installation with headless mode and system accents, run `tests/shell/run.sh` to check grid sizing, same-size refreshes, drag coordinates and folder animations. The test also verifies activation during a source change, recoloring of preloaded textures and restoration of the original on disable. The test needs Bash, D-Bus and unzip. It uses a temporary directory and a private session.

With the pink and blue Tela-circle variants installed, run `gjs -m tests/native-accent.js` to compare icons that change color between variants. This optional test checks accent coverage, white symbols, separate color marks and alpha at three sizes. It skips the comparison when the reference themes are missing.

Run `gjs -m tests/audit.js icons/*.svg` to check your own artwork. The audit scales each input to 80 pixels on its longest side, removes duplicates and checks alpha, dimensions and tonal range across nine accents in both light and dark modes. Warnings flag icons for visual inspection. Fine strokes and local contrast still need a visual check.

Run `gjs -m tests/benchmark.js previous-source-directory icons/*.svg` to compare rendering speed. The script verifies identical output before alternating the two versions over eight rounds. It reports median batch time and the 95th percentile per icon, including PNG encoding and excluding file access and desktop display.

See the [maintenance notes](docs/maintenance.md#maintenance-notes) for icon processing, cache invalidation, cleanup and maintainer responsibilities before submission.

Code is licensed under [GPL-2.0-or-later](COPYING). Icons and trademarks in the previews belong to their respective owners.
