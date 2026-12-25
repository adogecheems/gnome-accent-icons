# Accent Icons

**简体中文** / [English](README.en.md)　[下载最新版](https://github.com/adogecheems/gnome-accent-icons/releases/latest)　[反馈问题](https://github.com/adogecheems/gnome-accent-icons/issues)

让 GNOME 应用网格和 Dock 里的图标跟随系统强调色，同时保留每个图标的轮廓和透明边缘。在「设置 → 外观」里换一种颜色，图标就会随之更新。只需安装 Accent Icons，无需更换图标主题。

![同一组应用的原图、浅色模式下的粉色强调色和深色模式下的蓝色强调色](docs/images/preview.png)

微信的气泡保持白色，底色跟随系统强调色。VS Code 的折面保留深浅层次，Chrome 的多色标志保持原色。

## 安装

[从旧版升级](docs/upgrade.md)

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

## 哪些位置会跟随强调色

- 应用网格、文件夹预览、Dock 和拖动应用时的图标
- 搜索中的应用结果，以及文件等分类旁的搜索提供程序图标
- Alt+Tab 应用切换器和窗口切换器中的应用图标
- 活动概览中窗口预览下方的应用标志

这些位置共用缓存和「保留应用原色」设置。窗口缩略图、搜索内容图片、系统操作和状态图标保持原样。不同版本的 GNOME Shell 或第三方界面可能使用不同的组件，实际覆盖范围会有差异。

## 配色方式

在「设置 → 外观」中选择强调色。同一强调色下，图标尽量共用相近的底色。图案按原有明暗连续调整，白色文字和细线需要对比时会用较深的底色。设置页会显示当前主题里的示例图标。

- **主色与层次**由每张图标自身决定。扩展把同一色系的底板、阴影和高光一起换色，保留白色字形和独立的彩色标记。识别过程不依赖特定主题、应用名称或图标轮廓。
- **简洁图标**会按图案与背景的对比度分配色阶，保留文字、透明边缘和细线。
- **深灰底上的单色图案**在浅色外观下可以改用浅底深图案。若白色细线直接贴着底色，或图案有多层阴影，扩展会优先保留深底。切换到深色外观时，图案会随底色调整亮度。
- **多色标志**保留主体配色。能从外缘分离的灰色、白色和彩色底板都可以跟随强调色。照片和难以分辨的图案可能保持原样。
- **保留应用原色**可以跳过指定应用。在扩展设置中搜索应用，打开它旁边的开关即可。关闭开关即可恢复自动配色。若该应用在设置页的预览中，预览也会随开关更新。

## 同一种强调色，不同的图标主题

下面三行都使用绿色强调色。从左到右依次是计算器、设置、时钟、文件、日历、文本编辑器和系统监视器。

![Tela-circle、Papirus 和 Adwaita 在绿色强调色下保留各自的轮廓与细节](docs/images/themes.png)

预览由 Accent Icons 单独渲染。主题版本和可用的后备图标会影响实际效果。扩展只改变 GNOME Shell 中的显示，停用即可撤销配色，不会改写主题文件。

## 图标缓存

GNOME 仍然决定图标大小。切换强调色时，最近解码过的原图可以直接用于新配色。

- **窗口预览**在进入概览时直接复用匹配的纹理。如果纹理还没准备好，GNOME 会先显示原图，等进入动画结束再处理。提前关闭预览会取消尚未开始的任务。
- **显示**只替换当前控件的显示内容，保留原始图标来源和 GNOME 的尺寸计算。图标、尺寸与缩放比例匹配时可复用配色纹理。缓存最多保存 256 份纹理，像素数据上限为 16 MiB。更换图标主题或停用扩展会清空纹理缓存。
- **内存**最多保存 256 条配色结果，PNG 数据上限为 12 MiB。原图另有一份按需使用的缓存，最多 128 张，像素数据上限为 16 MiB。更换图标主题时会清空两者。
- **重新登录**后，扩展会核对主题文件或应用图标的内容、尺寸、配色和算法版本。命中磁盘缓存时，常规图标可以跳过原图解码和配色。大型文件和内嵌资源可能需要先解码再核对像素。
- **写入范围**包括主题图标、系统图标目录里的应用图标，以及与处理尺寸一致的应用 PNG 图标。磁盘上只保存配色结果或保留原色的标记。普通本地文件和其他临时图片仅使用内存缓存。损坏的缓存图片会重新生成。主题通过符号链接引用其他图标时，扩展会跟踪链接及其目标。超过 4 MiB 的内存图标保持原样。

磁盘缓存最多保存 512 条结果，文件内容合计上限为 24 MiB。默认目录是 `~/.cache/accent-icons@gnome.mmoe.work/`。设置了 `XDG_CACHE_HOME` 时，缓存位于该目录下。需要清理时，停用扩展并删除该缓存子目录即可。

## 从源码构建

安装 GNOME Shell 命令行工具、GLib 工具、GNU gettext、GJS 和 GdkPixbuf。在仓库根目录运行测试并生成安装包。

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

在支持系统强调色和无头模式的 GNOME Shell 上，可用 `tests/shell/run.sh` 检查网格尺寸、同尺寸刷新、拖放坐标和文件夹动画。测试也会检查换图期间启用扩展、读取预载纹理和停用后还原原色。脚本需要 Bash、D-Bus 和 unzip，在临时目录和独立会话中运行。

如果已安装 Tela-circle 的粉色版和蓝色版，还可以运行 `gjs -m tests/native-accent.js`。测试会在三种尺寸下对照实际有变色的图标，检查主色覆盖、白色图案、独立彩色标记和透明度。缺少参考主题时会跳过这项测试。

也可以运行 `gjs -m tests/audit.js 图标目录/*.svg` 检查自己的图标。每张图按最长边 80 像素读取，去重后在九种强调色和深浅外观下检查透明度、尺寸与明暗范围。警告用于筛选值得目测的图标。细小笔画和局部色差仍需查看实际效果。

运行 `gjs -m tests/benchmark.js 旧版源码目录 图标目录/*.svg` 对比两个版本的渲染速度。脚本先核对输出是否相同，再交替运行八轮，报告整批耗时中位数和单个图标耗时的第 95 百分位数。计时包含 PNG 编码，排除文件读取和桌面显示。

[维护说明](docs/maintenance.md)涵盖图标处理流程、缓存失效、停用清理和提交前的维护责任。

代码采用 [GPL-2.0-or-later](COPYING) 许可。示例图标和商标归各自权利人所有。
