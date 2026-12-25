import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { CONFIG } from "../src/config.ts";
import { resolveLocale } from "../src/i18n.ts";

test("browser preferences use the first supported locale and fall back to English", () => {
    assert.equal(resolveLocale(["fr-FR", "zh-Hant-TW", "en"]), "zh-CN");
    assert.equal(resolveLocale(["en-GB", "zh-CN"]), "en");
    assert.equal(resolveLocale(["ja-JP"]), "en");
    assert.equal(resolveLocale([]), "en");
});

test("X GIF menu uses the persisted setting and saves toggles immediately", async () => {
    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL("../src/main.ts", import.meta.url))],
        bundle: true,
        write: false,
        format: "iife",
        loader: { ".css": "text" }
    });
    for (const { persistedValue, language, label, on, off } of [
        { persistedValue: undefined, language: "zh-CN", label: "X平台GIF自动转换：", on: "开启", off: "关闭" },
        { persistedValue: false, language: "zh-CN", label: "X平台GIF自动转换：", on: "开启", off: "关闭" },
        { persistedValue: false, language: "en-US", label: "Convert X animations to GIF ", on: "On", off: "Off" }
    ]) {
        const settings = new Map();
        if (persistedValue !== undefined) settings.set(CONFIG.X_GIF_AUTO_CONVERT_SETTING_KEY, persistedValue);
        const menus = new Map();
        let menuId = 0;
        const document = {
            readyState: "loading",
            addEventListener() {},
            getElementById() { return null; },
            createElement() { return { appendChild() {} }; },
            body: { appendChild() {} }
        };
        vm.runInNewContext(outputFiles![0].text, {
            document,
            window: { document, navigator: { language }, location: { hostname: "x.com" }, fetch() {} },
            GM_getValue(key: string, fallback: unknown) { return settings.has(key) ? settings.get(key) : fallback; },
            GM_setValue(key: string, value: unknown) { settings.set(key, value); },
            GM_registerMenuCommand(text: string, callback: () => void) { menus.set(++menuId, { text, callback }); return menuId; },
            GM_unregisterMenuCommand(id: number) { menus.delete(id); },
            setTimeout() {},
            console
        });
        const gifMenu = () => [...menus.values()].find(menu => menu.text.startsWith(label));
        assert.equal(gifMenu().text, `${label}[${persistedValue === false ? off : on}]`);
        gifMenu().callback();
        assert.equal(settings.get(CONFIG.X_GIF_AUTO_CONVERT_SETTING_KEY), persistedValue === false);
        assert.equal(menus.size, 6, "含文件命名设置与常见问题菜单项");
        assert.equal(gifMenu().text, `${label}[${persistedValue === false ? on : off}]`);
    }
});

test("LivePhoto merge menu uses the persisted setting and saves toggles immediately", async () => {
    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL("../src/main.ts", import.meta.url))],
        bundle: true,
        write: false,
        format: "iife",
        loader: { ".css": "text" }
    });
    for (const persistedValue of [undefined, false]) {
        const settings = new Map();
        if (persistedValue !== undefined) settings.set(CONFIG.LIVEPHOTO_AUTO_MERGE_SETTING_KEY, persistedValue);
        const menus = new Map();
        let menuId = 0;
        const document = {
            readyState: "loading",
            addEventListener() {},
            getElementById() { return null; },
            createElement() { return { appendChild() {} }; },
            body: { appendChild() {} }
        };
        vm.runInNewContext(outputFiles![0].text, {
            document,
            window: { document, location: { hostname: "weibo.com" }, fetch() {} },
            GM_getValue(key: string, fallback: unknown) { return settings.has(key) ? settings.get(key) : fallback; },
            GM_setValue(key: string, value: unknown) { settings.set(key, value); },
            GM_registerMenuCommand(text: string, callback: () => void) { menus.set(++menuId, { text, callback }); return menuId; },
            GM_unregisterMenuCommand(id: number) { menus.delete(id); },
            setTimeout() {},
            console
        });
        const mergeMenu = [...menus.values()].find((menu) => menu.text.startsWith("微博LivePhoto自动合并"));
        assert.equal(mergeMenu.text, `微博LivePhoto自动合并：[${persistedValue === false ? "关闭" : "开启"}]`);
        mergeMenu.callback();
        assert.equal(settings.get(CONFIG.LIVEPHOTO_AUTO_MERGE_SETTING_KEY), persistedValue === false);
        assert.equal(menus.size, 6, "含文件命名设置与常见问题菜单项");
        assert.equal([...menus.values()].find((menu) => menu.text.startsWith("微博LivePhoto自动合并")).text,
            `微博LivePhoto自动合并：[${persistedValue === false ? "开启" : "关闭"}]`);
    }
});
