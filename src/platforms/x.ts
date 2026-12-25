import { t } from "../i18n.ts";

export type XMediaKind = "image" | "video" | "gif";

export type XMediaItem = {
    id: string;
    kind: XMediaKind;
    label: string;
    imageUrl: string | null;
    videoUrl: string | null;
    /** 列表页同源缩略图，仅用于选择弹窗回显，不参与下载。 */
    thumbnailUrl?: string | null;
    imageExt: string;
    videoExt: string;
};

export type XMediaVariant = {
    bitrate?: number | string;
    content_type?: string;
    url?: string;
};

export type XMediaEntity = {
    id_str?: string;
    type?: string;
    media_url_https?: string;
    video_info?: {
        variants?: XMediaVariant[];
    };
};

export type XTweetResult = {
    __typename?: string;
    tweet?: XTweetResult;
    legacy?: {
        extended_entities?: {
            media?: XMediaEntity[];
        };
    };
    quoted_status_result?: {
        result?: XTweetResult;
    };
};

export type XStatus = {
    data?: {
        tweetResult?: {
            result?: XTweetResult;
        };
    };
};

export type XPlatformWindowRef = {
    document?: Document;
    location: Location;
};

export type XPlatformConfig = {
    ENABLE_VIDEO_DOWNLOAD?: boolean;
};

export type XPlatformDeps = {
    config?: XPlatformConfig;
    windowRef: XPlatformWindowRef;
    fetchRef?: typeof globalThis.fetch;
    log: (...args: unknown[]) => void;
    getFileExtensionFromUrl: (url: string | null | undefined, fallback?: string) => string;
};

export type XPlatform = {
    id: string;
    displayName: string;
    isSearchPage: () => boolean;
    isAvatarImage: () => boolean;
    getOriginalImageUrl: (url: unknown) => string | null;
    getXOriginalImageUrl: (url: unknown) => string | null;
    getDomMediaItems: (container: Element) => XMediaItem[];
    findImagesInPost: (container: Element) => HTMLImageElement[];
    getBestXVideoVariant: (variants?: XMediaVariant[]) => string | null;
    getXMediaItemsFromStatus: (status: XStatus | null) => XMediaItem[];
    getXMediaItemsById: (tweetId: string) => Promise<XMediaItem[]>;
    resolvePostMediaItems: (postContainer: Element, fallbackItems: XMediaItem[]) => XMediaItem[] | Promise<XMediaItem[]>;
    getPostSelectors: () => string[];
    shouldSkipPost: (post: Element) => boolean;
    shouldResolveEmptyMediaItems: (postContainer: Element) => boolean;
    getPostId: (postContainer: Element) => string;
    getPostAuthor: (postContainer: Element) => string;
    getPostPublishedAt: (postContainer: Element, postId: string) => Date | null;
    insertDownloadButton: (options: { post: Element; btn: HTMLElement }) => boolean;
    afterInjectDownloadButtons: () => void;
    initObservers: () => void;
};

export function createXPlatform({ config = {}, windowRef, fetchRef, log, getFileExtensionFromUrl }: XPlatformDeps): XPlatform {
    const imageSelectors = ['article img[src*="twimg.com"]'];
    const legacyPostSelector = 'article[data-testid="tweet"]';
    const replyActionSelector = '[role="group"] [data-engagement-action="reply"]';
    // 旧版移动浏览器可能不支持 :has()，由 shouldSkipPost 逐帖判断新旧结构。
    const postSelectors = ["article"];
    const statusTooltipSelector = 'a[data-base-ui-tooltip-trigger][href*="/status/"]';
    const tweetResultOperationId = "SgZWKwvBiOKrSC0QeOGvXw";
    const tweetResultFeatures = {
        creator_subscriptions_tweet_preview_api_enabled: true,
        premium_content_api_read_enabled: false,
        communities_web_enable_tweet_community_results_fetch: true,
        c9s_tweet_anatomy_moderator_badge_enabled: true,
        responsive_web_grok_analyze_button_fetch_trends_enabled: false,
        responsive_web_grok_analyze_post_followups_enabled: true,
        rweb_cashtags_composer_attachment_enabled: true,
        responsive_web_jetfuel_frame: true,
        responsive_web_grok_share_attachment_enabled: true,
        responsive_web_grok_annotations_enabled: true,
        articles_preview_enabled: true,
        responsive_web_edit_tweet_api_enabled: true,
        rweb_conversational_replies_downvote_enabled: false,
        graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
        view_counts_everywhere_api_enabled: true,
        longform_notetweets_consumption_enabled: true,
        responsive_web_twitter_article_tweet_consumption_enabled: true,
        content_disclosure_indicator_enabled: true,
        content_disclosure_ai_generated_indicator_enabled: true,
        responsive_web_grok_show_grok_translated_post: true,
        responsive_web_grok_analysis_button_from_backend: true,
        post_ctas_fetch_enabled: false,
        rweb_cashtags_enabled: true,
        freedom_of_speech_not_reach_fetch_enabled: true,
        standardized_nudges_misinfo: true,
        tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
        longform_notetweets_rich_text_read_enabled: true,
        longform_notetweets_inline_media_enabled: false,
        profile_label_improvements_pcf_label_in_post_enabled: true,
        responsive_web_profile_redirect_enabled: false,
        rweb_tipjar_consumption_enabled: false,
        verified_phone_label_enabled: false,
        responsive_web_grok_image_annotation_enabled: true,
        responsive_web_grok_imagine_annotation_enabled: true,
        responsive_web_grok_community_note_auto_translation_is_enabled: true,
        responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
        responsive_web_graphql_timeline_navigation_enabled: true
    };
    const tweetResultFieldToggles = {
        withArticleRichContentState: true,
        withArticlePlainText: false,
        withArticleSummaryText: true,
        withArticleVoiceOver: true
    };
    function getOriginalImageUrl(url: unknown): string | null {
        if (!url || typeof url !== "string") {
            return null;
        }
        if (!url.includes("pbs.twimg.com")) {
            return null;
        }

        try {
            let fullUrl = url;
            if (!url.startsWith("http")) {
                fullUrl = `https://${url}`;
            }

            const urlObj = new URL(fullUrl);
            const name = urlObj.searchParams.get("name");
            if (name === "orig") {
                return fullUrl;
            }
            urlObj.searchParams.delete("name");
            urlObj.searchParams.set("name", "orig");
            return urlObj.toString();
        } catch {
            if (url.includes("name=orig")) {
                return url;
            }
            return url.replace(/name=[^&]*/, "name=orig");
        }
    }

    function isPhotoImageUrl(url: string): boolean {
        return typeof url === "string" && url.includes("pbs.twimg.com/media/");
    }

    // X 的图片/视频封面共用 pbs.twimg.com，name=small（680px）足够弹窗回显，
    // 又不会像 orig 那样为缩略图拉整张原图。
    function getXThumbnailUrl(url: unknown): string | null {
        if (!url || typeof url !== "string") {
            return null;
        }

        try {
            const fullUrl = url.startsWith("http") ? url : `https://${url}`;
            const urlObj = new URL(fullUrl);
            urlObj.searchParams.set("name", "small");
            return urlObj.toString();
        } catch {
            return url;
        }
    }

    function getVideoSourceUrl(video: HTMLVideoElement): string | null {
        if (!video) {
            return null;
        }

        const directSrc = video.currentSrc || video.src || null;
        if (typeof directSrc === "string" && directSrc.startsWith("http")) {
            return directSrc;
        }

        if (typeof video.querySelectorAll === "function") {
            const sources = video.querySelectorAll<HTMLSourceElement>("source");
            for (const source of sources) {
                const src = source?.src;
                if (typeof src === "string" && src.startsWith("http")) {
                    return src;
                }
            }
        }

        return null;
    }

    function getVideoMediaContainer(node: Element): Element | null {
        if (!node || typeof node.closest !== "function") {
            return null;
        }

        return node.closest('[data-testid="videoComponent"]') ||
            node.closest('[data-testid="videoPlayer"]') ||
            node.closest("[data-testid]");
    }

    // 移动版 X 播放前可能只挂载封面，tweet_video_thumb 与动图 MP4 共用媒体 ID。
    function gifUrlFromCover(cover: string): string | null {
        const id = cover?.match(/^https:\/\/pbs\.twimg\.com\/tweet_video_thumb\/([\w-]+)(?:\.jpe?g)?(?:[?#]|$)/)?.[1];
        return id ? `https://video.twimg.com/tweet_video/${id}.mp4` : null;
    }

    function belongsToPost(node: Element, post: Element): boolean {
        const article = node.closest?.("article");
        return !article || article === post;
    }

    function isGifVideo(video: HTMLVideoElement, url: string): boolean {
        if (/^https:\/\/video\.twimg\.com\/tweet_video\/[\w-]+\.mp4(?:[?#]|$)/.test(url)) {
            return true;
        }
        if (url.startsWith("https://video.twimg.com/amplify_video/") || url.startsWith("https://video.twimg.com/ext_tw_video/")) {
            return false;
        }
        const container = getVideoMediaContainer(video);
        const text = container?.textContent || "";
        return /\bGIF\b/i.test(text);
    }

    function isVideoDownloadEnabled(): boolean {
        return !!config.ENABLE_VIDEO_DOWNLOAD;
    }

    function getCookieValue(name: string): string {
        const cookie = windowRef.document && windowRef.document.cookie;
        if (!cookie || typeof cookie !== "string") {
            return "";
        }

        const match = cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
        return match ? decodeURIComponent(match[1]) : "";
    }

    function getBestXVideoVariant(variants?: XMediaVariant[]): string | null {
        const candidates = (Array.isArray(variants) ? variants : [])
            .filter((variant) => variant &&
                variant.content_type === "video/mp4" &&
                typeof variant.url === "string" &&
                variant.url)
            .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

        return candidates.length > 0 ? candidates[0].url! : null;
    }

    function isVideoCoverImage(img: HTMLImageElement): boolean {
        if (!img || typeof img.closest !== "function") {
            return false;
        }

        if (img.closest('[data-testid="previewInterstitial"], [data-testid="videoComponent"], [data-testid="videoPlayer"]')) {
            return true;
        }

        const alt = typeof img.alt === "string" ? img.alt.toLowerCase() : "";
        return alt.includes("视频") || alt.includes("video");
    }

    function findImagesInPost(container: Element, selectors = imageSelectors, gifCovers?: Map<string, string>): HTMLImageElement[] {
        const images: HTMLImageElement[] = [];
        const seen = new Set<string>();

        for (const selector of selectors) {
            try {
                const elements = container.querySelectorAll<HTMLImageElement>(selector);
                elements.forEach((img) => {
                    const src = img.src;
                    if (!src || typeof src !== "string") {
                        return;
                    }
                    if (!src.includes("pbs.twimg.com")) {
                        return;
                    }
                    if (gifCovers) {
                        const gifUrl = gifUrlFromCover(src);
                        if (gifUrl && belongsToPost(img, container)) {
                            gifCovers.set(gifUrl, src);
                        }
                    }
                    if (!isPhotoImageUrl(src)) {
                        return;
                    }

                    const srcKey = src.split("?")[0];
                    if (seen.has(srcKey)) {
                        return;
                    }
                    seen.add(srcKey);

                    if (src.includes("/profile_images/")) {
                        return;
                    }
                    if (src.includes("/emoji/")) {
                        return;
                    }

                    const alt = img.alt || "";
                    if (alt.toLowerCase().includes("avatar") || alt.toLowerCase().includes("profile")) {
                        return;
                    }

                    if (isVideoCoverImage(img)) {
                        return;
                    }

                    images.push(img);
                });
            } catch (error) {
                log("X 图片选择器执行失败:", (error as Error).message);
            }
        }

        return images;
    }

    function createMediaItem({ id, kind, label, url, thumbnailUrl, fallbackExt }: {
        id: string;
        kind: XMediaKind;
        label: string;
        url: string | null;
        thumbnailUrl?: string | null;
        fallbackExt: string;
    }): XMediaItem | null {
        if (!url) {
            return null;
        }

        if (kind === "video") {
            return {
                id,
                kind,
                label,
                imageUrl: null,
                videoUrl: url,
                thumbnailUrl: thumbnailUrl || null,
                imageExt: ".jpg",
                videoExt: getFileExtensionFromUrl(url, fallbackExt)
            };
        }

        return {
            id,
            kind,
            label,
            imageUrl: url,
            videoUrl: null,
            thumbnailUrl: thumbnailUrl || null,
            imageExt: getFileExtensionFromUrl(url, fallbackExt),
            videoExt: ".mov"
        };
    }

    function getDomMediaItems(container: Element): XMediaItem[] {
        const mediaItems: XMediaItem[] = [];
        const seen = new Set<string>();

        const photoCarousel = getPhotoViewerCarousel(container);
        const gifCovers = new Map<string, string>();
        const photoImages = findImagesInPost(container, imageSelectors, gifCovers);
        if (photoCarousel) {
            photoImages.unshift(...findImagesInPost(photoCarousel, ['img[src*="pbs.twimg.com/media/"]']));
        }
        photoImages.forEach((img) => {
            const url = getOriginalImageUrl(img.src);
            if (!url) {
                return;
            }

            const key = `photo:${url.split("?")[0]}`;
            if (seen.has(key)) {
                return;
            }
            seen.add(key);

            const item = createMediaItem({
                id: `dom-photo-${mediaItems.length + 1}`,
                kind: "image",
                label: `${t.image} ${mediaItems.length + 1}`,
                url,
                // 列表页已渲染的 img.src（通常 name=900x900），直接复用命中缓存。
                thumbnailUrl: img.src,
                fallbackExt: ".jpg"
            });
            if (item) {
                mediaItems.push(item);
            }
        });

        if (typeof container.querySelectorAll !== "function") {
            return mediaItems;
        }

        function addVideo(url: string, poster: string, isGif: boolean) {
            const kind = isGif ? "gif" : "video";
            const key = `${kind}:${url.split("?")[0]}`;
            if (seen.has(key)) {
                return;
            }
            seen.add(key);

            const mediaCount = mediaItems.filter((item) => item.kind === kind).length + 1;
            const item = createMediaItem({
                id: `dom-${kind}-${mediaCount}`,
                kind,
                label: isGif ? `GIF ${mediaCount}` : `${t.video} ${mediaCount}`,
                url,
                thumbnailUrl: getXThumbnailUrl(poster),
                fallbackExt: ".mp4"
            });
            if (item) {
                mediaItems.push(item);
            }
        }

        for (const video of container.querySelectorAll<HTMLVideoElement>("video")) {
            if (!belongsToPost(video, container)) {
                continue;
            }
            const gifUrl = gifUrlFromCover(video.poster);
            const url = getVideoSourceUrl(video) || gifUrl;
            if (!url) {
                continue;
            }
            const isGif = !!gifUrl || isGifVideo(video, url);
            if (gifUrl) {
                gifCovers.delete(gifUrl);
            }
            if (isGif || isVideoDownloadEnabled()) {
                addVideo(url, video.poster || gifCovers.get(url.split("?")[0]) || "", isGif);
            }
        }
        gifCovers.forEach((cover, url) => addVideo(url, cover, true));

        return mediaItems;
    }

    // DOM 与接口返回的同一张图片 URL 形态不同（/media/abc?format=jpg 与 /media/abc.jpg），
    // 按去参后的路径（扩展名可省略）归一化，避免混合帖把同一张图下载两次。
    function getMediaUrlKey(url: string | null): string {
        const base = (url || "").split("?")[0];
        const match = base.match(/^(https:\/\/pbs\.twimg\.com\/media\/[^/?]+?)(?:\.[a-zA-Z0-9]+)?$/);
        return match ? match[1] : base;
    }

    // 媒体预览左栏和推文右栏分开渲染，用当前路径与右栏帖子 ID 确认主帖。
    const mediaViewerDialogSelector = '[data-slot="xds-modal-surface"][role="dialog"]';

    function isMediaViewerMainArticle(postContainer: Element): boolean {
        if (!postContainer || typeof postContainer.closest !== "function") {
            return false;
        }

        if (!postContainer.closest("#layers") && !postContainer.closest(mediaViewerDialogSelector)) {
            return false;
        }

        const statusId = getPostId(postContainer);
        if (!/^\d+$/.test(statusId)) {
            return false;
        }

        const pathname = windowRef.location && windowRef.location.pathname;
        return new RegExp(`/status/${statusId}/(?:photo|video)/\\d+$`).test(pathname || "");
    }

    function getPhotoViewerCarousel(post: Element): Element | null {
        const pathname = windowRef.location?.pathname || "";
        if (!/\/photo\/\d+$/.test(pathname) || !isMediaViewerMainArticle(post)) {
            return null;
        }

        return post.closest(mediaViewerDialogSelector)
            ?.querySelector('[data-slot="xds-modal-scroller"] [role="group"] > [role="list"]') || null;
    }

    function resolvePostMediaItems(postContainer: Element, fallbackItems: XMediaItem[]): XMediaItem[] | Promise<XMediaItem[]> {
        const isViewerMainArticle = isMediaViewerMainArticle(postContainer);
        if (!isVideoDownloadEnabled() && !isViewerMainArticle) {
            return fallbackItems;
        }
        const statusId = getPostId(postContainer);
        if (!statusId) {
            return fallbackItems;
        }

        // DOM 徽标已明确是 GIF（或帖子无视频迹象）时无需再调接口；媒体预览右栏主推文
        // 的媒体不在推文 DOM 内，始终需要接口解析
        if (!isViewerMainArticle &&
            (fallbackItems.some((item) => item.kind === "gif") || !shouldResolveEmptyMediaItems(postContainer))) {
            return fallbackItems;
        }

        return getXMediaItemsById(statusId).then((mediaItems) => {
            if (mediaItems.length === 0) {
                return fallbackItems;
            }

            const apiByUrl = new Map<string, XMediaItem>(
                mediaItems.map((item) => [getMediaUrlKey(item.videoUrl || item.imageUrl), item])
            );

            // DOM 已解析出视频直链时仅按 URL 校正 kind：GIF 徽标渲染滞后会被误判成
            // video 导致直接下载 MP4；不新增接口项，避免同一视频不同码率重复下载。
            if (fallbackItems.some((item) => item.kind === "video")) {
                return fallbackItems.map((item) => {
                    if (item.kind !== "video") {
                        return item;
                    }
                    const apiItem = apiByUrl.get(getMediaUrlKey(item.videoUrl || item.imageUrl));
                    return apiItem && apiItem.kind === "gif" ? apiItem : item;
                });
            }

            // 混合帖：保留 DOM 图片，附加接口解析出的视频/GIF
            const existingKeys = new Set(
                fallbackItems.map((item) => getMediaUrlKey(item.videoUrl || item.imageUrl))
            );
            const merged = fallbackItems.concat(
                mediaItems.filter((item) => !existingKeys.has(getMediaUrlKey(item.videoUrl || item.imageUrl)))
            );

            // 预览页在视频下载关闭时也会走接口，但视频项仍遵循该开关（图片与 GIF 不受影响）
            if (!isVideoDownloadEnabled() && isViewerMainArticle) {
                return merged.filter((item) => item.kind !== "video");
            }

            return merged;
        });
    }

    function getPostSelectors(): string[] {
        return postSelectors;
    }

    function shouldSkipPost(post: Element): boolean {
        if (post.matches(legacyPostSelector)) {
            return post.querySelector("time") === null;
        }

        const replyActions = post.querySelectorAll(replyActionSelector);
        return !Array.from(replyActions).some((action) => action.closest("article") === post);
    }

    function getPostTimestampLink(post: Element): HTMLAnchorElement | undefined {
        const links = post.querySelectorAll<HTMLAnchorElement>(statusTooltipSelector);
        return Array.from(links).find((link) =>
            /^\/[^/]+\/status\/\d+(?:\/history)?$/.test(link.pathname) && link.closest("article") === post
        );
    }

    function getPostId(postContainer: Element): string {
        const timestampLink = typeof postContainer.querySelectorAll === "function"
            ? getPostTimestampLink(postContainer)
            : undefined;
        if (timestampLink) {
            return timestampLink.pathname.split("/")[3];
        }

        const timeElements: Iterable<Element> = typeof postContainer.querySelectorAll === "function"
            ? postContainer.querySelectorAll("time")
            : [postContainer.querySelector("time")].filter(Boolean) as Element[];

        for (const timeEl of timeElements) {
            const timeLink = typeof timeEl.closest === "function"
                ? timeEl.closest<HTMLAnchorElement>('a[href*="/status/"]')
                : null;
            const match = timeLink?.href?.match(/\/status\/(\d+)/);
            if (match) {
                return match[1];
            }
        }

        for (const timeEl of timeElements) {
            if (!timeEl.parentElement) {
                continue;
            }
            const linkEl = timeEl.parentElement.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
            const match = linkEl?.href?.match(/\/status\/(\d+)/);
            if (match) {
                return match[1];
            }
        }

        const links = typeof postContainer.querySelectorAll === "function"
            ? postContainer.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')
            : [];
        for (const link of links) {
            const match = link.href && link.href.match(/\/status\/(\d+)/);
            if (match) {
                return match[1];
            }
        }

        const currentPath = windowRef.location && (windowRef.location.pathname || windowRef.location.href || "");
        const currentMatch = currentPath.match(/\/status\/(\d+)/);
        // URL 兜底只对媒体预览等"当前页就是这条推文"的容器有意义；最后的兜底不能用
        // Date.now()：同一批同步注入的多个容器会取到同一个毫秒值，下载状态机按
        // postId 归组时会把它们当成同一帖互相串状态，改为每容器唯一。
        return currentMatch ? currentMatch[1] : getSyntheticPostId(postContainer);
    }

    function getPostPublishedAt(postContainer: Element, postId: string): Date | null {
        for (const time of postContainer.querySelectorAll<HTMLTimeElement>("time[datetime]")) {
            // 引用推文的时间可能和主帖同处一个 article，需同时核对链接里的帖子 ID。
            const link = time.closest<HTMLAnchorElement>('a[href*="/status/"]');
            if (time.closest("article") !== postContainer || (link && link.pathname.match(/\/status\/(\d+)/)?.[1] !== postId)) {
                continue;
            }
            const published = new Date(time.dateTime);
            if (Number.isFinite(published.getTime())) {
                return published;
            }
        }

        // 新版 X 部分页面只有相对时间。Snowflake 高 41 位为距 X 纪元的毫秒数，
        // 排除早期顺序 ID 和本地生成的临时 ID，保留 64 位整数精度。
        if (!/^[1-9]\d{11,18}$/.test(postId)) {
            return null;
        }
        const id = BigInt(postId);
        return id < 1n << 63n ? new Date(Number(id >> 22n) + 1288834974657) : null;
    }

    const syntheticPostIds = new WeakMap<Element, string>();
    let syntheticPostIdSeq = 0;

    function getSyntheticPostId(postContainer: Element): string {
        let id = syntheticPostIds.get(postContainer);
        if (!id) {
            syntheticPostIdSeq += 1;
            id = `x_${syntheticPostIdSeq}`;
            syntheticPostIds.set(postContainer, id);
        }
        return id;
    }

    // /i/status/…、/intent/… 等 X 内部路径的首段不是真实 handle，URL 兜底时排除。
    const X_RESERVED_PATH_HANDLES = new Set([
        "i", "intent", "search", "explore", "notifications", "messages", "settings", "compose", "hashtag"
    ]);

    // 作者 handle 用于自定义文件名模板：优先取 User-Name 内的 @handle 文本，
    // 回退推文内个人主页链接（/handle 形式）的首段路径；再回退当前页 URL 的
    // /<handle>/status/<id> 首段（X 改版移除昵称节点时详情页命名不退化为默认模板），
    // 仅当容器正是当前页主推文（postId 与路径一致）时成立，避免把主推文作者误配给回复。
    function getPostAuthor(postContainer: Element): string {
        if (!postContainer || typeof postContainer.querySelector !== "function") {
            return "";
        }

        const usernameEl = postContainer.querySelector('[data-testid="User-Name"]');
        if (usernameEl && typeof usernameEl.textContent === "string") {
            const match = usernameEl.textContent.match(/@([A-Za-z0-9_]{1,20})/);
            if (match) {
                return match[1];
            }
        }

        const links = postContainer.querySelectorAll<HTMLAnchorElement>('a[href^="/"]');
        for (const link of Array.from(links)) {
            const match = (link.getAttribute("href") || "").match(/^\/([A-Za-z0-9_]{1,20})\/?$/);
            if (match) {
                return match[1];
            }
        }

        const currentPath = windowRef.location && (windowRef.location.pathname || "");
        const pathMatch = currentPath && currentPath.match(/^\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/);
        if (pathMatch && !X_RESERVED_PATH_HANDLES.has(pathMatch[1]) && getPostId(postContainer) === pathMatch[2]) {
            return pathMatch[1];
        }

        return "";
    }

    function shouldResolveEmptyMediaItems(postContainer: Element): boolean {
        if (!/^\d+$/.test(getPostId(postContainer))) {
            return false;
        }

        if (!postContainer || typeof postContainer.querySelector !== "function") {
            return false;
        }

        // 媒体预览右栏主推文的 DOM 里没有媒体，始终需要接口确认
        if (isMediaViewerMainArticle(postContainer)) {
            return true;
        }

        if (!isVideoDownloadEnabled()) {
            return false;
        }

        return !!postContainer.querySelector(
            'img[src*="video_thumb"], img[src*="amplify_video_thumb"], img[src*="ext_tw_video_thumb"], a[href*="/video/"], video, [data-testid="previewInterstitial"]'
        );
    }

    function buildTweetResultUrl(tweetId: string): string {
        const variables = {
            tweetId,
            includePromotedContent: true,
            withBirdwatchNotes: true,
            withVoice: true,
            withCommunity: true
        };
        return `/i/api/graphql/${tweetResultOperationId}/TweetResultByRestId?variables=${encodeURIComponent(JSON.stringify(variables))}&features=${encodeURIComponent(JSON.stringify(tweetResultFeatures))}&fieldToggles=${encodeURIComponent(JSON.stringify(tweetResultFieldToggles))}`;
    }

    async function fetchXStatus(tweetId: string): Promise<XStatus | null> {
        if (typeof fetchRef !== "function") {
            return null;
        }

        const response = await fetchRef(buildTweetResultUrl(tweetId), {
            credentials: "include",
            headers: {
                Accept: "*/*",
                Authorization: "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA",
                "X-Twitter-Active-User": "yes",
                "X-Twitter-Client-Language": "zh-cn",
                "X-CSRF-Token": getCookieValue("ct0")
            }
        });

        if (!response || !response.ok) {
            return null;
        }

        return response.json();
    }

    function getXMediaItemsFromStatus(status: XStatus | null): XMediaItem[] {
        // 限制回复等可见性策略会将实际推文包在 TweetWithVisibilityResults.tweet 中。
        const rawResult = status?.data?.tweetResult?.result;
        const result = rawResult?.tweet || rawResult;
        const media = result?.legacy?.extended_entities?.media || [];
        const quotedResult = result?.quoted_status_result?.result;
        const quotedMedia = (quotedResult?.tweet || quotedResult)?.legacy?.extended_entities?.media || [];

        // 媒体预览页右栏主推文的 DOM 子树里没有媒体，自有图片也要依赖接口返回
        const ownPhotos = media.filter((item) => item?.type === "photo").map((item, index) => {
            return createMediaItem({
                id: item.id_str || `graphql-photo-${index + 1}`,
                kind: "image",
                label: `${t.image} ${index + 1}`,
                url: getOriginalImageUrl(item.media_url_https),
                thumbnailUrl: getXThumbnailUrl(item.media_url_https),
                fallbackExt: ".jpg"
            });
        }).filter(Boolean) as XMediaItem[];

        const quotedPhotos = quotedMedia.map((item, index) => {
            if (item?.type !== "photo") {
                return null;
            }

            return createMediaItem({
                id: item.id_str || `graphql-quoted-photo-${index + 1}`,
                kind: "image",
                label: `${t.image} ${index + 1}`,
                url: getOriginalImageUrl(item.media_url_https),
                thumbnailUrl: getXThumbnailUrl(item.media_url_https),
                fallbackExt: ".jpg"
            });
        }).filter(Boolean) as XMediaItem[];

        const videos = media.map((item, index) => {
            const mediaType = typeof item.type === "string" ? item.type.toLowerCase() : "";
            if (mediaType !== "video" && mediaType !== "animated_gif") {
                return null;
            }

            const url = getBestXVideoVariant(item.video_info && item.video_info.variants);
            if (!url) {
                return null;
            }

            return createMediaItem({
                id: item.id_str || `graphql-video-${index + 1}`,
                kind: mediaType === "animated_gif" ? "gif" : "video",
                label: mediaType === "animated_gif" ? `GIF ${index + 1}` : `${t.video} ${index + 1}`,
                url,
                thumbnailUrl: getXThumbnailUrl(item.media_url_https),
                fallbackExt: ".mp4"
            });
        }).filter(Boolean) as XMediaItem[];

        return ownPhotos.concat(quotedPhotos, videos);
    }

    async function getXMediaItemsById(tweetId: string): Promise<XMediaItem[]> {
        try {
            const status = await fetchXStatus(tweetId);
            return getXMediaItemsFromStatus(status);
        } catch (error) {
            log("X 接口解析失败:", (error as Error).message);
            return [];
        }
    }

    function insertDownloadButton({ post, btn }: { post: Element; btn: HTMLElement }): boolean {
        const usernameEl = post.querySelector('[data-testid="User-Name"]');
        if (usernameEl) {
            const parent = usernameEl.parentElement;
            if (parent && parent.parentNode) {
                parent.parentNode.insertBefore(btn, parent.nextSibling || null);
                return true;
            }
        }

        const authorRow = post.querySelector('[data-anchor-to-hovered-child]');
        if (authorRow) {
            const timestampLink = getPostTimestampLink(post);
            // 列表页的时间链接与作者同排，详情页的时间单列在正文下方。
            const target = timestampLink && authorRow.parentElement?.contains(timestampLink)
                ? timestampLink.parentElement || authorRow
                : authorRow;
            target.appendChild(btn);
            return true;
        }

        // 触屏版没有悬停标记。列表的时间链接与作者同排，详情页只有顶部菜单可用。
        const headerTime = post.querySelector('.x-middot-group a[href*="/status/"]');
        if (headerTime?.parentElement && headerTime.closest("article") === post) {
            headerTime.parentElement.appendChild(btn);
            return true;
        }

        const headerMenu = post.querySelector('button[data-slot="xds-menu-trigger"][aria-haspopup="menu"]:not([data-engagement-action])');
        if (headerMenu?.parentElement && headerMenu.closest("article") === post && !headerMenu.closest('[role="group"]')) {
            headerMenu.parentElement.insertBefore(btn, headerMenu);
            return true;
        }

        const timeEl = post.querySelector("time");
        if (timeEl) {
            const timeParent = timeEl.parentElement;
            if (timeParent && timeParent.parentNode) {
                const beforeNode = timeParent.nextElementSibling || timeParent.nextSibling || null;
                timeParent.parentNode.insertBefore(btn, beforeNode);
                return true;
            }
        }

        const actionGroup = post.querySelector('[role="group"]');
        if (actionGroup && actionGroup.parentElement) {
            actionGroup.parentElement.insertBefore(btn, actionGroup);
            return true;
        }

        return false;
    }

    return {
        id: "x",
        displayName: "X",
        isSearchPage: () => false,
        isAvatarImage: () => false,
        getOriginalImageUrl,
        getXOriginalImageUrl: getOriginalImageUrl,
        getDomMediaItems,
        findImagesInPost,
        getBestXVideoVariant,
        getXMediaItemsFromStatus,
        getXMediaItemsById,
        resolvePostMediaItems,
        getPostSelectors,
        shouldSkipPost,
        shouldResolveEmptyMediaItems,
        getPostId,
        getPostAuthor,
        getPostPublishedAt,
        insertDownloadButton,
        afterInjectDownloadButtons() {},
        initObservers() {}
    };
}
