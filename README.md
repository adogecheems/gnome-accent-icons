# Accent Icons

**简体中文** / [English](README.en.md)　[下载安装包](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[反馈问题](https://github.com/adogecheems/gnome-accent-icons/issues)

让 GNOME 应用网格和 Dock 中的应用图标跟随系统强调色。单独启用时保留图标轮廓和透明边缘。想要统一圆形轮廓，可搭配 [Round Icons v11](https://github.com/adogecheems/gnome-round-icons/releases/tag/v11)。

![微信、腾讯会议、ChatGPT、VS Code、QQ、VLC 和 Chrome 的原图、仅圆形化、仅配色和组合效果](docs/images/split.png)

## 安装

下载发布页的 ZIP 文件，在下载目录执行以下命令。

```sh
gnome-extensions install --force accent-icons@gnome.mmoe.work.shell-extension.zip
```

注销并重新登录后，启用扩展并打开设置。

```sh
gnome-extensions enable accent-icons@gnome.mmoe.work
gnome-extensions prefs accent-icons@gnome.mmoe.work
```

声明兼容 GNOME Shell 45 至 51，已在 51.2 实测。需要桌面提供系统强调色。未提供时图标保持原样。若正在使用内置配色的 Round Icons v10，请先升级至 v11 或停用旧版。

## 配色与例外

在 GNOME「设置 → 外观」选择强调色。简洁的白色标志可以变为浅底彩色图案。对于复杂标志，扩展会根据轮廓和对比度选择只换背景或保留原色。

- 两个配色开关默认开启，分别控制非圆形图标和原本就呈圆形的图标。
- 与 Round Icons 一起使用时先处理形状，新生成的圆形图标归第一个开关管理。启用顺序不影响结果。
- 在「保留应用原色」下打开某个应用的开关，即可跳过该应用的配色。原有的形状设置仍然生效。

停用 Accent Icons 会撤销配色，保留 Round Icons 的形状处理。扩展不会改写主题文件。

## 从源码打包

安装 GNOME Shell 命令行工具、GLib、GNU gettext、GJS 和 GdkPixbuf。运行 `gjs -m tests/regression.js` 测试，再运行 `./build.sh` 生成独立安装包。

代码采用 [GPL-2.0-or-later](COPYING) 许可。示例图标和商标归各自权利人所有。
