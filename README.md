# Accent Icons

**简体中文** / [English](README.en.md)　[下载最新版](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[反馈问题](https://github.com/adogecheems/gnome-accent-icons/issues)

让 GNOME 应用网格和 Dock 里的图标跟随系统强调色，同时保留每个图标的轮廓和透明边缘。在「设置 → 外观」里换一种颜色，图标就会随之更新。只需安装 Accent Icons，无需更换图标主题。

![同一组应用的原图、浅色模式下的粉色强调色和深色模式下的蓝色强调色](docs/images/preview.png)

以微信为例，气泡换成强调色，底色变浅。Telegram 的纸飞机保持白色，只有背景换色。像 Chrome 这样靠多种颜色辨认的图标，扩展可能保留原色。

## 安装

[旧版内置配色用户的升级说明](docs/upgrade.md)

支持简体中文和英文。扩展声明兼容 GNOME Shell 45 至 51，已在 51.2 实测。**桌面需要提供系统强调色**。如果设置页中的两个配色开关均不可用，扩展会保留原图。

从[发布页](https://github.com/adogecheems/gnome-accent-icons/releases/latest)下载 `accent-icons@gnome.mmoe.work.shell-extension.zip`，在下载目录运行以下命令。

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

注销并重新登录，在「扩展」中启用 Accent Icons，点击齿轮打开设置。也可以运行以下命令。

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

## 选择哪些图标换色

默认情况下，圆形和非圆形图标都参与配色。扩展根据图案和背景的对比度决定哪些区域适合换色。切换浅色或深色模式时，配色会自动更新。

| 想要的效果 | 在 Accent Icons 设置中操作 |
| --- | --- |
| 只调整圆形图标 | 关闭「非圆形图标和新生成的圆形图标」，保留「原本就是圆形的图标」 |
| 保留已有圆形图标的配色 | 关闭「原本就是圆形的图标」 |
| 让某个应用始终使用原色 | 搜索应用名称，在「保留应用原色」下**打开**对应开关 |

例如，想让微信一直保持绿色，可以在「保留应用原色」中打开微信的开关。关闭它，微信就会重新跟随系统强调色。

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
