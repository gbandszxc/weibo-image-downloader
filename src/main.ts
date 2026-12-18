import cssText from "./style.css";
import { CONFIG, DEFAULT_FILENAME_TEMPLATE } from "./config.ts";
import { createUtils } from "./utils.ts";
import { createUi } from "./ui.ts";
import type { UiController } from "./ui.ts";

const styleId = "weibo-image-downloader-style";
/** 读取文件名模板持久化值；非字符串或空白时回退默认模板。 */
function loadFilenameTemplate(key: string): string {
    if (typeof GM_getValue !== "function") {
        return DEFAULT_FILENAME_TEMPLATE;
    }

    const stored = GM_getValue(key, DEFAULT_FILENAME_TEMPLATE);
    return typeof stored === "string" && stored.trim() ? stored : DEFAULT_FILENAME_TEMPLATE;
}

const runtimeConfig = {
    ...CONFIG,
    ENABLE_VIDEO_DOWNLOAD: typeof GM_getValue === "function"
        ? Boolean(GM_getValue(CONFIG.VIDEO_DOWNLOAD_SETTING_KEY, CONFIG.ENABLE_VIDEO_DOWNLOAD))
        : CONFIG.ENABLE_VIDEO_DOWNLOAD,
    X_GIF_AUTO_CONVERT: typeof GM_getValue === "function"
        ? Boolean(GM_getValue(CONFIG.X_GIF_AUTO_CONVERT_SETTING_KEY, CONFIG.X_GIF_AUTO_CONVERT))
        : CONFIG.X_GIF_AUTO_CONVERT,
    LIVEPHOTO_AUTO_MERGE: typeof GM_getValue === "function"
        ? Boolean(GM_getValue(CONFIG.LIVEPHOTO_AUTO_MERGE_SETTING_KEY, CONFIG.LIVEPHOTO_AUTO_MERGE))
        : CONFIG.LIVEPHOTO_AUTO_MERGE,
    FILENAME_TEMPLATE_WEIBO: loadFilenameTemplate(CONFIG.FILENAME_TEMPLATE_WEIBO_SETTING_KEY),
    FILENAME_TEMPLATE_X: loadFilenameTemplate(CONFIG.FILENAME_TEMPLATE_X_SETTING_KEY)
};

function injectStyles(): void {
    if (document.getElementById(styleId)) {
        return;
    }

    if (typeof GM_addStyle === "function") {
        GM_addStyle(cssText);
        const marker = document.createElement("style");
        marker.id = styleId;
        marker.textContent = "";
        document.head.appendChild(marker);
        return;
    }

    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = cssText;
    document.head.appendChild(style);
}

let ui!: UiController;
const utils = createUtils({
    config: runtimeConfig,
    windowRef: window,
    fetchRef: window.fetch.bind(window),
    gmDownload: typeof GM_download === "function" ? GM_download : null,
    gmXmlhttpRequest: typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : null,
    // GM_download(Blob) 的可用性随脚本管理器而异；传入名称供 utils 选择保存通道。
    scriptHandler: typeof GM_info !== "undefined" && GM_info ? GM_info.scriptHandler || null : null,
    ui: {
        showToast(message) {
            if (ui) {
                ui.showToast(message);
            }
        }
    }
});

ui = createUi({
    config: runtimeConfig,
    utils,
    windowRef: window,
    documentRef: document,
    addStyle: injectStyles
});

function init(): void {
    injectStyles();
    ui.ensureImageSelectModalStyles();

    setTimeout(() => {
        ui.injectDownloadButtons();
    }, 2000);

    let injectTimer: ReturnType<typeof setTimeout> | null = null;
    const observer = new MutationObserver(() => {
        if (injectTimer) {
            return;
        }

        injectTimer = setTimeout(() => {
            injectTimer = null;
            ui.injectDownloadButtons();
        }, 300);
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

    setInterval(() => {
        ui.injectDownloadButtons();
    }, 5000);

    ui.initPlatformObservers();
    utils.log(`${utils.getCurrentPlatformDisplayName()}图片批量下载器初始化完成！`);
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}

if (typeof GM_registerMenuCommand === "function") {
    let videoDownloadMenuId: number | null = null;
    let videoDownloadMenuRegistered = false;

    function getVideoDownloadMenuText(): string {
        return `视频下载：[${runtimeConfig.ENABLE_VIDEO_DOWNLOAD ? "开启" : "关闭"}]`;
    }

    function registerVideoDownloadMenu(): void {
        if (videoDownloadMenuRegistered) {
            if (videoDownloadMenuId === null || typeof GM_unregisterMenuCommand !== "function") {
                return;
            }

            GM_unregisterMenuCommand(videoDownloadMenuId);
        }

        videoDownloadMenuId = GM_registerMenuCommand(getVideoDownloadMenuText(), () => {
            const nextValue = !runtimeConfig.ENABLE_VIDEO_DOWNLOAD;
            if (typeof GM_setValue === "function") {
                GM_setValue(CONFIG.VIDEO_DOWNLOAD_SETTING_KEY, nextValue);
            }
            runtimeConfig.ENABLE_VIDEO_DOWNLOAD = nextValue;
            registerVideoDownloadMenu();
            if (ui) {
                ui.refreshDownloadButtons();
                ui.showToast(`视频下载已${nextValue ? "开启" : "关闭"}`);
            }
        });
        videoDownloadMenuRegistered = true;
    }

    GM_registerMenuCommand("刷新按钮", () => {
        ui.refreshDownloadButtons();
    });

    GM_registerMenuCommand("文件命名设置", () => {
        ui.showFilenameSettingsModal({
            weibo: runtimeConfig.FILENAME_TEMPLATE_WEIBO,
            x: runtimeConfig.FILENAME_TEMPLATE_X
        }).then((result) => {
            if (!result) {
                return;
            }

            if (typeof GM_setValue === "function") {
                GM_setValue(CONFIG.FILENAME_TEMPLATE_WEIBO_SETTING_KEY, result.weibo);
                GM_setValue(CONFIG.FILENAME_TEMPLATE_X_SETTING_KEY, result.x);
            }
            runtimeConfig.FILENAME_TEMPLATE_WEIBO = result.weibo;
            runtimeConfig.FILENAME_TEMPLATE_X = result.x;
            const customized = result.weibo !== DEFAULT_FILENAME_TEMPLATE || result.x !== DEFAULT_FILENAME_TEMPLATE;
            ui.showToast(customized ? "文件命名已保存，下载时立即生效" : "文件命名已恢复默认");
        });
    });

    registerVideoDownloadMenu();

    let xGifMenuId: number | null = null;
    let xGifMenuRegistered = false;
    function registerXGifMenu(): void {
        if (xGifMenuRegistered) {
            if (xGifMenuId === null || typeof GM_unregisterMenuCommand !== "function") {
                return;
            }
            GM_unregisterMenuCommand(xGifMenuId);
        }
        xGifMenuId = GM_registerMenuCommand(
            `X平台GIF自动转换：[${runtimeConfig.X_GIF_AUTO_CONVERT ? "开启" : "关闭"}]`,
            () => {
                runtimeConfig.X_GIF_AUTO_CONVERT = !runtimeConfig.X_GIF_AUTO_CONVERT;
                if (typeof GM_setValue === "function") {
                    GM_setValue(CONFIG.X_GIF_AUTO_CONVERT_SETTING_KEY, runtimeConfig.X_GIF_AUTO_CONVERT);
                }
                registerXGifMenu();
                ui.showToast(`X平台GIF自动转换已${runtimeConfig.X_GIF_AUTO_CONVERT ? "开启" : "关闭"}`);
            }
        );
        xGifMenuRegistered = true;
    }
    registerXGifMenu();

    let livePhotoMergeMenuId: number | null = null;
    let livePhotoMergeMenuRegistered = false;
    function registerLivePhotoMergeMenu(): void {
        if (livePhotoMergeMenuRegistered) {
            if (livePhotoMergeMenuId === null || typeof GM_unregisterMenuCommand !== "function") {
                return;
            }
            GM_unregisterMenuCommand(livePhotoMergeMenuId);
        }
        livePhotoMergeMenuId = GM_registerMenuCommand(
            `微博LivePhoto自动合并：[${runtimeConfig.LIVEPHOTO_AUTO_MERGE ? "开启" : "关闭"}]`,
            () => {
                runtimeConfig.LIVEPHOTO_AUTO_MERGE = !runtimeConfig.LIVEPHOTO_AUTO_MERGE;
                if (typeof GM_setValue === "function") {
                    GM_setValue(CONFIG.LIVEPHOTO_AUTO_MERGE_SETTING_KEY, runtimeConfig.LIVEPHOTO_AUTO_MERGE);
                }
                registerLivePhotoMergeMenu();
                ui.showToast(`微博LivePhoto自动合并已${runtimeConfig.LIVEPHOTO_AUTO_MERGE ? "开启" : "关闭"}`);
            }
        );
        livePhotoMergeMenuRegistered = true;
    }
    registerLivePhotoMergeMenu();

    if (typeof GM_addValueChangeListener === "function") {
        function onRemoteChange(key: string, update: (value: unknown) => void): void {
            GM_addValueChangeListener(key, (_key, _previous, value, remote) => {
                if (remote) update(value);
            });
        }
        onRemoteChange(CONFIG.VIDEO_DOWNLOAD_SETTING_KEY, value => {
            runtimeConfig.ENABLE_VIDEO_DOWNLOAD = Boolean(value ?? CONFIG.ENABLE_VIDEO_DOWNLOAD);
            registerVideoDownloadMenu();
            ui.refreshDownloadButtons();
        });
        onRemoteChange(CONFIG.X_GIF_AUTO_CONVERT_SETTING_KEY, value => {
            runtimeConfig.X_GIF_AUTO_CONVERT = Boolean(value ?? CONFIG.X_GIF_AUTO_CONVERT);
            registerXGifMenu();
        });
        onRemoteChange(CONFIG.LIVEPHOTO_AUTO_MERGE_SETTING_KEY, value => {
            runtimeConfig.LIVEPHOTO_AUTO_MERGE = Boolean(value ?? CONFIG.LIVEPHOTO_AUTO_MERGE);
            registerLivePhotoMergeMenu();
        });
        onRemoteChange(CONFIG.FILENAME_TEMPLATE_WEIBO_SETTING_KEY, () => {
            runtimeConfig.FILENAME_TEMPLATE_WEIBO = loadFilenameTemplate(CONFIG.FILENAME_TEMPLATE_WEIBO_SETTING_KEY);
        });
        onRemoteChange(CONFIG.FILENAME_TEMPLATE_X_SETTING_KEY, () => {
            runtimeConfig.FILENAME_TEMPLATE_X = loadFilenameTemplate(CONFIG.FILENAME_TEMPLATE_X_SETTING_KEY);
        });
    }

    GM_registerMenuCommand("常见问题", () => {
        if (typeof GM_openInTab === "function") {
            GM_openInTab("https://github.com/gbandszxc/weibo-image-downloader/blob/main/docs/FAQ.md", { active: true });
        }
    });
}
