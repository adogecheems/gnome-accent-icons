# Accent Icons

## 维护说明

提交前请阅读 [GNOME 审查规则](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)和[最佳实践](https://gjs.guide/extensions/review-guidelines/best-practices.html#submissions-require-maintainership)。维护者应能理解、测试、解释和维护所提交的代码。

### Shell 接入范围

`locations.js` 通过 [InjectionManager](https://gjs.guide/extensions/topics/extension.html#injectionmanager) 管理五处方法覆盖。首次启用时扫描已存在的组件。搜索提供方重载通过应用搜索分区所在容器的子项信号处理。

| 方法 | 用途 |
|---|---|
| `BaseIcon._createIconTexture` | 让 Shell 完成创建与测量，再跟踪新图标。 |
| `AppIcon.getDragActor` | 在拖放图标加入场景前应用已有结果。 |
| `AltTab.AppIcon.set_size` | 在切换器改变尺寸时解除旧图标的绑定。 |
| `AltTab.WindowIcon._createAppIcon` | 只处理窗口切换器生成的应用图标，跳过窗口缩略图。 |
| `WorkspaceLayout.addWindow` | 在工作区接收窗口预览时复用已有纹理。 |

支持新版本时，先核对上表中两个以下划线开头的方法和窗口预览的图标样式类。再运行 `tests/shell/run.sh`。它会检查搜索提供方的添加与销毁，并核对四个初始化方法和 `setIconSize` 在启用与停用期间保持原样。

### 排查顺序

1. 从 `extension.js` 核对设置和信号。每次启用都会创建独立的观察器、任务队列和缓存索引。扫描出错或停用时断开本实例的信号，通过自己的 `InjectionManager` 还原方法。
2. `bindings.js` 监听控件的 `gicon` 变化并撤销旧请求。`display.js` 等原图就绪后，只替换当前子控件的 `content` 引用。保留 `gicon` 和纹理本身，停用时只还原本实例写入且尚未被替换的内容。
3. 进入概览卡顿时检查 `previews.js` 与 `textures.js`。原图、尺寸与缩放匹配时复用纹理。未命中时等待动画结束。关闭概览应撤销等待，销毁图标后不得继续写入。
4. 结果过期时沿 `artwork.js`、`sources.js`、`queue.js`、`cache.js` 检查源文件、任务合并和缓存键。超时和取消不能当成成功处理。相同输入可能产生不同像素时更新缓存中的 `RENDER_VERSION`。
5. 首次扫描时，已有的子控件可能仍显示上一张图。图标来源或子控件内容更新时，撤销首次扫描建立的临时关联，再按新内容匹配 PNG。遇到没有已知来源的预载纹理时，在 Shell 线程读取纹理，再异步解码。保留原始分辨率上限，避免放大后再缩小。

图像算法位于 `tint.js, palette.js, pigment.js, paper.js, strokes.js, layers.js`。系统没有强调色键时跳过图标接入。浅色与深色的结果分别缓存。更改排除列表时只刷新成员资格发生变化的应用。修改配色时复核透明边缘、多色标记和细线对比度。

按[测试说明](../README.md)运行回归和隔离 Shell 测试。用冷缓存和热缓存分别检查图标，随后切换主题、取消概览动画、重复启停，并核对显示尺寸和原图恢复。主扩展和设置界面都要用的模块不得导入特定进程的界面库。

## Maintenance notes

Read the [GNOME review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) and [best practices](https://gjs.guide/extensions/review-guidelines/best-practices.html#submissions-require-maintainership). Before submission, the maintainer must understand, test, explain and maintain the submitted code.

### Shell integration

`locations.js` uses [InjectionManager](https://gjs.guide/extensions/topics/extension.html#injectionmanager) for five overrides. Activation scans existing widgets. A child signal on the application search section’s parent handles provider reloads.

| Method | Purpose |
|---|---|
| `BaseIcon._createIconTexture` | Track the new widget after Shell creates it at the requested size. |
| `AppIcon.getDragActor` | Apply ready artwork before the drag icon joins the scene. |
| `AltTab.AppIcon.set_size` | Release the previous switcher icon when its size changes. |
| `AltTab.WindowIcon._createAppIcon` | Handle only application icons in the window switcher, leaving thumbnails untouched. |
| `WorkspaceLayout.addWindow` | Reuse a texture when the workspace receives a window preview. |

For each new Shell version, check the two methods with leading underscores and the style class on window preview icons. Run `tests/shell/run.sh` to verify provider creation and removal. The test also checks that four initializers and `setIconSize` remain intact across activation and deactivation.

### Debugging order

1. Check settings and signals in `extension.js`. Each activation creates its own observers, queue and cache indexes. On a failed scan or deactivation, disconnect the instance’s signals and restore methods through its own `InjectionManager`.
2. In `bindings.js`, a change to the widget’s `gicon` cancels the previous request. Once the source is ready, `display.js` replaces the current child’s `content` reference. Keep the `gicon` and texture data intact. Restore only content still owned by this instance.
3. For overview performance, inspect `previews.js` and `textures.js`. Reuse textures when source, size and scale match. Defer misses until the animation finishes. Closing the overview cancels deferred work. A destroyed actor must receive no writes.
4. For stale results, check source identity, job sharing and cache keys in `artwork.js`, `sources.js`, `queue.js` and `cache.js`. Never cache timeouts or cancellations as successes. Bump `RENDER_VERSION` if the same input could produce different pixels.
5. An existing child can still show the previous icon during a source change. Discard the provisional association from the initial scan when either the source or the child changes. Use the newly loaded content to identify the current PNG. For an unfamiliar preloaded image, read the texture on the Shell thread and decode the stream asynchronously. Limit the target size to the native resolution to avoid upscaling and then downscaling.

Image processing lives in `tint.js, palette.js, pigment.js, paper.js, strokes.js, layers.js`. When the system lacks an accent key, no icon hooks are installed. Light and dark results have separate keys. Changing exclusions refreshes only apps whose membership changed. Check transparent edges, multicolor marks and thin strokes after changing colors.

Run the [documented tests](../README.en.md), including the isolated Shell test. Check cold and warm caches, theme changes, interrupted transitions, repeated toggles, display size and restoration. Keep process-specific UI libraries out of modules used by both Shell and preferences.
