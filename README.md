# Accent Icons

**简体中文** / [English](README.en.md)　[下载最新版](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[反馈问题](https://github.com/adogecheems/gnome-accent-icons/issues)

让 GNOME 应用网格和 Dock 里的图标跟随系统强调色，同时保留每个图标的轮廓和透明边缘。在「设置 → 外观」里换一种颜色，图标就会随之更新。只需安装 Accent Icons，无需更换图标主题。

![同一组应用的原图、浅色模式下的粉色强调色和深色模式下的蓝色强调色](docs/images/preview.png)

微信的白色气泡变成深粉色，绿色底板换成浅粉色。VS Code 的不同色块用几档深浅分开。Chrome 的多色标志保持原色。

## 安装

[从 Accent Icons v1 升级](docs/upgrade.md)

支持简体中文和英文。扩展声明兼容 GNOME Shell 45 至 51，已在 51.2 实测。**桌面需要提供系统强调色**。没有可用强调色时，图标保持原样。

从[发布页](https://github.com/adogecheems/gnome-accent-icons/releases/latest)下载 `accent-icons@gnome.mmoe.work.shell-extension.zip`，在下载目录运行以下命令。

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

注销并重新登录，在「扩展」中启用 Accent Icons，点击齿轮打开设置。也可以运行以下命令。

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

## 配色方式

在「设置 → 外观」中选择强调色。每种强调色对应一套固定的八色色板。同一屏里，不同应用会共用相同的深色、主色、浅色和白色。设置页会显示当前主题里的示例图标。

- **简洁图标**会按图案与背景的对比度分配色阶，保留文字、透明边缘和细线。
- **多色标志**保留主体配色。只有能明确分离的近白色底板才会换成浅色。照片和难以分辨的图案可能保持原样。
- **保留应用原色**可以跳过指定应用。在扩展设置中搜索应用，打开它旁边的开关即可。关闭开关后，它将重新参与自动配色。

## 同一种强调色，不同的图标主题

下面三行都使用绿色强调色。从左到右依次是计算器、设置、时钟、文件、日历、文本编辑器和系统监视器。

![Tela-circle、Papirus 和 Adwaita 在绿色强调色下保留各自的轮廓与细节](docs/images/themes.png)

预览由 Accent Icons 单独渲染。主题版本和可用的后备图标会影响实际效果。扩展只改变 GNOME Shell 中的显示，停用即可撤销配色，不会改写主题文件。

## 从源码构建

安装 GNOME Shell 命令行工具、GLib 工具、GNU gettext、GJS 和 GdkPixbuf。在仓库根目录运行测试并生成安装包。

```sh
gjs -m tests/regression.js
./build.sh
```

代码采用 [GPL-2.0-or-later](COPYING) 许可。示例图标和商标归各自权利人所有。
