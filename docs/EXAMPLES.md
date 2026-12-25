# 示例帖子

长按选择弹窗、媒体解析与缩略图回显的回归实测样本。未单独注明日期的样本以 2026-10-25 的访问和媒体解析记录为准。

## 微博

| 场景 | 链接 | 实测媒体项 | 缩略图来源 |
| --- | --- | --- | --- |
| 超过 9 张多图（12 图） | <https://weibo.com/5264098066/RnRkOFe9Z> | 12 张图片（p1–p12） | 列表/详情九宫格 `sinaimg.cn/orj360/<pid>.jpg`；接口 `pic_infos[*].thumbnail.url` 为 `wap180` |
| Live Photo | <https://weibo.com/7748326636/Q7QZqhJlO> | 1 个 Live Photo + 3 张图片（共 4 项） | `orj360/<pid>.jpg`；Live Photo 视频在 `pic_infos[*].video` |
| 视频 | <https://weibo.com/1983489812/RobnSyqB3?refer_flag=1001030103_> | 1 个视频（`page_info.type = 11`） | `page_info.page_pic`（`orj480/<pid>.jpg`） |
| GIF | <https://weibo.com/7840956949/RnTXoeikG?refer_flag=1001030103_> | 1 个 GIF（`pic_infos[*].type = gif`） | 列表九宫格 `orj360/<pid>.gif` |

接口：`GET https://weibo.com/ajax/statuses/show?id=<mblogid>&locale=zh-CN&isGetLongText=true`（同源，需登录 Cookie）。

关键字段：

- 图片：`pic_ids` + `pic_infos[id].{thumbnail,bmiddle,large,url}`
- 视频：`page_info.{page_pic, media_info.playback_list}`
- 转发帖：媒体在 `retweeted_status` 内

## X

| 场景 | 链接 | 实测媒体项 | 缩略图来源 |
| --- | --- | --- | --- |
| 英文使用指南配图（2026-12-25） | <https://x.com/taylorswift13/status/2128273056179065000> | 8 张图片，详情页显示 `↓8` | 右键按钮打开 `Choose media`，两行各 4 张缩略图，默认全选并显示 `Download (8)` |
| 视频 | <https://x.com/risenishino/status/2114327272803242143> | 1 个视频 | `video.poster` = `pbs.twimg.com/media/HVeZbISb0AA465P.jpg`；接口 `media_url_https` 同源 |
| GIF（`animated_gif`，2026-12-10 复测） | <https://x.com/desperatekisiel/status/2113589865807778210> | 1 个 GIF | `video.poster` = `pbs.twimg.com/tweet_video_thumb/HVT6xe7XIAArWIP.jpg` |
| 移动端 GIF（2026-12-18） | <https://x.com/KE_1L/status/2133491608553501044> | 1 个 GIF，播放前后均应显示 `↓1` | 封面 `pbs.twimg.com/tweet_video_thumb/HZuvTf5a4AAH04U?format=jpg&name=large` 对应 `video.twimg.com/tweet_video/HZuvTf5a4AAH04U.mp4` |
| 短 GIF 蜂窝挂起启动回归（2026-12-22） | <https://x.com/YuehuaSomniorum/status/2135034284188864958> | 1 个 GIF（0.3s、3 帧 H.264，480×480） | `video.twimg.com/tweet_video/HaEqW3zbkAAupm-.mp4`；蜂窝降级为 `preload="metadata"` 时用于回归首帧闪黑 |
| 图片 | <https://x.com/TKWcos/status/2114300648644808715> | 2 张图片 | 列表 DOM `img[src*="pbs.twimg.com/media/"]?format=jpg&name=900x900` |
| 新版 X 多图详情与预览（2026-12-10） | [推文详情](https://x.com/Leander45690/status/2130606422820089928) · [图片预览](https://x.com/Leander45690/status/2130606422820089928/photo/1) | 2 张图片 | 详情帖内图片、预览左栏轮播的 `img.src` |

X 图片 CDN 用 `name` 参数取尺寸（`thumb` / `small` / `900x900` / `orig`）；视频与 GIF 的封面同样位于 `pbs.twimg.com`，可直接作为弹窗缩略图。
