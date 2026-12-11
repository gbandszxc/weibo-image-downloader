import test from "node:test";
import assert from "node:assert/strict";

import { CONFIG, DEFAULT_FILENAME_TEMPLATE } from "../src/config.ts";
import { createUtils, renderFilenameTemplate } from "../src/utils.ts";
import type { UtilsConfig, UtilsMediaItem, UtilsWindowRef } from "../src/utils.ts";
import { createWeiboPlatform } from "../src/platforms/weibo.ts";
import { createXPlatform } from "../src/platforms/x.ts";

/**
 * 自定义文件命名模板：renderFilenameTemplate 纯函数（占位符替换/清洗/回退）、
 * buildMediaDownloadJobs 按平台模板出文件名（扩展名仍由脚本控制）、
 * 两平台作者和发布时间的提取。
 */

function asMediaItems(items: readonly Partial<UtilsMediaItem>[]): UtilsMediaItem[] {
    return items as UtilsMediaItem[];
}

function createTestUtils(configOverrides: Partial<UtilsConfig>, hostname = "weibo.com") {
    return createUtils({
        config: {
            ...CONFIG,
            DEBUG: false,
            ...configOverrides
        },
        windowRef: {
            location: { hostname }
        } as unknown as UtilsWindowRef,
        fetchRef: async () => {
            throw new Error("fetch should not be called in filename template tests");
        }
    });
}

test("default template renders the legacy platform_postId_index name", () => {
    assert.equal(DEFAULT_FILENAME_TEMPLATE, "{platform}_{postId}_{index}");
    assert.equal(renderFilenameTemplate(DEFAULT_FILENAME_TEMPLATE, { platform: "x", postId: "123", index: 1 }), "x_123_1");
    assert.equal(renderFilenameTemplate(DEFAULT_FILENAME_TEMPLATE, { platform: "weibo", postId: "77", index: 2 }), "weibo_77_2");
});

test("custom template substitutes author and source placeholders", () => {
    const name = renderFilenameTemplate("{author}_{postId}_{index}_{source}", {
        platform: "weibo",
        postId: "77",
        index: 3,
        author: "小明",
        source: "008abcly1gw91"
    });
    assert.equal(name, "小明_77_3_008abcly1gw91");
});

test("missing author collapses empty separators instead of leaving holes", () => {
    assert.equal(
        renderFilenameTemplate("{author}_{postId}_{index}", { platform: "x", postId: "123", index: 1, author: "" }),
        "123_1"
    );
    // 全部占位符为空时回退默认命名
    assert.equal(
        renderFilenameTemplate("{author}", { platform: "x", postId: "123", index: 1, author: "" }),
        "x_123_1"
    );
});

test("illegal filename characters are sanitized in substituted values", () => {
    const name = renderFilenameTemplate("{author}_{index}", {
        platform: "weibo",
        postId: "77",
        index: 1,
        author: 'a<b>:"c/d\\e|f?g*h'
    });
    assert.equal(name, "a_b_c_d_e_f_g_h_1");
});

test("unknown placeholders are kept as-is so users can spot typos", () => {
    assert.equal(
        renderFilenameTemplate("{datte}_{index}", { platform: "x", postId: "123", index: 1 }),
        "{datte}_1"
    );
});

test("date and time use local calendar fields, 24-hour time and Windows-safe separators", () => {
    const vars = { platform: "x", postId: "123", index: 1, publishedAt: new Date(2026, 0, 2, 0, 5, 9) };
    assert.equal(renderFilenameTemplate("{date}_{time}_{date}", vars), "2026-01-02_00-05-09_2026-01-02");
    assert.equal(renderFilenameTemplate("{author}_{time}", {
        ...vars, author: "hi{date}", publishedAt: new Date(2026, 11, 31, 23, 59, 58)
    }), "hi{date}_23-59-58");
});

test("custom date patterns support two or four digit years, ordering and literal separators", () => {
    const vars = { platform: "x", postId: "123", index: 1, publishedAt: new Date(2006, 0, 2, 9, 5, 3) };
    const warn = (message: string) => assert.fail(message);
    assert.equal(renderFilenameTemplate("{date:yyyyMMdd}_{date:yyyy-MM-dd}_{date:yyMMdd}", vars, warn),
        "20060102_2006-01-02_060102");
    assert.equal(renderFilenameTemplate("{date:dd.MM.yyyy} {date:yyyy年M月d日}", vars, warn),
        "02.01.2006 2006年1月2日");
    assert.equal(renderFilenameTemplate("{date:yyyy_MM}_{date:dd}_{time:HHmmss}", vars, warn), "2006_01_02_090503");
});

test("custom time patterns support minutes, midnight, unpadded fields and filename sanitization", () => {
    const vars = { platform: "weibo", postId: "77", index: 2, publishedAt: new Date(2026, 11, 1, 0, 5, 9) };
    assert.equal(renderFilenameTemplate("{time:HHmm}_{time:HHmmss}_{time:H时m分s秒}", vars), "0005_000509_0时5分9秒");
    assert.equal(renderFilenameTemplate("{date:yyyy/MM/dd}_{time:HH:mm:ss}", vars), "2026_12_01_00_05_09");
    assert.equal(renderFilenameTemplate("{time}_{date:yyMMdd}_{time:HH-mm}", vars), "00-05-09_261201_00-05");
});

test("invalid formats warn and fall back per token without changing other placeholders", () => {
    const vars = { platform: "weibo", postId: "77", index: 2, publishedAt: new Date(2026, 11, 1, 9, 5, 3) };
    for (const token of ["{date:}", "{date:yyyy-mm-dd}", "{date:MMM}", "{date:---}", "{time:HHMM}", "{time:hhmm}"]) {
        const warnings: string[] = [];
        const name = renderFilenameTemplate(`${token}_{date:yyMMdd}_{index}`, vars, (warning) => warnings.push(warning));
        assert.equal(name, token.startsWith("{date") ? "2026-12-01_261201_2" : "09-05-03_261201_2");
        assert.equal(warnings.length, 1);
        assert.ok(warnings[0].includes(token));
    }
    const warnings: string[] = [];
    assert.equal(renderFilenameTemplate("{datte}_{time:HHmm}", vars, (warning) => warnings.push(warning)), "{datte}_0905");
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /未识别.*\{datte\}/);
});

test("missing or invalid publication time collapses separators and never substitutes download time", () => {
    for (const publishedAt of [undefined, null, new Date(NaN)]) {
        const vars = { platform: "weibo", postId: "77", index: 2, publishedAt };
        assert.equal(renderFilenameTemplate("{date}_{postId}_{time}_{index}", vars), "77_2");
        assert.equal(renderFilenameTemplate("{date}_{time}", vars), "weibo_77_2");
        assert.equal(renderFilenameTemplate("{date:yyMMdd}_{time:HHmm}_{postId}", vars), "77");
        assert.equal(renderFilenameTemplate("{date:yyyyMMdd}_{time:HHmmss}", vars), "weibo_77_2");
    }
});

test("all media in a batch share the publication time and retain their own indices and extensions", () => {
    const template = "{date:yyyyMMdd}_{time:HHmmss}_{index}";
    for (const hostname of ["weibo.com", "x.com"]) {
        const utils = createTestUtils({ FILENAME_TEMPLATE_WEIBO: template, FILENAME_TEMPLATE_X: template }, hostname);
        const jobs = utils.buildMediaDownloadJobs(asMediaItems([
            { kind: "image", imageUrl: "https://example.com/a.jpg" },
            { kind: "video", videoUrl: "https://example.com/b.mp4" }
        ]), "77", { publishedAt: new Date(2026, 5, 9, 22, 3, 4) });
        assert.deepEqual(jobs.map(job => job.filename), ["20260609_220304_1.jpg", "20260609_220304_2.mp4"]);
    }
});

test("blank template falls back to the default", () => {
    assert.equal(renderFilenameTemplate("   ", { platform: "x", postId: "123", index: 1 }), "x_123_1");
});

test("trailing dots and spaces are trimmed and names are capped at 100 chars", () => {
    assert.equal(renderFilenameTemplate("{postId}. ", { platform: "x", postId: "abc", index: 1 }), "abc");

    const longId = "9".repeat(150);
    const name = renderFilenameTemplate("{postId}", { platform: "x", postId: longId, index: 1 });
    assert.equal(name.length, 100);
    assert.equal(name, "9".repeat(100));
});

test("invalid index values render as 1", () => {
    assert.equal(renderFilenameTemplate("{index}", { platform: "x", postId: "123", index: 0 }), "1");
    assert.equal(renderFilenameTemplate("{index}", { platform: "x", postId: "123", index: Number.NaN }), "1");
});

test("buildMediaDownloadJobs uses the per-platform template and keeps script-controlled extensions", () => {
    const utils = createTestUtils({
        FILENAME_TEMPLATE_WEIBO: "{author}_{index}",
        FILENAME_TEMPLATE_X: "{author}_{postId}_{index}"
    }, "x.com");

    const jobs = utils.buildMediaDownloadJobs(asMediaItems([
        { kind: "image", imageUrl: "https://pbs.twimg.com/media/demo.jpg", imageExt: ".jpg" },
        { kind: "gif", imageUrl: "https://pbs.twimg.com/media/anim.png", imageExt: ".png" },
        { kind: "video", videoUrl: "https://video.twimg.com/tweet_video/demo.mp4", videoExt: ".mp4" }
    ]), "123", { author: "elonmusk" });

    assert.deepEqual(jobs.map((job) => job.filename), [
        "elonmusk_123_1.jpg",
        "elonmusk_123_2.gif",
        "elonmusk_123_3.mp4"
    ]);
    assert.equal(jobs[1].convertToGif, true, "GIF 自动转换仍由脚本控制扩展名");
});

test("weibo template stays independent from the x template", () => {
    const utils = createTestUtils({ FILENAME_TEMPLATE_WEIBO: "{author}_{index}" });
    const jobs = utils.buildMediaDownloadJobs(asMediaItems([
        { kind: "image", imageUrl: "https://wx3.sinaimg.cn/large/plain.jpg", imageExt: ".jpg" }
    ]), "77", { author: "小明" });

    assert.deepEqual(jobs.map((job) => job.filename), ["小明_1.jpg"]);
});

test("weibo LivePhoto merge keeps .MP.jpg suffix with a custom template", () => {
    const utils = createTestUtils({ FILENAME_TEMPLATE_WEIBO: "{author}_{index}" });
    const jobs = utils.buildMediaDownloadJobs(asMediaItems([
        {
            kind: "livephoto",
            imageUrl: "https://wx3.sinaimg.cn/large/live.jpg",
            videoUrl: "https://livephoto.us.sinaimg.cn/live.mov",
            imageExt: ".jpg",
            videoExt: ".mov"
        }
    ]), "77", { author: "小明" });

    assert.deepEqual(jobs, [
        {
            type: "image",
            url: "https://wx3.sinaimg.cn/large/live.jpg",
            filename: "小明_1.MP.jpg",
            livePhotoVideoUrl: "https://livephoto.us.sinaimg.cn/live.mov"
        }
    ]);
});

function createWeiboPlatformForHostname(hostname: string, fetchRef: typeof fetch = async () => {
    throw new Error("fetch should not be called");
}) {
    return createWeiboPlatform({
        windowRef: { location: { hostname }, open() {} },
        fetchRef,
        log() {},
        getFileBasenameFromUrl(_url, fallback) {
            return fallback;
        },
        getFileExtensionFromUrl(_url, fallback = ".jpg") {
            return fallback;
        }
    });
}

test("weibo retains the outer post's created_at from media resolution without another fetch", async () => {
    let requests = 0;
    const platform = createWeiboPlatformForHostname("weibo.com", async () => {
        requests++;
        return Response.json({
            created_at: "Thu Dec 10 01:05:03 +0800 2026",
            retweeted_status: { created_at: "Wed Dec 09 00:00:00 +0800 2026" }
        });
    });
    const post = { getAttribute: () => "77", querySelectorAll: () => [] } as unknown as Element;
    await platform.resolvePostMediaItems(post, []);
    assert.equal(platform.getPostPublishedAt(post, "77")?.toISOString(), "2026-12-09T17:05:03.000Z");
    assert.equal(platform.getPostPublishedAt(post, "88"), null, "复用容器不能沿用其他帖的时间");
    assert.equal(requests, 1);
});

test("weibo reads mobile status and falls back to absolute desktop header times only", () => {
    const mobile = createWeiboPlatformForHostname("m.weibo.cn");
    const post = { __vue__: { item: { mid: "77", created_at: "Thu Dec 10 09:05:03 +0800 2026" } } };
    assert.equal(mobile.getPostPublishedAt(post as unknown as Element, "77")?.toISOString(), "2026-12-10T01:05:03.000Z");

    const desktop = createWeiboPlatformForHostname("weibo.com");
    const header = (title: string) => ({
        querySelectorAll: (selector: string) => selector === "header a[title]" ? [{ title }] : []
    }) as unknown as Element;
    assert.equal(desktop.getPostPublishedAt(header("2026-12-10 09:05"), "77")?.toISOString(), "2026-12-10T01:05:00.000Z");
    assert.equal(desktop.getPostPublishedAt(header("3分钟前"), "77"), null);
});

test("weibo getPostAuthor reads the mobile nickname node excluding the injected button", () => {
    const platform = createWeiboPlatformForHostname("m.weibo.cn");

    const mobilePost = {
        querySelector(selector: string) {
            if (selector === "header.weibo-top .m-text-box h3.m-text-cut") {
                return {
                    textContent: "小明 ↓3",
                    querySelector(selector: string) {
                        return selector === ".weibo-img-download-btn" ? { textContent: "↓3" } : null;
                    }
                };
            }
            return null;
        },
        querySelectorAll() {
            return [];
        }
    };
    assert.equal(platform.getPostAuthor(mobilePost as unknown as Element), "小明", "昵称节点应剔除注入按钮的文案");
});

test("weibo getPostAuthor takes the header author link and ignores @mentions in the body", () => {
    const platform = createWeiboPlatformForHostname("weibo.com");

    const headerEl = {
        querySelectorAll(selector: string) {
            if (selector === "a[href]") {
                return [
                    { getAttribute: () => "https://weibo.com/u/123456", textContent: "" },
                    { getAttribute: () => "/n/发帖人", textContent: "发帖人" }
                ];
            }
            return [];
        }
    };
    const post = {
        querySelector(selector: string) {
            return selector === "header" ? headerEl : null;
        },
        querySelectorAll() {
            // 旧实现会全帖扫描并误取正文第一个 @提及（同样是 /n/ 链接）
            return [{ getAttribute: () => "/n/正文提到的人", textContent: "正文提到的人" }];
        }
    };
    assert.equal(platform.getPostAuthor(post as unknown as Element), "发帖人", "应取头部作者链接而非正文 @提及");
});

test("weibo getPostAuthor accepts the profile URL formats used by desktop pages", () => {
    const platform = createWeiboPlatformForHostname("weibo.com");
    for (const href of [
        "//weibo.com/u/5650270572",
        "//www.weibo.com/u/5650270572",
        "https://weibo.com/5650270572?refer_flag=1001030103_",
        "/u/5650270572",
        "/n/Hetin奶茶"
    ]) {
        const post = {
            querySelector(selector: string) {
                return selector === "header" ? {
                    querySelectorAll() {
                        return [
                            { getAttribute: () => href, textContent: "" },
                            { getAttribute: () => href, textContent: "Hetin奶茶" }
                        ];
                    }
                } : null;
            }
        };
        assert.equal(platform.getPostAuthor(post as unknown as Element), "Hetin奶茶", href);
    }
});

test("weibo getPostAuthor falls back to header nickname text and never scans the body", () => {
    const platform = createWeiboPlatformForHostname("weibo.com");

    const nicknameEl = {
        textContent: "纯文本昵称 ↓2",
        querySelector(selector: string) {
            return selector === ".weibo-img-download-btn" ? { textContent: "↓2" } : null;
        }
    };
    const post = {
        querySelector(selector: string) {
            return selector === ".woo-nickname" ? nicknameEl : null;
        },
        querySelectorAll() {
            return [{ getAttribute: () => "/n/正文提到的人", textContent: "正文提到的人" }];
        }
    };
    assert.equal(platform.getPostAuthor(post as unknown as Element), "纯文本昵称");

    // 搜索页：.name 即作者链接本身
    const nameLink = { textContent: "搜索页作者", querySelectorAll: () => [] };
    const searchPost = {
        querySelector(selector: string) {
            return selector === ".name" ? nameLink : null;
        },
        querySelectorAll() {
            return [{ getAttribute: () => "/n/正文提到的人", textContent: "正文提到的人" }];
        }
    };
    assert.equal(platform.getPostAuthor(searchPost as unknown as Element), "搜索页作者");

    const emptyPost = {
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [];
        }
    };
    assert.equal(platform.getPostAuthor(emptyPost as unknown as Element), "");
});

test("weibo getPostAuthor never substitutes the detail-page author for another post without a header", () => {
    const windowRef = {
        location: { hostname: "weibo.com", pathname: "/5650270572/Rppb9eovC" },
        open() {},
        document: {
            querySelectorAll(selector: string) {
                if (selector === 'a[href*="/u/5650270572"]') {
                    return [
                        { getAttribute: () => "//weibo.com/u/5650270572", textContent: "" },
                        { getAttribute: () => "//weibo.com/u/5650270572", textContent: "Hetin 奶茶" }
                    ];
                }
                return [];
            }
        }
    };
    const platform = createWeiboPlatform({
        windowRef,
        fetchRef: async () => {
            throw new Error("fetch should not be called");
        },
        log() {},
        getFileBasenameFromUrl(_url, fallback) {
            return fallback;
        },
        getFileExtensionFromUrl(_url, fallback = ".jpg") {
            return fallback;
        }
    });

    // 详情页也可能出现其他帖子，不能借用页面主帖作者作为兜底。
    const detailArticle = {
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [];
        }
    };
    assert.equal(
        platform.getPostAuthor(detailArticle as unknown as Element),
        "",
        "无法识别当前帖子作者时留空，避免错误标成详情页主帖作者"
    );
});

function createTestXPlatform() {
    return createXPlatform({
        windowRef: { location: { hostname: "x.com", pathname: "/home" } as Location },
        log() {},
        getFileExtensionFromUrl(_url, fallback = ".jpg") {
            return fallback;
        }
    });
}

test("X uses the matching post's datetime and excludes quoted or nested posts", () => {
    const platform = createTestXPlatform();
    const time = (id: string, dateTime: string, nested = false) => ({
        dateTime,
        closest: (selector: string) => selector === "article" ? (nested ? {} : post) : { pathname: `/user/status/${id}` }
    });
    const post = {
        querySelectorAll: () => [
            time("123", "2026-03-04T05:06:07Z", true),
            time("456", "2026-02-03T04:05:06Z"),
            time("123", "2026-01-02T03:04:05Z")
        ]
    } as unknown as Element;
    assert.equal(platform.getPostPublishedAt(post, "123")?.toISOString(), "2026-01-02T03:04:05.000Z");
});

test("X without a datetime decodes a Snowflake but rejects synthetic, legacy and oversized IDs", () => {
    const platform = createTestXPlatform();
    const post = { querySelectorAll: () => [] } as unknown as Element;
    assert.equal(platform.getPostPublishedAt(post, "2130606422820089928")?.toISOString(), "2026-12-09T10:12:10.610Z");
    for (const id of ["x_1", "123", "9999999999999999999"]) {
        assert.equal(platform.getPostPublishedAt(post, id), null);
    }
});

test("x getPostAuthor prefers the @handle text and falls back to profile links", () => {
    const platform = createTestXPlatform();

    const handlePost = {
        querySelector(selector: string) {
            return selector === '[data-testid="User-Name"]'
                ? { textContent: "Display Name @handle" }
                : null;
        },
        querySelectorAll() {
            return [];
        }
    };
    assert.equal(platform.getPostAuthor(handlePost as unknown as Element), "handle");

    const linkPost = {
        querySelector() {
            return null;
        },
        querySelectorAll(selector: string) {
            if (selector === 'a[href^="/"]') {
                return [
                    { getAttribute: () => "/i/status/123" },
                    { getAttribute: () => "/realhandle" }
                ];
            }
            return [];
        }
    };
    assert.equal(platform.getPostAuthor(linkPost as unknown as Element), "realhandle");

    const emptyPost = {
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [];
        }
    };
    assert.equal(platform.getPostAuthor(emptyPost as unknown as Element), "");
});
