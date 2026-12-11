import { renderFilenameTemplate, DEFAULT_FILENAME_TEMPLATE } from "./utils.ts";
import type { DownloadNamingContext } from "./utils.ts";
import { bindMediaDragSelection } from "./media-drag-selection.ts";

/** 媒体条目：与各平台适配器产出的媒体项结构对齐的最小形状。 */
export type MediaItemKind = "image" | "gif" | "livephoto" | "video";

export interface MediaItem {
    id: string;
    kind: MediaItemKind;
    label: string;
    imageUrl: string | null;
    videoUrl: string | null;
    /** 列表页同源缩略图，仅用于选择弹窗回显，不参与下载。 */
    thumbnailUrl?: string | null;
    imageExt: string;
    videoExt: string;
}

/** utils.downloadMediaItems 的结果形状。 */
export interface UiDownloadResult {
    successCount: number;
    failedCount: number;
    handedOffCount: number;
}

/** ui 内部实际读取的配置项最小形状。 */
export interface UiConfig {
    MEDIA_RESOLVE_RETRY_COOLDOWN_MS: number;
    LONG_PRESS_MS: number;
    /** X 文件名模板，用于判断作者缺失提示是否与用户命名相关；缺省视为不含 {author} */
    FILENAME_TEMPLATE_X?: string;
}

/** 文件命名设置面板的当前值与保存结果（weibo/x 各一份模板）。 */
export interface FilenameTemplateSettings {
    weibo: string;
    x: string;
}

/** ui 依赖的平台适配器最小接口（可选成员对应原 JS 的 typeof 判定）。 */
export interface UiPlatformAdapter {
    findImagesInPost(container: Element): HTMLImageElement[];
    resolvePostMediaItems(postContainer: Element, fallbackItems: MediaItem[]): MediaItem[] | Promise<MediaItem[]>;
    getPostId(postContainer: Element): string;
    insertDownloadButton(options: {
        post: Element;
        btn: HTMLElement;
        documentRef: Document;
        windowRef: Window;
    }): boolean;
    getPostSelectors(): string[];
    shouldSkipPost(post: Element): boolean;
    getPostAuthor?(postContainer: Element): string;
    getPostPublishedAt?(postContainer: Element, postId: string): Date | null;
    isVideoThumbnailImage?(img: HTMLImageElement): boolean;
    getDomMediaItems?(postContainer: Element): MediaItem[] | null;
    selectPreferredMediaItems?<T>(fallbackItems: T[], resolvedMediaItems: T[], apiResolved: boolean): T[];
    shouldResolveEmptyMediaItems?(postContainer: Element): boolean;
    afterInjectDownloadButtons?(options: { documentRef: Document; windowRef: Window }): void;
    getPostUrl?(article: Element): string | null;
    injectGotoOriginalMenuItem?(popMain: HTMLElement, article: Element, documentRef: Document): void;
    initObservers?(options: { documentRef: Document; windowRef: Window }): void;
}

/** ui 内部实际调用的 utils 最小形状。 */
export interface UiUtils {
    getPlatformAdapter(): UiPlatformAdapter;
    getCurrentPlatform?(): string;
    getOriginalImageUrl(url: string): string | null;
    getFileExtensionFromUrl(url: string, fallback: string): string;
    log(...args: unknown[]): void;
    downloadMediaItems(mediaItems: MediaItem[] | null, postId: string, context?: DownloadNamingContext): Promise<UiDownloadResult>;
}

/** createUi 的依赖注入入参。 */
export interface UiDependencies {
    config: UiConfig;
    utils: UiUtils;
    windowRef: Window;
    documentRef: Document;
    addStyle?: () => void;
}

/** createUi 返回的控制器接口（含历史别名）。 */
export interface UiController {
    createDownloadButton(postContainer: Element): HTMLButtonElement | null;
    ensureImageSelectModalStyles(): void;
    getPostUrl(article: Element): string | null;
    initPlatformObservers(): void;
    injectDownloadButtons(): void;
    injectGotoOriginalMenuItem(popMain: HTMLElement, article: Element): void;
    isVideoThumbnailImage(img: HTMLImageElement): boolean;
    selectPreferredMediaItems<T>(fallbackItems: T[], resolvedMediaItems: T[], apiResolved: boolean): T[];
    showImageSelectModal(mediaItems: MediaItem[]): Promise<MediaItem[] | null>;
    showFilenameSettingsModal(current: FilenameTemplateSettings): Promise<FilenameTemplateSettings | null>;
    showToast(message: string, duration?: number): void;
    syncDownloadButtonState(btn: HTMLButtonElement | null, mediaItems: MediaItem[]): void;
    refreshDownloadButtons(): void;
    getImageUrls(container: Element): (string | null)[];
    getWeiboPostUrl(article: Element): string | null;
    initGotoOriginalMenuObserver(): void;
    isWeiboVideoThumbnailImage(img: HTMLImageElement): boolean;
    selectPreferredWeiboMediaItems<T>(fallbackItems: T[], resolvedMediaItems: T[], apiResolved: boolean): T[];
}

type DownloadStatus = "idle" | "selecting" | "downloading" | "completed" | "failed" | "started";

interface DownloadTask {
    status: DownloadStatus;
}

interface DownloadButtonDetails {
    postId: string;
    count: number;
    animation?: Animation;
}

interface ResolvedMediaItemsCacheEntry {
    fingerprint: string;
    promise: Promise<MediaItem[]>;
}

/** 文件名模板可用占位符（与 renderFilenameTemplate 支持的变量一致），供设置面板点击/拖拽回填。 */
const FILENAME_PLACEHOLDERS: { token: string; desc: string }[] = [
    { token: "{platform}", desc: "平台" },
    { token: "{postId}", desc: "帖子ID" },
    { token: "{index}", desc: "序号" },
    { token: "{author}", desc: "作者" },
    { token: "{source}", desc: "原文件名" },
    { token: "{date}", desc: "发布日期" },
    { token: "{time}", desc: "发布时间" }
];

/** 设置面板预览用的示例数据：与真实命名形态对齐（X 帖子ID 为 19 位长数字）。 */
const FILENAME_PREVIEW_SAMPLES: Record<"weibo" | "x", { postId: string; author: string; source: string }> = {
    weibo: { postId: "5123456789", author: "小明", source: "008abcly1gw91xyz" },
    x: { postId: "1791782688123456789", author: "handle", source: "GkN9XYZaIAA" }
};

const FILENAME_PREVIEW_TIME = new Date(2026, 11, 10, 9, 5, 3);
const FILENAME_FORMAT_PRESETS = ["{date:yyyyMMdd}", "{date:yyMMdd}", "{time:HHmmss}", "{time:HHmm}"];

export function createUi({ config, utils, windowRef, documentRef, addStyle }: UiDependencies): UiController {
    const platform = utils.getPlatformAdapter();
    let resolvedMediaItemsCache: WeakMap<object, ResolvedMediaItemsCacheEntry> = new WeakMap();
    const resolveFailureCooldowns = new WeakMap<object, Map<string, number>>();
    const buttonDetails = new WeakMap<HTMLElement, DownloadButtonDetails>();
    const postDownloads = new Map<string, DownloadTask>();
    const downloadButtonTitle = "点击下载全部，右键或长按选择下载；Live Photo 会同时下载 JPG 和 MOV";

    function showToast(message: string, duration = 3000): void {
        const existing = documentRef.getElementById("weibo-img-toast");
        if (existing) {
            existing.remove();
        }

        const toast = documentRef.createElement("div");
        toast.id = "weibo-img-toast";
        (toast as HTMLElement & { role: string }).role = "status";
        toast.ariaLive = "polite";

        const closeBtn = documentRef.createElement("span");
        closeBtn.textContent = "×";
        closeBtn.className = "close-btn";
        closeBtn.onclick = () => toast.remove();

        const text = documentRef.createElement("span");
        text.textContent = message;

        toast.appendChild(text);
        toast.appendChild(closeBtn);
        documentRef.body.appendChild(toast);

        setTimeout(() => {
            if (toast.parentNode) {
                toast.style.opacity = "0";
                toast.style.transition = "opacity 0.3s";
                setTimeout(() => toast.remove(), 300);
            }
        }, duration);
    }

    // 作者采集失败时模板中的 {author} 被压缩省略，产物与默认模板一致，用户难以区分
    // 「模板没生效」和「作者缺失」。结果提示显示约 3s 后再补一条说明，延迟弹出避免
    // 两条 toast 相互覆盖；仅在 X 平台且模板确实用到 {author} 时提示。
    function scheduleAuthorMissingHint(author: string | null | undefined): void {
        if (author || typeof utils.getCurrentPlatform !== "function" || utils.getCurrentPlatform() !== "x") {
            return;
        }
        if (!(config.FILENAME_TEMPLATE_X || "").includes("{author}")) {
            return;
        }
        setTimeout(() => showToast("未能识别作者，命名模板中的 {author} 已省略"), 3400);
    }

    function findImagesInPost(container: Element): HTMLImageElement[] {
        return platform.findImagesInPost(container);
    }

    function isVideoThumbnailImage(img: HTMLImageElement): boolean {
        if (typeof platform.isVideoThumbnailImage === "function") {
            return platform.isVideoThumbnailImage(img);
        }

        return false;
    }

    function getFallbackMediaItems(container: Element): MediaItem[] {
        if (typeof platform.getDomMediaItems === "function") {
            const platformMediaItems = platform.getDomMediaItems(container);
            if (Array.isArray(platformMediaItems)) {
                return platformMediaItems;
            }
        }

        const images = findImagesInPost(container);
        const seen = new Set<string>();
        const mediaItems: MediaItem[] = [];

        images.forEach((img) => {
            const url = utils.getOriginalImageUrl(img.src);
            if (!url) {
                return;
            }

            const key = url.split("?")[0];
            if (seen.has(key)) {
                return;
            }
            seen.add(key);

            mediaItems.push({
                id: `dom-${mediaItems.length + 1}`,
                kind: "image",
                label: `图片 ${mediaItems.length + 1}`,
                imageUrl: url,
                videoUrl: null,
                // 列表页实际渲染的缩略图，直接复用可命中浏览器缓存。
                thumbnailUrl: img.src,
                imageExt: utils.getFileExtensionFromUrl(url, ".jpg"),
                videoExt: ".mov"
            });
        });

        return mediaItems;
    }

    function getImageUrls(container: Element): (string | null)[] {
        return getFallbackMediaItems(container).map((item) => item.imageUrl);
    }

    function selectPreferredMediaItems<T>(fallbackItems: T[], resolvedMediaItems: T[], apiResolved: boolean): T[] {
        if (typeof platform.selectPreferredMediaItems === "function") {
            return platform.selectPreferredMediaItems(fallbackItems, resolvedMediaItems, apiResolved);
        }

        return fallbackItems;
    }

    function syncDownloadButtonState(btn: HTMLButtonElement | null, mediaItems: MediaItem[]): void {
        if (!btn) {
            return;
        }

        if (!Array.isArray(mediaItems) || mediaItems.length === 0) {
            btn.remove();
            return;
        }

        const details = buttonDetails.get(btn);
        if (details) {
            details.count = mediaItems.length;
            renderDownloadButton(btn);
        } else {
            btn.innerHTML = `↓${mediaItems.length}`;
        }
    }

    function renderDownloadButton(btn: HTMLButtonElement): void {
        const details = buttonDetails.get(btn)!;
        const { postId, count } = details;
        const status = postDownloads.get(postId)?.status || "idle";
        const labels: Partial<Record<DownloadStatus, string>> = {
            selecting: "选择中",
            downloading: "下载中",
            completed: "完成",
            failed: "失败",
            started: "已发起"
        };
        const busy = status === "downloading" || status === "selecting";
        const label = labels[status] || (count > 0 ? `↓${count}` : "↓...");
        const labelChanged = btn.innerHTML !== label;
        const previousWidth = labelChanged && btn.isConnected ? btn.getBoundingClientRect().width : 0;
        if (labelChanged) {
            details.animation?.cancel();
            // 标签未变化时不动 DOM，避免触发 MutationObserver 造成注入循环。
            btn.innerHTML = label;
        }
        btn.disabled = busy;
        btn.setAttribute("data-download-state", status);
        btn.setAttribute("aria-busy", String(busy));
        btn.title = status === "started" ? "已发起下载"
            : (status === "failed" ? "下载失败，请重试"
                : (labels[status] ? `${labels[status]}${busy ? "，请稍候" : ""}` : downloadButtonTitle));
        btn.setAttribute("aria-label", labels[status] ? btn.title : `下载 ${count} 个媒体项；${downloadButtonTitle}`);
        if (previousWidth > 0 && typeof btn.animate === "function" &&
            !windowRef.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
            const nextWidth = btn.getBoundingClientRect().width;
            if (previousWidth !== nextWidth) {
                // 限定实际宽度，避免拉伸文字；中途切换状态时从当前宽度继续。
                details.animation = btn.animate([
                    { minWidth: `${previousWidth}px`, maxWidth: `${previousWidth}px` },
                    { minWidth: `${nextWidth}px`, maxWidth: `${nextWidth}px` }
                ], { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
            }
        }
    }

    function refreshPostDownloadState(postId: string): void {
        documentRef.querySelectorAll<HTMLButtonElement>(".weibo-img-download-btn").forEach((btn) => {
            if (buttonDetails.get(btn)?.postId === postId) {
                renderDownloadButton(btn);
            }
        });
    }

    // X 详情页等场景媒体是渐进挂载的，只有 DOM 快照变化时才能重新解析，
    // 否则缓存会让按钮计数和下载内容停留在注入瞬间的状态。
    function getMediaItemsFingerprint(fallbackItems: MediaItem[], postContainer: Element): string {
        const needsApiResolve = typeof platform.shouldResolveEmptyMediaItems === "function" &&
            platform.shouldResolveEmptyMediaItems(postContainer);
        const items = Array.isArray(fallbackItems) ? fallbackItems : [];
        return `${needsApiResolve ? "api" : "dom"}:${items.map((item) =>
            `${item && item.kind ? item.kind : "image"}:${((item && (item.imageUrl || item.videoUrl)) || "").split("?")[0]}`
        ).join("|")}`;
    }

    function resolvePostMediaItems(postContainer: Element, initialFallbackItems: MediaItem[] | null = null): Promise<MediaItem[]> {
        const fallbackItems = initialFallbackItems || getFallbackMediaItems(postContainer);
        const fingerprint = getMediaItemsFingerprint(fallbackItems, postContainer);
        const cached = resolvedMediaItemsCache.get(postContainer);
        if (cached && cached.fingerprint === fingerprint) {
            return cached.promise;
        }

        const cooldowns = resolveFailureCooldowns.get(postContainer);
        if (cooldowns && Date.now() - (cooldowns.get(fingerprint) || 0) < config.MEDIA_RESOLVE_RETRY_COOLDOWN_MS) {
            return Promise.resolve(fallbackItems);
        }

        const mediaPromise: Promise<MediaItem[]> = Promise.resolve(platform.resolvePostMediaItems(postContainer, fallbackItems)).catch((error) => {
            const current = resolvedMediaItemsCache.get(postContainer);
            if (current?.promise === mediaPromise) {
                resolvedMediaItemsCache.delete(postContainer);
                const cooldownMap = resolveFailureCooldowns.get(postContainer) || new Map<string, number>();
                cooldownMap.set(fingerprint, Date.now());
                resolveFailureCooldowns.set(postContainer, cooldownMap);
            }
            throw error;
        });
        resolvedMediaItemsCache.set(postContainer, { fingerprint, promise: mediaPromise });
        return mediaPromise;
    }

    function getPostId(postContainer: Element): string {
        return platform.getPostId(postContainer);
    }

    function ensureImageSelectModalStyles(): void {
        if (documentRef.getElementById("weibo-img-select-modal-style")) {
            return;
        }

        if (typeof addStyle === "function") {
            addStyle();
        }

        const marker = documentRef.createElement("style");
        marker.id = "weibo-img-select-modal-style";
        marker.textContent = "";
        documentRef.head.appendChild(marker);
    }

    function getMediaKindKey(item: MediaItem): MediaItemKind {
        const normalizedKind = item && item.kind ? item.kind : (item && item.videoUrl ? "livephoto" : "image");
        if (normalizedKind === "livephoto" || normalizedKind === "gif" || normalizedKind === "video") {
            return normalizedKind;
        }
        return "image";
    }

    function showImageSelectModal(mediaItems: MediaItem[]): Promise<MediaItem[] | null> {
        return new Promise((resolve) => {
            ensureImageSelectModalStyles();

            const overlay = documentRef.createElement("div");
            overlay.className = "weibo-img-select-overlay";

            const modal = documentRef.createElement("div");
            modal.className = "weibo-img-select-modal";

            const header = documentRef.createElement("div");
            header.className = "weibo-img-select-header";

            const headerTitle = documentRef.createElement("div");
            headerTitle.className = "weibo-img-select-header-title";
            const titleText = documentRef.createElement("span");
            titleText.textContent = "选择要下载的内容";
            const countText = documentRef.createElement("span");
            countText.className = "weibo-img-select-count";
            countText.textContent = `共 ${mediaItems.length} 项`;
            headerTitle.appendChild(titleText);
            headerTitle.appendChild(countText);

            const toggleAllBtn = documentRef.createElement("button");
            toggleAllBtn.type = "button";
            toggleAllBtn.className = "weibo-img-select-toggle-btn";

            header.appendChild(headerTitle);
            header.appendChild(toggleAllBtn);

            const list = documentRef.createElement("div");
            list.className = "weibo-img-select-grid";

            // 原生滚动条会带上下箭头与轨道底色方框，且宿主页面的 ::-webkit-scrollbar 规则可能覆盖样式。
            // 因此完全隐藏原生条，改由脚本绘制覆盖式细滑块（见下方 syncScrollbar）。
            const scrollArea = documentRef.createElement("div");
            scrollArea.className = "weibo-img-select-scroll";
            const scrollbar = documentRef.createElement("div");
            scrollbar.className = "weibo-img-select-scrollbar";
            scrollbar.setAttribute("aria-hidden", "true");
            const scrollbarThumb = documentRef.createElement("div");
            scrollbarThumb.className = "weibo-img-select-scrollbar-thumb";
            scrollbar.appendChild(scrollbarThumb);
            scrollArea.appendChild(list);
            scrollArea.appendChild(scrollbar);

            mediaItems.forEach((item, index) => {
                const typeKey = getMediaKindKey(item);
                const typeText = typeKey === "video"
                    ? "视频"
                    : (typeKey === "gif" ? "GIF" : (typeKey === "livephoto" ? "LIVE" : "图片"));
                const entry = documentRef.createElement("label");
                entry.className = typeKey === "image"
                    ? "weibo-img-select-item"
                    : `weibo-img-select-item weibo-img-select-item-${typeKey}`;
                entry.title = item && item.label ? item.label : typeText;

                const input = documentRef.createElement("input");
                input.type = "checkbox";
                input.checked = true;
                input.value = String(index);
                input.setAttribute("aria-label", entry.title);

                const thumb = documentRef.createElement("span");
                thumb.className = "weibo-img-select-thumb";

                const placeholder = documentRef.createElement("span");
                placeholder.className = "weibo-img-select-placeholder";
                placeholder.textContent = typeKey === "video" ? "▶" : (typeKey === "image" ? "无预览" : typeText);
                thumb.appendChild(placeholder);

                // 缩略图仅用于回显：优先列表页同源缩略图，缺失时退回下载图，均不参与下载。
                const thumbnailUrl = item.thumbnailUrl || item.imageUrl;
                if (thumbnailUrl) {
                    const img = documentRef.createElement("img");
                    img.src = thumbnailUrl;
                    img.alt = "";
                    img.loading = "lazy";
                    img.decoding = "async";
                    img.referrerPolicy = "no-referrer";
                    img.draggable = false;
                    img.addEventListener("error", () => img.remove());
                    thumb.appendChild(img);
                }

                if (typeKey !== "image") {
                    const kind = documentRef.createElement("span");
                    kind.className = "weibo-img-select-kind";
                    kind.textContent = typeText;
                    thumb.appendChild(kind);
                }

                const check = documentRef.createElement("span");
                check.className = "weibo-img-select-check";
                check.setAttribute("aria-hidden", "true");
                thumb.appendChild(check);

                entry.appendChild(input);
                entry.appendChild(thumb);
                list.appendChild(entry);
            });

            const actions = documentRef.createElement("div");
            actions.className = "weibo-img-select-actions";

            const cancelBtn = documentRef.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "weibo-img-select-btn weibo-img-select-btn-cancel";
            cancelBtn.textContent = "取消";

            const confirmBtn = documentRef.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.className = "weibo-img-select-btn weibo-img-select-btn-confirm";
            confirmBtn.textContent = "下载所选";

            actions.appendChild(cancelBtn);
            actions.appendChild(confirmBtn);

            const getInputs = (): HTMLInputElement[] => Array.from(list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
            const areAllChecked = (): boolean => {
                const inputs = getInputs();
                return inputs.length > 0 && inputs.every((input) => input.checked);
            };
            const updateSelectionState = (): void => {
                const inputs = getInputs();
                const selectedCount = inputs.filter((input) => input.checked).length;
                toggleAllBtn.textContent = inputs.length > 0 && selectedCount === inputs.length ? "全不选" : "全选";
                confirmBtn.textContent = selectedCount > 0 ? `下载所选 (${selectedCount})` : "下载所选";
                confirmBtn.disabled = selectedCount === 0;
            };

            getInputs().forEach((input) => {
                input.addEventListener("change", updateSelectionState);
            });
            const resetDragSelection = bindMediaDragSelection(list, config.LONG_PRESS_MS, updateSelectionState);

            toggleAllBtn.addEventListener("click", () => {
                const shouldCheckAll = !areAllChecked();
                getInputs().forEach((input) => {
                    input.checked = shouldCheckAll;
                });
                updateSelectionState();
            });

            updateSelectionState();

            /**
             * 覆盖式滚动条：原生滚动条已隐藏，这里按滚动位置同步滑块尺寸与位移。
             * 滑块高度按可视比例计算（最小 28px 便于指针操作），无内容溢出时整条隐藏。
             */
            const syncScrollbar = (): void => {
                const viewportHeight = list.clientHeight;
                const contentHeight = list.scrollHeight;
                const canScroll = contentHeight - viewportHeight > 1;

                if (!canScroll) {
                    scrollArea.classList.remove("has-scrollbar");
                    scrollbarThumb.style.height = "0px";
                    scrollbarThumb.style.transform = "translate(-50%, 0px)";
                    return;
                }

                // 轨道含上下 4px 留白，优先用其自身高度；布局未就绪时退回可视区高度。
                const trackHeight = scrollbar.clientHeight || viewportHeight;
                const thumbHeight = Math.max(28, Math.round(trackHeight * (viewportHeight / contentHeight)));
                const maxThumbOffset = Math.max(0, trackHeight - thumbHeight);
                const maxScrollTop = Math.max(1, contentHeight - viewportHeight);
                const thumbOffset = Math.round(maxThumbOffset * (list.scrollTop / maxScrollTop));

                scrollArea.classList.add("has-scrollbar");
                scrollbarThumb.style.height = `${thumbHeight}px`;
                scrollbarThumb.style.transform = `translate(-50%, ${thumbOffset}px)`;
            };

            // 滚动中与指针位于弹窗内时显示滑块，其余场景淡出（见 .is-scrolling / :hover 样式）。
            let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
            const onScroll = (): void => {
                syncScrollbar();
                scrollArea.classList.add("is-scrolling");
                if (scrollIdleTimer) {
                    clearTimeout(scrollIdleTimer);
                }
                scrollIdleTimer = setTimeout(() => {
                    scrollIdleTimer = null;
                    scrollArea.classList.remove("is-scrolling");
                }, 700);
            };
            list.addEventListener("scroll", onScroll, { passive: true });

            // 拖动滑块：pointer capture 保证指针移出轨道后仍跟随。
            const onThumbPointerDown = (event: PointerEvent): void => {
                if (event.button !== undefined && event.button !== 0) {
                    return;
                }
                event.preventDefault();
                const startY = event.clientY;
                const startScrollTop = list.scrollTop;
                const viewportHeight = list.clientHeight;
                const contentHeight = list.scrollHeight;
                const trackHeight = scrollbar.clientHeight || viewportHeight;
                const thumbHeight = scrollbarThumb.offsetHeight || 28;
                const maxThumbOffset = Math.max(1, trackHeight - thumbHeight);
                const maxScrollTop = Math.max(0, contentHeight - viewportHeight);

                const onMove = (moveEvent: PointerEvent): void => {
                    const delta = moveEvent.clientY - startY;
                    list.scrollTop = startScrollTop + (delta / maxThumbOffset) * maxScrollTop;
                };
                const onUp = (): void => {
                    scrollArea.classList.remove("is-dragging");
                    scrollbarThumb.removeEventListener("pointermove", onMove);
                    scrollbarThumb.removeEventListener("pointerup", onUp);
                    scrollbarThumb.removeEventListener("pointercancel", onUp);
                };

                // 拖动期间保持滑块显形且可接收事件，即使指针移出滚动区。
                scrollArea.classList.add("is-dragging");
                scrollbarThumb.setPointerCapture?.(event.pointerId);
                scrollbarThumb.addEventListener("pointermove", onMove);
                scrollbarThumb.addEventListener("pointerup", onUp);
                scrollbarThumb.addEventListener("pointercancel", onUp);
            };
            scrollbarThumb.addEventListener("pointerdown", onThumbPointerDown);

            // 点击轨道空白处：按点击位置跳转，滑块至少移动半屏更符合直觉。
            const onTrackPointerDown = (event: PointerEvent): void => {
                if (event.target !== scrollbar) {
                    return;
                }
                const rect = scrollbar.getBoundingClientRect();
                const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
                const maxScrollTop = Math.max(0, list.scrollHeight - list.clientHeight);
                list.scrollTo?.({ top: maxScrollTop * ratio, behavior: "smooth" });
            };
            scrollbar.addEventListener("pointerdown", onTrackPointerDown);

            modal.appendChild(header);
            modal.appendChild(scrollArea);
            modal.appendChild(actions);
            overlay.appendChild(modal);

            // 缩略图异步加载会改变内容高度，加载完成后重新计算滑块比例。
            list.addEventListener("load", syncScrollbar, true);
            windowRef.addEventListener?.("resize", syncScrollbar);

            const cleanup = (): void => {
                resetDragSelection();
                if (scrollIdleTimer) {
                    clearTimeout(scrollIdleTimer);
                    scrollIdleTimer = null;
                }
                documentRef.removeEventListener("keydown", onKeyDown);
                windowRef.removeEventListener?.("resize", syncScrollbar);
                overlay.removeEventListener("wheel", preventScroll, { passive: false } as EventListenerOptions);
                overlay.removeEventListener("touchmove", preventScroll, { passive: false } as EventListenerOptions);
                if (overlay.parentNode) {
                    overlay.parentNode.removeChild(overlay);
                }
            };

            const closeWithResult = (result: MediaItem[] | null): void => {
                cleanup();
                resolve(result);
            };

            const onKeyDown = (event: KeyboardEvent): void => {
                if (event.key === "Escape") {
                    closeWithResult(null);
                }
            };

            cancelBtn.addEventListener("click", () => closeWithResult(null));
            confirmBtn.addEventListener("click", () => {
                const selected = Array.from(
                    list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')
                ).map((el) => Number(el.value));

                if (selected.length === 0) {
                    showToast("请至少选择一项内容");
                    return;
                }

                const selectedItems = selected
                    .map((index) => mediaItems[index])
                    .filter(Boolean);

                closeWithResult(selectedItems);
            });

            overlay.addEventListener("click", (event) => {
                if (event.target === overlay) {
                    closeWithResult(null);
                }
            });

            const preventScroll = (event: Event): void => {
                const target = event.target;
                // 网格内部交给浏览器滚动；只有网格外才拦截，避免带动背景页面。
                if (target instanceof Element && target.closest(".weibo-img-select-scroll")) {
                    return;
                }
                event.preventDefault();
            };

            modal.addEventListener("click", (event) => {
                event.stopPropagation();
            });

            overlay.addEventListener("wheel", preventScroll, { passive: false });
            overlay.addEventListener("touchmove", preventScroll, { passive: false });

            documentRef.addEventListener("keydown", onKeyDown);
            documentRef.body.appendChild(overlay);

            // 挂载后才能量到真实尺寸；首帧用 rAF 再同步一次，等布局稳定。
            syncScrollbar();
            windowRef.requestAnimationFrame?.(() => syncScrollbar());
        });
    }

    /**
     * 文件命名设置面板：占位符标签支持点击插入光标处、拖拽放入输入框，输入实时预览。
     * 保存返回 { weibo, x } 两份模板（空模板归一为默认值），取消/Escape 返回 null，
     * 持久化由 main.ts 完成。
     */
    function showFilenameSettingsModal(current: FilenameTemplateSettings): Promise<FilenameTemplateSettings | null> {
        return new Promise((resolve) => {
            ensureImageSelectModalStyles();

            const overlay = documentRef.createElement("div");
            overlay.className = "weibo-img-select-overlay";

            const modal = documentRef.createElement("div");
            modal.className = "weibo-img-filename-modal";

            const header = documentRef.createElement("div");
            header.className = "weibo-img-filename-header";
            const title = documentRef.createElement("div");
            title.className = "weibo-img-filename-title";
            title.textContent = "文件命名设置";
            header.appendChild(title);

            const body = documentRef.createElement("div");
            body.className = "weibo-img-filename-body";

            const hint = documentRef.createElement("div");
            hint.className = "weibo-img-filename-hint";
            hint.textContent = "点击或拖动标签插入模板。扩展名由脚本自动添加。";
            body.appendChild(hint);

            const createChip = (token: string, desc: string): HTMLButtonElement => {
                const chip = documentRef.createElement("button");
                chip.type = "button";
                chip.className = "weibo-img-filename-chip";
                chip.draggable = true;
                chip.title = `${desc}（点击插入，或拖到输入框）`;

                const tokenText = documentRef.createElement("code");
                tokenText.textContent = token;
                const descText = documentRef.createElement("span");
                descText.textContent = desc;
                chip.appendChild(tokenText);
                chip.appendChild(descText);

                chip.addEventListener("click", () => insertToken(token));
                chip.addEventListener("dragstart", (event) => {
                    if (event.dataTransfer) {
                        event.dataTransfer.setData("text/plain", token);
                        event.dataTransfer.effectAllowed = "copy";
                    }
                });
                return chip;
            };

            const chips = documentRef.createElement("div");
            chips.className = "weibo-img-filename-chips";
            for (const { token, desc } of FILENAME_PLACEHOLDERS) {
                chips.appendChild(createChip(token, desc));
            }
            body.appendChild(chips);

            const formats = documentRef.createElement("details");
            formats.className = "weibo-img-filename-formats";
            const summary = documentRef.createElement("summary");
            summary.textContent = "自定义日期和时间格式";
            formats.appendChild(summary);
            const formatHint = documentRef.createElement("div");
            formatHint.className = "weibo-img-filename-hint";
            formatHint.textContent = "默认按本地时间显示 yyyy-MM-dd 和 HH-mm-ss。可改写冒号后的格式，年用 yyyy 或 yy，月用 MM，日用 dd，时、分、秒用 HH、mm、ss。";
            formats.appendChild(formatHint);
            const presets = documentRef.createElement("div");
            presets.className = "weibo-img-filename-chips";
            for (const token of FILENAME_FORMAT_PRESETS) {
                const example = renderFilenameTemplate(token, {
                    platform: "weibo", index: 1, publishedAt: FILENAME_PREVIEW_TIME, ...FILENAME_PREVIEW_SAMPLES.weibo
                });
                presets.appendChild(createChip(token, example));
            }
            formats.appendChild(presets);
            body.appendChild(formats);

            const inputs: Partial<Record<keyof FilenameTemplateSettings, HTMLInputElement>> = {};
            const previews: Partial<Record<keyof FilenameTemplateSettings, HTMLElement>> = {};
            const warns: Partial<Record<keyof FilenameTemplateSettings, HTMLElement>> = {};
            let lastFocusedInput: HTMLInputElement | null = null;

            const updatePreviews = (): void => {
                (Object.keys(inputs) as (keyof FilenameTemplateSettings)[]).forEach((key) => {
                    const input = inputs[key]!;
                    const warnings = new Set<string>();
                    const example = renderFilenameTemplate(input.value, {
                        platform: key, index: 1, publishedAt: FILENAME_PREVIEW_TIME, ...FILENAME_PREVIEW_SAMPLES[key]
                    }, (message) => warnings.add(message));
                    previews[key]!.textContent = `示例：${example}`;
                    warns[key]!.textContent = [...warnings].join(" ");
                });
            };

            const insertToken = (token: string): void => {
                const target = lastFocusedInput || inputs.weibo!;
                const start = target.selectionStart ?? target.value.length;
                const end = target.selectionEnd ?? start;
                target.value = target.value.slice(0, start) + token + target.value.slice(end);
                const caret = start + token.length;
                target.focus();
                target.setSelectionRange(caret, caret);
                updatePreviews();
            };

            ([
                { key: "weibo" as const, label: "微博文件名模板" },
                { key: "x" as const, label: "X 文件名模板" }
            ]).forEach(({ key, label }) => {
                const field = documentRef.createElement("div");
                field.className = "weibo-img-filename-field";

                const labelEl = documentRef.createElement("label");
                labelEl.className = "weibo-img-filename-label";
                labelEl.textContent = label;

                const input = documentRef.createElement("input");
                input.type = "text";
                input.className = "weibo-img-filename-input";
                input.value = current[key];
                input.placeholder = DEFAULT_FILENAME_TEMPLATE;
                input.spellcheck = false;
                input.autocomplete = "off";
                input.addEventListener("focus", () => {
                    lastFocusedInput = input;
                });
                input.addEventListener("input", updatePreviews);

                const preview = documentRef.createElement("div");
                preview.className = "weibo-img-filename-preview";
                const warn = documentRef.createElement("div");
                warn.className = "weibo-img-filename-warn";

                field.appendChild(labelEl);
                field.appendChild(input);
                field.appendChild(preview);
                field.appendChild(warn);
                body.appendChild(field);

                inputs[key] = input;
                previews[key] = preview;
                warns[key] = warn;
            });

            updatePreviews();

            const actions = documentRef.createElement("div");
            actions.className = "weibo-img-filename-actions";

            const resetBtn = documentRef.createElement("button");
            resetBtn.type = "button";
            resetBtn.className = "weibo-img-select-toggle-btn weibo-img-filename-reset";
            resetBtn.textContent = "恢复默认";

            const cancelBtn = documentRef.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "weibo-img-select-btn weibo-img-select-btn-cancel";
            cancelBtn.textContent = "取消";

            const confirmBtn = documentRef.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.className = "weibo-img-select-btn weibo-img-select-btn-confirm";
            confirmBtn.textContent = "保存";

            actions.appendChild(resetBtn);
            actions.appendChild(cancelBtn);
            actions.appendChild(confirmBtn);

            modal.appendChild(header);
            modal.appendChild(body);
            modal.appendChild(actions);
            overlay.appendChild(modal);

            const closeWithResult = (result: FilenameTemplateSettings | null): void => {
                documentRef.removeEventListener("keydown", onKeyDown);
                if (overlay.parentNode) {
                    overlay.parentNode.removeChild(overlay);
                }
                resolve(result);
            };

            const onKeyDown = (event: KeyboardEvent): void => {
                if (event.key === "Escape") {
                    closeWithResult(null);
                }
            };

            resetBtn.addEventListener("click", () => {
                closeWithResult({ weibo: DEFAULT_FILENAME_TEMPLATE, x: DEFAULT_FILENAME_TEMPLATE });
            });
            cancelBtn.addEventListener("click", () => closeWithResult(null));
            confirmBtn.addEventListener("click", () => {
                closeWithResult({
                    weibo: inputs.weibo!.value.trim() || DEFAULT_FILENAME_TEMPLATE,
                    x: inputs.x!.value.trim() || DEFAULT_FILENAME_TEMPLATE
                });
            });

            overlay.addEventListener("click", (event) => {
                if (event.target === overlay) {
                    closeWithResult(null);
                }
            });

            const preventScroll = (event: Event): void => {
                // 小屏展开格式说明后，允许在面板内滚动到两个模板输入框。
                if (event.target instanceof Node && body.contains(event.target)) {
                    return;
                }
                event.preventDefault();
            };

            modal.addEventListener("click", (event) => {
                event.stopPropagation();
            });

            overlay.addEventListener("wheel", preventScroll, { passive: false });
            overlay.addEventListener("touchmove", preventScroll, { passive: false });

            documentRef.addEventListener("keydown", onKeyDown);
            documentRef.body.appendChild(overlay);
        });
    }

    function insertDownloadButtonIntoPost(post: Element, btn: HTMLElement | null): void {
        if (!btn) {
            return;
        }

        const inserted = platform.insertDownloadButton({ post, btn, documentRef, windowRef });
        if (!inserted) {
            post.appendChild(btn);
        }
    }

    function buildDownloadButton(postContainer: Element, initialMediaItems: MediaItem[], resolvedPromise: Promise<MediaItem[]> | null = null): HTMLButtonElement {
        const btn = documentRef.createElement("button");
        btn.type = "button";
        btn.className = "weibo-img-download-btn";
        const postId = getPostId(postContainer);
        buttonDetails.set(btn, { postId, count: initialMediaItems.length });
        renderDownloadButton(btn);

        const syncPromise = resolvedPromise || resolvePostMediaItems(postContainer, initialMediaItems);
        syncPromise.then((mediaItems) => {
            syncDownloadButtonState(btn, mediaItems);
        }).catch((error) => {
            utils.log("媒体解析失败:", (error as Error).message);
        });

        let longPressTimer: ReturnType<typeof setTimeout> | null = null;
        let longPressTriggered = false;
        // 记录最近一次按下按钮的指针类型，供 contextmenu 区分来源：
        // 安卓触屏长按同样会派发 contextmenu，若不区分会与长按逻辑双重触发选图弹窗。
        let lastPointerType: string | null = null;

        const clearLongPressTimer = (): void => {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        };

        const startDownload = async (selectMedia = false): Promise<void> => {
            const current = postDownloads.get(postId);
            if (current?.status === "downloading" || current?.status === "selecting") {
                return;
            }
            const task: DownloadTask = { status: selectMedia ? "selecting" : "downloading" };
            postDownloads.set(postId, task);
            renderDownloadButton(btn);
            refreshPostDownloadState(postId);
            try {
                // 下载时重新扫描 DOM，避免使用按钮创建瞬间的过期媒体列表。
                let mediaItems: MediaItem[] | null = await resolvePostMediaItems(postContainer, getFallbackMediaItems(postContainer));
                if (selectMedia) {
                    mediaItems = await showImageSelectModal(mediaItems);
                    if (!mediaItems || mediaItems.length === 0) {
                        postDownloads.delete(postId);
                        renderDownloadButton(btn);
                        refreshPostDownloadState(postId);
                        return;
                    }
                    task.status = "downloading";
                    renderDownloadButton(btn);
                    refreshPostDownloadState(postId);
                }
                const author = platform.getPostAuthor?.(postContainer) ?? "";
                const publishedAt = platform.getPostPublishedAt?.(postContainer, postId);
                const result = await utils.downloadMediaItems(mediaItems, postId, { author, publishedAt });
                task.status = !result || result.failedCount > 0 || result.successCount === 0
                    ? "failed" : (result.handedOffCount > 0 ? "started" : "completed");
                scheduleAuthorMissingHint(author);
            } catch (error) {
                utils.log("下载失败:", (error as Error).message);
                task.status = "failed";
                showToast("下载失败，请重试");
            } finally {
                if (postDownloads.get(postId) === task) {
                    renderDownloadButton(btn);
                    refreshPostDownloadState(postId);
                    setTimeout(() => {
                        if (postDownloads.get(postId) === task) {
                            postDownloads.delete(postId);
                            renderDownloadButton(btn);
                            refreshPostDownloadState(postId);
                        }
                    }, 1200);
                }
            }
        };

        btn.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            event.stopPropagation();
            // 仅桌面鼠标右键打开选图；触屏/触控笔一律走长按，无指针来源（键盘菜单键）视为桌面。
            if (lastPointerType === "touch" || lastPointerType === "pen" || btn.disabled) {
                return;
            }
            startDownload(true);
        });

        btn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (event.detail === 0) {
                startDownload();
            }
        });

        btn.addEventListener("pointerdown", (event) => {
            lastPointerType = event.pointerType;
            if (event.pointerType === "mouse" && event.button !== 0) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            if (btn.disabled) {
                return;
            }
            longPressTriggered = false;
            clearLongPressTimer();
            longPressTimer = setTimeout(() => {
                longPressTriggered = true;
                clearLongPressTimer();
                startDownload(true);
            }, config.LONG_PRESS_MS);
        });

        btn.addEventListener("pointerup", async (event) => {
            if (event.pointerType === "mouse" && event.button !== 0) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            const wasLongPress = longPressTriggered;
            clearLongPressTimer();
            longPressTriggered = false;

            if (!wasLongPress) {
                await startDownload();
            }
        });

        btn.addEventListener("pointerleave", clearLongPressTimer);
        btn.addEventListener("pointercancel", clearLongPressTimer);

        return btn;
    }

    function createDownloadButton(postContainer: Element): HTMLButtonElement | null {
        if (postContainer.querySelector(".weibo-img-download-btn")) {
            return null;
        }

        const initialMediaItems = getFallbackMediaItems(postContainer);
        if (initialMediaItems.length > 0) {
            return buildDownloadButton(postContainer, initialMediaItems);
        }

        const shouldResolveEmptyMediaItems = typeof platform.shouldResolveEmptyMediaItems === "function" &&
            platform.shouldResolveEmptyMediaItems(postContainer);
        if (!shouldResolveEmptyMediaItems) {
            return null;
        }

        // DOM 中没有媒体时是否真有内容（如仅视频帖）需接口确认，确认非空后再插入按钮，
        // 避免按钮先以空计数闪现、解析为空后又被移除。
        resolvePostMediaItems(postContainer, initialMediaItems).then((mediaItems) => {
            if (!Array.isArray(mediaItems) || mediaItems.length === 0 ||
                postContainer.querySelector(".weibo-img-download-btn")) {
                return;
            }

            insertDownloadButtonIntoPost(postContainer, buildDownloadButton(postContainer, mediaItems, Promise.resolve(mediaItems)));
        }).catch((error) => {
            utils.log("媒体解析失败:", (error as Error).message);
        });
        return null;
    }

    function syncExistingButtonMedia(post: Element, btn: HTMLButtonElement): void {
        resolvePostMediaItems(post, getFallbackMediaItems(post)).then((mediaItems) => {
            if (btn.parentNode) {
                syncDownloadButtonState(btn, mediaItems);
            }
        }).catch((error) => {
            utils.log("媒体刷新失败:", (error as Error).message);
        });
    }

    function injectDownloadButtons(): void {
        const selectors = platform.getPostSelectors();

        for (const selector of selectors) {
            const posts = documentRef.querySelectorAll(selector);
            posts.forEach((post) => {
                if (platform.shouldSkipPost(post)) {
                    return;
                }

                const existingBtn = post.querySelector<HTMLButtonElement>(".weibo-img-download-btn");
                if (existingBtn) {
                    // 媒体元素可能晚于首次注入挂载（如 X 详情页渐进加载），周期性校正计数与内容。
                    syncExistingButtonMedia(post, existingBtn);
                    return;
                }

                const btn = createDownloadButton(post);
                if (!btn) {
                    return;
                }

                insertDownloadButtonIntoPost(post, btn);
            });
        }

        if (typeof platform.afterInjectDownloadButtons === "function") {
            platform.afterInjectDownloadButtons({ documentRef, windowRef });
        }
    }

    function refreshDownloadButtons(): void {
        resolvedMediaItemsCache = new WeakMap();

        documentRef.querySelectorAll<HTMLButtonElement>(".weibo-img-download-btn").forEach((btn) => {
            btn.remove();
        });

        injectDownloadButtons();
    }

    function getPostUrl(article: Element): string | null {
        if (typeof platform.getPostUrl === "function") {
            return platform.getPostUrl(article);
        }

        return null;
    }

    function injectGotoOriginalMenuItem(popMain: HTMLElement, article: Element): void {
        if (typeof platform.injectGotoOriginalMenuItem === "function") {
            platform.injectGotoOriginalMenuItem(popMain, article, documentRef);
        }
    }

    function initPlatformObservers(): void {
        if (typeof platform.initObservers === "function") {
            platform.initObservers({ documentRef, windowRef });
        }
    }

    return {
        createDownloadButton,
        ensureImageSelectModalStyles,
        getPostUrl,
        initPlatformObservers,
        injectDownloadButtons,
        injectGotoOriginalMenuItem,
        isVideoThumbnailImage,
        selectPreferredMediaItems,
        showImageSelectModal,
        showFilenameSettingsModal,
        showToast,
        syncDownloadButtonState,
        refreshDownloadButtons,
        getImageUrls,
        getWeiboPostUrl: getPostUrl,
        initGotoOriginalMenuObserver: initPlatformObservers,
        isWeiboVideoThumbnailImage: isVideoThumbnailImage,
        selectPreferredWeiboMediaItems: selectPreferredMediaItems
    };
}
