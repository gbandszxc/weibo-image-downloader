# 技术细节

> 维护时机：图片 URL 转换规则、批量下载策略、X 动图 GIF 转换实现或微博 Live Photo 合并机制发生变化时，同步更新本文档。

## 图片URL转换

**微博图片URL**通常包含尺寸标识：
- `thumb180` / `orj360` - 缩略图
- `bmiddle` - 中图
- `mw690` - 大图
- `large` - 原图

**X平台图片URL**使用查询参数：
- `name=small` - 缩略图
- `name=large` - 大图
- `name=orig` - 原图

脚本会自动将任意尺寸的URL转换为原图URL，下载始终使用原图。

长按选择弹窗只做预览，缩略图与下载 URL 分离：

- 微博：取列表页同源的 `orj360` 变体（GIF 保持 `.gif`），另有 `pic_infos[*].thumbnail`（`wap180`）兜底；视频用 `page_info.page_pic`（`orj480`）
- X：列表 DOM 已渲染的图片直接复用 `img.src`（通常 `name=900x900`）；接口/视频/GIF 封面用 `name=small`（680px）
- 弹窗按四列平铺（12 图微博即 4×3），超过可视高度时网格内滚动；类型角标与勾选圈固定在缩略图层，不随网格行高漂移

## X 帖子识别与媒体解析

脚本逐个检查 X 的 `article` 节点。旧版 X 通过帖子和作者节点的 `data-testid` 定位，新版 X 通过帖子自身操作栏的回复控件识别帖子，并用时间链接提取帖子 ID。列表页的下载按钮紧跟同排时间链接，详情页和媒体预览右栏使用顶部作者行。触屏版缺少悬停标记时，优先使用帖头的时间链接，其次放在帖头的“更多”菜单前。

新版图片预览左栏的轮播提供当前主帖的图片。脚本按当前 URL 的帖子 ID 将轮播媒体关联到右栏主帖，并合并接口返回的补充媒体。新版 GIF 播放器去掉媒体容器标记后，可通过 `tweet_video_thumb` 封面识别 GIF。

X 只展示封面时，脚本从本帖的 `img.src` 或 `video.poster` 提取 `pbs.twimg.com/tweet_video_thumb/` 下的媒体 ID，生成 `https://video.twimg.com/tweet_video/<ID>.mp4`。播放器挂载后优先使用视频直链，合并重复封面，跳过嵌套帖和普通视频封面。

页面未提供视频直链时，通过 `TweetResultByRestId` 读取媒体，并选择最高码率的 MP4。普通响应的媒体位于 `result.legacy.extended_entities.media`；限制回复等可见性策略可能返回 `TweetWithVisibilityResults`，此时先展开 `result.tweet` 再读取媒体。引用帖也按相同规则展开，避免漏掉其图片。纯视频帖只有在开启视频下载且解析到媒体后才显示下载按钮。

## 下载策略

- 批量下载使用小型并发池：普通文件按 CPU 核心数取 2–3 路并行（上限 3），批量中存在 X GIF 转换任务时降为 2 路（量化编码为 CPU 密集）；每个 worker 领取下一个任务前保留 `DELAY_MS`（300ms）间隔并乘 0.5–1.5 均匀随机抖动（均值不变，不牺牲平均速度，避免固定间隔形成完全规律的请求节奏），对平台的发起频率与早期串行逐个下载一致，仅缩短整体等待时间。单个任务的意外异常只计入失败数，不中断池中其余任务
- 微博图片及视频直链优先经 `GM_download`（显式 `saveAs: false`）保存，`onload` 确认后按钮显示「完成」；未授权下载权限或直链失败时回退。Tampermonkey 建议使用「浏览器 API」下载模式，内部管线或下载接管工具可能忽略名称、下载中断或长时间无响应
- X 图片（`pbs.twimg.com`）在**已知支持 `GM_download(Blob)` 的脚本管理器**（Tampermonkey、ScriptCat）上不走直链：使用 `GM_xmlhttpRequest` 获取原图 Blob，失败时回退页面 `fetch`（不携带凭据），Blob 再经 `GM_download`（`saveAs: false`）静默保存。这样隔离 CDN 原文件名与模板文件名，避免直链下载虽然报告成功却按 CDN hash 命名；原图字节不重新编码。其他引擎（如 X浏览器、Violentmonkey）对 Blob 不保证支持且可能不回调，其 X 图片直接走直链 `GM_download`（静默、支持 `name`），避免 8 秒超时与保存确认弹框。引擎能力由 `GM_info.scriptHandler` 判断。默认与自定义模板仍共用 `buildMediaDownloadJobs`
- Blob 产物（X 图片字节、X GIF 转换、LivePhoto 合并/配对）与直链共用 `GM_download`（`saveAs: false`）通道：静默落盘且保留模板名；不可用或失败时回退浏览器原生 `a[download]` 保存并报告「已发起」。Blob 通道带 `BLOB_GM_DOWNLOAD_TIMEOUT_MS`（8 秒）超时：不支持 Blob 的引擎既不回调 `onload`/`onerror` 也不返回 `false`，超时会先 `abort` 挂起任务再回退，避免批量下载永久挂起、按钮卡在「下载中」；某次 Blob 保存超时或明确拒绝后，本页后续 Blob 直接走原生保存（会话级降级），X 图片同时改走直链，不再逐文件等待。该回退通道严格遵循用户「每次询问」设置，开启时逐文件弹出保存对话框，属浏览器安全设计，脚本无法绕过。已知个别下载接管工具或脚本管理器「下载 BETA」模式会忽略 `GM_download` 对 Blob 的命名，以内部 UUID + 内容嗅探扩展名落盘（例如把动态照片存成 `*.exif`），排查方式见 [常见问题](FAQ.md)
- 直链回退链：`GM_download` 失败 → `GM_xmlhttpRequest`（失败回退页面 `fetch`）拉取完整字节 → `a[download]` 保存 → 仍失败走二进制兜底。回退时 toast 只显示成功/失败数量，不在主流程中追加引导；保存位置弹窗与下载权限的排查方式见 [常见问题](FAQ.md)。`GM_download` 不可用（如 Violentmonkey）属正常降级
- 微博 status 接口结果缓存采用 LRU 上限（50 条，含请求中的 Promise）：Map 迭代保持插入序，命中后重插队尾，超限逐出队首；避免 SPA 长时间刷 feed 时缓存（每条为完整帖子 JSON）无界增长

## X 动图转换（MP4 → GIF）实现

「X平台GIF自动转换」开启时，转换在浏览器本地完成：解码 MP4，再编码为循环播放的 `.gif`，不上传媒体、不加载外部运行时脚本。转换保留源视频尺寸和完整时长，以 20 FPS 采样、每帧最多 256 色编码；自动合并重复帧、裁剪变化区域并复用未变化像素，无损减少编码后的冗余数据，不额外降低颜色数、尺寸或采样帧率。压缩效果取决于画面变化程度，GIF 文件通常仍比 MP4 大，较长或较高分辨率的动图转换会更慢、占用更多内存。转换失败会计入下载失败数量，可关闭自动转换后重试下载 MP4 源文件。

若首次取帧只得到全黑或透明像素，脚本保持视频时间不变，等待 16 毫秒后清空主线程 Canvas，再从视频重读一次。若首帧重读后仍无可见非黑像素（例如蜂窝网络下 Chromium 将 `preload="auto"` 降级为 `metadata`，离屏视频在 `loadeddata` 后挂起启动而尚未解码首帧），脚本会先跳转到非零时间（`Math.min(0.05, duration / 2)`）再退回 `0` 以唤醒解码管线，并在像素仍全透明时做短暂重读；后续帧全透明时同样短暂重读。仅当重读得到可见非黑像素，或将未绘制的全透明空帧更新为真实不透明黑帧时才替换首次结果，原片中的黑帧及其时长会保留，极暗但有颜色的画面无需重读。

转换会在颜色量化前跳过像素完全相同的重复帧，并优化像素扫描。支持 Web Worker 时，全页最多使用两个线程处理量化、颜色映射、差分压缩和 GIF 编码；支持 OffscreenCanvas 时，帧绘制及像素读取也在 Worker 中完成。主线程按原帧序组装独立编码的 GIF 帧片段，每次转换最多保留三个待量化帧和三个待编码帧，不缓存整段视频的原始像素，也不反复扩容整段 GIF 的编码缓冲区。低核心数设备使用一个 Worker；Worker 或离屏绘制不可用、报错或超时时自动回退，并在主线程计算步骤间让出执行权，优先响应页面输入。X 公开媒体的 fetch 下载回退不携带凭据，以兼容 CDN 的跨域策略。

### 性能验证记录

2026-10-11 在 Windows 11、Chrome 154、20 逻辑核心设备的当前 X 页面，以 [1280×720、5.6 秒的示例帖第二段动图](https://x.com/catboyhannibaI/status/2107894103069405534) 验证滚动响应：原量化并行版本的三次纯转换测到 82–89 个主线程长任务，帧间隔峰值约 152–170ms；移出帧绘制、差分和编码后，纯转换测试为 0 个主线程长任务、帧间隔峰值 55ms。长按选择、实际保存和转换期间翻页也通过验证，保存用时约 10.7 秒，产物为 34,135,778 字节、80 帧、5.6 秒的循环 GIF，与优化前 SHA-256 一致。滚动加载时仍能观察到 X 自身及其他扩展的长任务；此结果仅代表该样本与设备，未测功耗或风扇噪声。

## 微博 Live Photo 合并（JPEG + MOV → 单文件 Motion Photo）

> 本文保留项目集成视角的功能说明；格式知识、真机逆向全程、A/B 实测证据与平台适配方法详见 [LivePhoto 格式逆向与实现](LIVEPHOTO.md)。

「微博LivePhoto自动合并」开启时，脚本在浏览器本地把 Live Photo 的封面图与 `.mov` 视频合并为单文件 Motion Photo，命名为 `weibo_帖子ID_序号.MP.jpg`（遵循 Google Motion Photo 规范建议的 `*.MP.jpg` 模式），全程纯字节拼接，不重新编码、不转码。关闭该设置时改为保存 **Apple Live Photo 配对文件**（同名 `.jpg` + `.mov`，见下节）；合并过程中任何一步失败（拉流失败、视频不是 ISO-BMFF 容器等）也会自动回退为配对保存，并在 toast 中提示。

**输出文件布局**（实现位于 `src/livephoto.ts` 的 `buildMotionPhoto`，与用户 ColorOS 16 真机文件逐字节对照对齐，并经 A/B 变体真机实测确认）：

```
┌──────────────────────────────────────────────┐
│ JPEG 原始字节（不重编码）                      │
│  EXIF：注入 UserComment="oplus_11534336" 标记 │
│  XMP APP1（依 Adobe 建议排在 Exif APP1 之后）  │
│  MPF APP2（NumberOfImages=2，紧跟 XMP）        │
├──────────────────────────────────────────────┤
│ GainMap 数据（复用主图字节占位，真机布局）      │
├──────────────────────────────────────────────┤
│ 16 字节 0 填充                                │
├──────────────────────────────────────────────┤
│ 视频原始字节（ISO-BMFF；QuickTime brand 原位   │  ← 视频起点
│  等长补丁为 isom/mp41，不转码、不移动 moov）    │
└──────────────────────────────────────────────┘ 视频结束于文件末尾（EOF）
```

XMP 字段与 ColorOS 16 真机文件对齐（无 xpacket 包裹、无 MicroVideo 旧字段），所有长度/偏移字段统一为**视频精确字节数**（视频结束于 EOF，"从文件末尾回退"与"目录顺序读取"两类实现都能正确定位）：

- **Google 新格式**：`GCamera:MotionPhoto="1"`、`GCamera:MotionPhotoVersion="1"`、`GCamera:MotionPhotoPresentationTimestampUs`（解析视频 `moov/mvhd` 取真实时长，无 moov 时回退 iPhone Live Photo 惯例 1.5s，真机样本 ≈1.37s 同量级）+ `Container:Directory`（`Primary` 项 + `MotionPhoto` 项）；
- **OPPO/一加（ColorOS 16）**：`OpCamera:MotionPhotoOwner="oplus"`、`OpCamera:OLivePhotoVersion="2"`、`OpCamera:VideoLength="视频字节数"`，配套 EXIF `UserComment="oplus_11534336"`（ColorOS 16 真机原值；14 时代为 "Oplus_8388608"，标记值随系统版本变化）与 **MPF APP2 段（NumberOfImages=2）**；
- 注意 ColorOS 16 真机已不写 `GCamera:MicroVideo` 旧字段与 xpacket 包裹，产物保持一致以免干扰解析。

**OPPO 识别触发点（A/B 变体真机实测，ColorOS 16.0.10.501）**：同一微博素材生成四个候选变体侧载真机——V1 全复刻（XMP 三条目 + GainMap 数据 + MPF 双条目 + 真实 PTS）、V2 仅 XMP 三条目（MPF 单条目）、V3 仅 MPF 双条目（XMP 两条目）、V4 真机视频段。结果 **V1/V3/V4 可识别播放、V2 显示静态图**：MPF `NumberOfImages=2`（Primary + GainMap 条目 + GainMap 数据 + 16B 填充）是识别的必要充分条件，XMP 三条目、GainMap 声明、视频内容、PTS 取值均非关键。产物据此按 V3 最小已验证布局实现（与真机验证通过的 V3 文件逐字节一致），代价是文件体积约增加一倍（GainMap 数据复用主图字节，仅占位满足结构校验）。

**飞牛相册识别触发点（A/B 第 2/3 轮真机实测，fnOS）**：第 1 轮 8 个单变量变体（MicroVideo 双写、Make 伪装、jxrs 尾标、ICC/QTI 段移植、SEFT 封装、MPF 长度自洽、扩展名对照）全部失败；第 2 轮锁定根因——**微博封面图转自 iPhone，EXIF `Make="Apple"` + Apple MakerNote（ContentIdentifier 配对标记）使飞牛按厂商分支走 Apple 配对路线，对内嵌视频视而不见**。X2（伪装 Pixel + 清 Apple 痕迹）与 X3（伪装 OnePlus + 清 Apple 痕迹，保留 oplus XMP）均可识别，而仅加 xpacket 包裹的 X1 仍失败。合并流程现已内置去 Apple 化（`neutralizeAppleExif`：Make/Model 改写为 OnePlus/OnePlus 13、MakerNote 条目中和、孤儿数据清零），产物与真机验证通过的 X3 逐字节一致。

实现要点：

- JPEG 段按 marker 结构逐段解析定位插入点，绝不全文件搜索 `FF D9` 找 EOI（EXIF 内嵌缩略图含假 EOI）。已有普通 XMP 段时整段原位替换；已含 `MotionPhoto`/`MicroVideo` 标记的图片拒绝重复合并。
- EXIF 注入通过 TIFF IFD 结构化改写完成：在 Exif IFD 中按 tag 序插入 UserComment 条目，条目表增长 12 字节，所有指向表后数据的偏移同步平移（缩略图 IFD 指针、MakerNote 数据块整体后移，MakerNote 内部偏移以其自身为基不受影响）；结构不符合预期时跳过注入，不影响合并。
- MPF 段按 CIPA 规范大端 TIFF 编码，`MPEntry` 的 size/dataOffset 均**相对 MPF TIFF 起点**填写（真机同值 50）；Primary 条目 size = 含 MPF 段在内的 JPEG 部分总长，GainMap 条目 size = 主图字节数、dataOffset 指向 JPEG 尾部之后。
- 视频必须是 ISO-BMFF 容器（字节 4-7 为 `ftyp`）。微博 LivePhoto 视频存在 QuickTime MOV（`ftyp qt`）与 MP4 两种，前者会被原位等长补丁为 `isom`/`mp41` brand——box 尺寸不变、`stco` 偏移无需修补，主流播放器直接兼容；已是 MP4 brand 的视频保持原样。
- **iPhone 原始多轨视频裁剪**（A/B 第 5 轮真机实测）：未转码的 iPhone 实况视频含 4 条 `auxv` 深度辅助轨、LPCM 裸音轨与 4 条 `mebx` 元数据轨，OPPO 相册动图播放器识别正常但**播放失败**（Windows/飞牛正常）。合并前按轨道裁剪（`stripVideoAuxiliaryTracks`）：仅保留视频轨（hdlr=vide）与 AAC 音轨（soun+mp4a），删除 trak box 重组 moov——仅处理 moov 后置布局（此布局下 mdat 不移动、`stco` 绝对偏移天然有效），faststart 视频为微博转码产物、结构干净，保持原样。
- 不写 Samsung SEFT 尾部：厂商真机文件均无尾部，且 SEF 尾部会使"文件末尾-长度"定位到错误位置。取舍是**三星相册不识别本产物**（三星相册依赖 SEFT trailer）；Google 相册、Windows 11 照片按 XMP 识别不受影响。

**实测/资料兼容性矩阵**：

| 平台 | 动态效果 | 说明 |
| --- | --- | --- |
| Windows 11 照片（2023+） | ✓ 实测 | 按 XMP 识别 |
| Google 相册（App/Web） | ✓ | 新旧格式双写 |
| OPPO/一加（ColorOS 16） | ✓ 实测 | ColorOS 16.0.10.501 真机 A/B 变体实测；触发点为 MPF 双条目 |
| 小米（HyperOS） | ✓ 理论兼容 | 官方文档：按 XMP 的 MotionPhoto 关键字索引；仅 HyperOS 支持第三方合成产物 |
| 飞牛相册（fnOS） | ✓ 实测 | 按厂商分支解析：需去 Apple 化（封面图转自 iPhone，Make=Apple 触发其配对文件分支），已内置处理 |
| 三星相册 | ✗ | 依赖 SEFT trailer，与 OPPO 布局互斥，本产物不写 |
| macOS 预览/Quick Look、iOS 相册 | ✗（合并产物）✓（配对文件） | 单文件动态照片为平台限制；关闭合并时的同名 jpg+mov 配对文件一起导入照片 App 可作为 Live Photo 播放 |
| IrfanView、ACDSee、Honeyview | ✗ | 按静态图处理；ImageGlass 9.3+ 可识别 |

**传输与使用注意**：合并产物依赖 JPEG 内的 XMP/EXIF/MPF 元数据，微信普通图片、QQ、部分云盘传输会重压缩并剥掉这些段导致动态效果丢失——请使用 USB、"原图"方式或可直接保存的传输通道；落盘后等待相册重新扫描索引。

## Apple Live Photo 配对保存（关闭合并 / 合并失败回退）

Apple 生态（iOS 相册、macOS 照片）不识别任何单文件动态照片，其 Live Photo 是**成对文件机制**：同名 `.jpg`/`.HEIC` 与 `.mov` 同时导入，且两侧携带**同一个 16 字节 ContentIdentifier UUID** 时，照片 App 才会把它们关联为一个 Live Photo。实现位于 `src/apple-pair.ts`（`pairAppleLivePhoto`）。

- **jpg 侧**：EXIF MakerNote（maker `"Apple iOS"`）中 tag `0x0011`（ContentIdentifier）写入 UUID 二进制值；已有 Apple MakerNote 时原位改写，没有则按 Apple 官方布局构造（header + MakerIFD），注入方式与合并路径的 UserComment 注入同为「条目表增长 + 表后偏移平移」；无 EXIF 或结构异常时静默放弃（该侧缺配对标记，不阻断下载）。配对 UUID 优先复用 jpg 已有 ContentIdentifier（微博转存图常保留 iPhone 原始值），缺失时用 `crypto.randomUUID()` 现场生成。
- **mov 侧**：向 `moov/udta/meta(QuickTime 风格, hdlr='mdta')/keys+ilst` 注入 `com.apple.quicktime.content.identifier`（16 字节 binary data）与 `com.apple.quicktime.still-image-time`（int8 = -1，配合指示帧）；缺 `udta`/`meta`/`keys`/`ilst` 时逐级构造，祖先 box 尺寸全部重建。
- **stco/co64 修复**：微博在线视频是 faststart 布局（moov 在 mdat 之前），moov 内插入元数据会使 mdat 及其后数据整体后移，必须给 moov 内全部 `stco`/`co64` 的 chunk 绝对偏移加上 delta，否则视频索引失效（与 qt-faststart 同思路）；box 出现 `size=1`（64 位 largesize）等无法安全重建的结构时放弃注入、保留原始视频。
- **文件命名**：配对要求两侧同名（仅扩展名不同），关闭合并时保存为 `weibo_帖子ID_序号.jpg` + `weibo_帖子ID_序号.mov`（不再有 `_live` 后缀）；两个文件需**一起**导入照片 App（AirDrop 整个文件夹 / USB 同步 / 导入工具）才能配对成功，单传 jpg 或重命名任一侧都会破坏配对。
