# YouTube 高级倍速

安装 Tampermonkey 扩展后，打开[脚本安装链接](https://raw.githubusercontent.com/l1374l/youtube-advanced-playback-speed/main/youtube-advanced-playback-speed.user.js)，在提示页确认安装或更新。

如果安装链接无法打开，可从 [GitHub 源码](youtube-advanced-playback-speed.user.js)复制完整脚本，在 Tampermonkey 的编辑器中粘贴并保存。已有旧版时，请在原条目中覆盖代码，以沿用之前的设置。

## 使用方法

在桌面版 YouTube 的视频播放页，打开播放器设置里的「播放速度」。可以使用自定义档位、滑条和增减按钮，在 0.25× 到 4× 之间调节。脚本会记住选择的速度。

在桌面版 Shorts 中，打开播放器上方的「其他操作」，再选择「播放速度」。Shorts 和普通视频共用自定义档位和上次选的倍速。

在 Tampermonkey 菜单中选择「编辑 YouTube 倍速档位」。用逗号分隔数值，最多输入 12 个档位。清空输入框并确认即可恢复默认档位。

有简体中文字幕时会优先使用。找不到简体字幕时，会在 YouTube 提供相应翻译选项的情况下自动切换为简体中文。

## 致谢

字幕功能的灵感来自 [qwertyuiop6 的自动简体字幕脚本](https://gist.github.com/qwertyuiop6/8499fe086491da90617fe17c32716d4e)。
