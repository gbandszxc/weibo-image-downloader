// 按浏览器偏好顺序匹配。宿主网页的语言和接口请求的 locale 可能与用户偏好不同。
export function resolveLocale(languages: readonly string[]): "zh-CN" | "en" {
    for (const tag of languages) {
        const language = tag.split(/[-_]/, 1)[0].toLowerCase();
        if (language === "zh") return "zh-CN";
        if (language === "en") return "en";
    }
    return "en";
}

const zh = {
    ready: (platform: string) => `${platform}图片批量下载器初始化完成！`,
    refresh: "刷新按钮",
    videos: "视频下载",
    convertGif: "X平台GIF自动转换",
    mergeLive: "微博LivePhoto自动合并",
    menu: (name: string, enabled: boolean) => `${name}：[${enabled ? "开启" : "关闭"}]`,
    videosToggled: (enabled: boolean) => `视频下载已${enabled ? "开启" : "关闭"}`,
    gifToggled: (enabled: boolean) => `X平台GIF自动转换已${enabled ? "开启" : "关闭"}`,
    liveToggled: (enabled: boolean) => `微博LivePhoto自动合并已${enabled ? "开启" : "关闭"}`,
    faq: "常见问题",
    weibo: "微博",
    originalPost: "跳转原文",
    downloadHint: "点击下载全部，右键或长按选择下载",
    downloadLabel: (count: number, hint: string) => `下载 ${count} 个媒体项；${hint}`,
    status: { selecting: "选择中", downloading: "下载中", completed: "完成", failed: "失败", started: "已发起" },
    busyHint: { selecting: "选择中，请稍候", downloading: "下载中，请稍候" },
    started: "已发起下载",
    retry: "下载失败，请重试",
    selectMedia: "选择要下载的内容",
    items: (n: number) => `共 ${n} 项`,
    image: "图片",
    video: "视频",
    noPreview: "无预览",
    selectAll: "全选",
    deselectAll: "全不选",
    downloadSelected: "下载所选",
    selectOne: "请至少选择一项内容",
    cancel: "取消",
    save: "保存",
    reset: "恢复默认",
    filenames: "文件命名设置",
    filenamesSaved: "文件命名已保存，下载时立即生效",
    filenamesReset: "文件命名已恢复默认",
    templateHint: "点击或拖动标签插入模板。扩展名由脚本自动添加。",
    insertHint: (desc: string) => `${desc}（点击插入，或拖到输入框）`,
    placeholders: { platform: "平台", postId: "帖子ID", index: "序号", author: "作者", source: "原文件名", date: "发布日期", time: "发布时间" },
    formats: "自定义日期和时间格式",
    formatHint: "默认按本地时间显示 yyyy-MM-dd 和 HH-mm-ss。可改写冒号后的格式，年用 yyyy 或 yy，月用 MM，日用 dd，时、分、秒用 HH、mm、ss。",
    weiboTemplate: "微博文件名模板",
    xTemplate: "X 文件名模板",
    sampleAuthor: "小明",
    preview: (example: string) => `示例：${example}`,
    invalidFormat: (token: string, fallback: string) => `${token} 格式无效，将使用 ${fallback}。请检查大小写。`,
    unknownToken: (token: string) => `未识别的占位符 ${token}，将保留在文件名中。`,
    missingAuthor: "未能识别作者，命名模板中的 {author} 已省略",
    noMedia: "未找到图片",
    downloadedImages: (n: number) => `已下载 ${n} 张图片`,
    downloadedVideos: (n: number) => `已下载 ${n} 个视频`,
    downloadedMixed: (images: number, videos: number) => `已下载 ${images} 张图片和 ${videos} 个视频`,
    downloadedItems: (items: number, files: number) => `已下载 ${items} 个媒体项，共 ${files} 个文件`,
    failed: (n: number) => `下载失败，共 ${n} 个文件未完成`,
    partial: (saved: number, failed: number) => `已下载 ${saved} 个文件，${failed} 个失败`,
    handedOff: (n: number, failed: number) => `已发起 ${n} 个文件的下载${failed > 0 ? `，${failed} 个失败` : ""}`
};

function count(n: number, noun: string): string {
    return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

const en: typeof zh = {
    ready: platform => `${platform} Media Downloader is ready.`,
    refresh: "Refresh download buttons",
    videos: "Include videos",
    convertGif: "Convert X animations to GIF",
    mergeLive: "Merge Weibo Live Photos",
    menu: (name, enabled) => `${name} [${enabled ? "On" : "Off"}]`,
    videosToggled: enabled => enabled ? "Downloads now include videos." : "Downloads now skip videos.",
    gifToggled: enabled => enabled ? "X animations will be saved as GIFs." : "X animations will be saved as MP4s.",
    liveToggled: enabled => enabled ? "Weibo Live Photos will be saved as Motion Photos." : "Weibo Live Photos will be saved as JPG and MOV pairs.",
    faq: "FAQ",
    weibo: "Weibo",
    originalPost: "View original post",
    downloadHint: "Click to download all. Right-click or press and hold to choose what to save.",
    downloadLabel: (n, hint) => `Download ${count(n, "item")}. ${hint}`,
    status: { selecting: "Selecting", downloading: "Saving", completed: "Done", failed: "Failed", started: "Started" },
    busyHint: { selecting: "Selecting…", downloading: "Downloading…" },
    started: "Download started. Check your browser’s downloads for progress.",
    retry: "Download failed. Please try again.",
    selectMedia: "Choose media",
    items: n => count(n, "item"),
    image: "Image",
    video: "Video",
    noPreview: "No preview",
    selectAll: "Select all",
    deselectAll: "Deselect all",
    downloadSelected: "Download",
    selectOne: "Select at least one item to download.",
    cancel: "Cancel",
    save: "Save",
    reset: "Reset",
    filenames: "Filename settings",
    filenamesSaved: "Filename settings saved. Changes apply to your next download.",
    filenamesReset: "Default filenames restored.",
    templateHint: "Click a placeholder or drag it into a template. File extensions are added automatically.",
    insertHint: desc => `${desc}. Click to insert or drag into a template.`,
    placeholders: { platform: "Platform", postId: "Post ID", index: "Number", author: "Author", source: "Original filename", date: "Post date", time: "Post time" },
    formats: "Customize date and time formats",
    formatHint: "The default formats are yyyy-MM-dd and HH-mm-ss in your local time zone. Edit the format after the colon. Use yyyy or yy for the year, MM for the month, and dd for the day. Use HH for hours, mm for minutes, and ss for seconds.",
    weiboTemplate: "Weibo filename template",
    xTemplate: "X filename template",
    sampleAuthor: "Alex",
    preview: example => `Preview: ${example}`,
    invalidFormat: (token, fallback) => `Invalid format in ${token}. Using ${fallback}. Formats are case-sensitive.`,
    unknownToken: token => `Unknown placeholder ${token}. It will appear as written in the filename.`,
    missingAuthor: "Couldn’t identify the author, so {author} was left out of the filename.",
    noMedia: "No media found.",
    downloadedImages: n => `Downloaded ${count(n, "image")}.`,
    downloadedVideos: n => `Downloaded ${count(n, "video")}.`,
    downloadedMixed: (images, videos) => `Downloaded ${count(images, "image")} and ${count(videos, "video")}.`,
    downloadedItems: (items, files) => `Downloaded ${count(items, "item")} (${count(files, "file")}).`,
    failed: n => `Couldn’t download ${count(n, "file")}.`,
    partial: (saved, failed) => `Downloaded ${count(saved, "file")}. ${failed} failed.`,
    handedOff: (n, failed) => `Started ${count(n, "download")}.${failed ? ` ${failed} failed.` : ""}`
};

const browser = typeof window !== "undefined" ? window.navigator : undefined;
export const locale = browser ? resolveLocale(browser.languages?.length ? browser.languages : [browser.language || ""]) : "zh-CN";
export const t = locale === "en" ? en : zh;
