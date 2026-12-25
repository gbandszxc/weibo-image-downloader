# 开发指南

> 维护时机：构建、测试或发布流程变化，测试文件/fixture 结构调整，或关键依赖增减时，更新本文档。

## 常用命令

```bash
bun install
bun run build
bun run typecheck
bun run test
bun run test:placement
bun run verify:dist
```

- `bun run typecheck` 使用 TypeScript 7（Go 原生编译器，包名 `typescript@7`，bin 仍为 `tsc`）执行 `tsc --noEmit` 校验类型；TS7 起 `types` 默认为空数组，需在 `tsconfig.json` 显式声明依赖的 `@types` 包；`bun run test` 通过 `node --experimental-strip-types` 直接运行，无需预编译

## 目录与测试结构

- 源码位于 `src/`，全部为 TypeScript；测试（`tests/*.ts`）与源码同为 TypeScript
- `src/i18n.ts` 集中维护中英文界面文案。页面加载时按 `navigator.languages` 的顺序匹配 `zh` 和 `en`，列表为空时读取 `navigator.language`，不支持的语言回退英语。`tests/settings.test.ts` 覆盖语言优先级、地区变体、回退及菜单切换后的语言与持久化状态。
- 平台实现位于 `src/platforms/`，共享流程通过统一适配器调用
- `bun run test:placement` 可单独校验微博/X 各页面按钮位置是否回归
- `tests/filename-template.test.ts` 回归模板渲染、日期时间格式与错误提示、作者和发布时间提取，覆盖微博接口、移动端、页面时间和 X 推文 ID 回退。`tests/utils-download.test.ts` 同时验证 X 图片在直链下载忽略指定名称时，默认及自定义模板仍通过字节保存通道生效
- `tests/download-state.test.ts` 模拟下载按钮和弹窗交互，验证命名面板能独立预览与保存两个平台的模板，并在格式修正后清除提示。
- `tests/fixtures/x-gif-dom.json` 保存了通过 chrome-devtools 提取的 X GIF 示例详情页及回复媒体结构；`tests/x-platform.test.ts` 基于该结构 mock 识别流程，`tests/x-gif.test.ts`、`tests/x-gif-workers.test.ts` 和 `tests/utils-download.test.ts` 无网络回归转换产物、真实 Worker 的帧序与失败回退、下载开关和资源清理。X 更新结构时可替换 fixture 并执行 `bun run test`
- `tests/livephoto-merge.test.ts` 用合成 JPEG/视频字节回归微博 Live Photo 合并产物（XMP 插入、Samsung SEF trailer、偏移与错误回退）；`tests/weibo-livephoto.test.ts` 覆盖 Live Photo 识别与合并开关下的任务展开
- `tests/select-modal-layout.test.ts` 对 `src/style.css` 与 `src/ui.ts` 做静态断言，锁定选图弹窗的关键布局约束：方形约束在网格项上、网格行高由内容决定、原生滚动条已隐藏且改由自绘 3px 滑块呈现（无箭头/轨道底色，仅悬停、滚动、拖动、聚焦时显形）、移动端纵向滑动。改样式后若这些约束被绕过，测试会直接失败
- GIF 编码使用打包进单文件产物的 [gifenc](https://github.com/mattdesl/gifenc)；Worker 代码也内嵌在产物中，运行时通过本地 Blob 创建，不需要额外下载。构建会保留其 MIT 许可声明，`bun run dev` 会跟踪 Worker 源码变化
- 发布产物位于 `dist/weibo-image-downloader.user.js`
- 版本号以 `package.json` 为准，发布时需同步更新 Git tag、更新日志（`docs/CHANGELOG.md`）和最终 userscript `@version`
- 发布前执行 `bun run verify:dist`，确认 `dist/` 产物已由当前源码重新生成且 metadata 一致

## Greasy Fork 英文介绍

- 保留 `scripts/build.mjs` 里的默认中文 `@name` 和 `@namespace`，以便脚本管理器识别已有安装。英文名称和摘要分别由 `@name:en` 和 `@description:en` 生成，构建后核对产物头部。详见 [Greasy Fork 元数据说明](https://greasyfork.org/en/help/meta-keys#meta-name-localized)。
- 发布时保留默认中文介绍，在 Greasy Fork 的「附加信息」中添加 English 版本，选择 Markdown，参考 [英文使用指南](../README.en.md) 编写正文。后续直接在站点维护。可将草稿暂存在本地 `greasyfork/description.en.md`，该文件已被 Git 忽略。
- Greasy Fork 的附件栏由所有语言共用。中文正文引用微博截图，英文正文引用 X 截图。换图时先上传附件并保存，复制站内原图链接，在对应语言的「附加信息」里用可点击的图片展示。预览确认后，在下一次保存时取消共享栏的重复图片，保留历史版本中的原图。分别打开中英文页面，确认每页只显示对应的两张图且能点击查看原图。
- 英文 FAQ 菜单指向 [README.en.md 的 FAQ](../README.en.md#faq)，发布前确认该文件和锚点在 `main` 分支可访问。
- 对外分享用 [不带语言前缀的链接](https://greasyfork.org/scripts/568598)，让 Greasy Fork 按访问者的语言偏好选择站点语言。发布后分别检查 [简体中文](https://greasyfork.org/zh-CN/scripts/568598) 和 [English](https://greasyfork.org/en/scripts/568598) 两页的标题、摘要和正文。
