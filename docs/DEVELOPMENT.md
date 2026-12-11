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
