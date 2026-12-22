import test from "node:test";
import assert from "node:assert/strict";
import { Worker as NodeWorker } from "node:worker_threads";
import type { Transferable as NodeTransferable } from "node:worker_threads";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
// @ts-expect-error omggif 未提供类型声明，GifReader 在测试中按动态结构使用
import { GifReader } from "omggif";
// @ts-expect-error scripts/gif-worker.mjs 为无声明的 ESM 构建脚本
import { buildGifWorker, gifWorkerPlugin } from "../scripts/gif-worker.mjs";
import { acquireGifWorkers } from "../src/x-gif-workers.ts";
import type { AcquiredGifWorkers, GifWindowLike } from "../src/x-gif-workers.ts";
import { convertXVideoToGif } from "../src/x-gif.ts";
import { runGifJob, type GifJobData } from "../src/x-gif-worker.ts";
import type { GifColor } from "gifenc";
import { createGifVideoMock } from "./helpers/gif-video-mock.ts";

type ConverterContext = {
    gifTest: { convertXVideoToGif: typeof convertXVideoToGif };
};

const workerSource = (await buildGifWorker()).outputFiles[0].text;
const converterSource = (await build({
    entryPoints: ["src/x-gif.ts"], bundle: true, format: "iife", globalName: "gifTest",
    platform: "browser", target: "es2020", write: false, plugins: [gifWorkerPlugin()]
})).outputFiles[0].text;
const context = { Blob, setTimeout, clearTimeout, Uint8Array, Uint8ClampedArray, Uint32Array } as unknown as ConverterContext;
runInNewContext(converterSource, context);

function workerEnvironment({ cores = 8, fail = null, reverseFirstPair = false }: {
    cores?: number;
    fail?: "constructor" | "runtime" | "encode" | null;
    reverseFirstPair?: boolean;
} = {}) {
    const workers: BrowserWorker[] = [];
    const replies: number[] = [];
    const revoked: string[] = [];
    const terminations: Promise<number>[] = [];
    const commands = new Map<number, string>();
    let urls = 0;
    let failureSent = false;
    let firstReply: (() => void) | null = null;
    let secondReplied = false;
    class BrowserWorker {
        onerror: ((event: { preventDefault(): void }) => void) | null = null;
        onmessage: ((event: { data: unknown }) => void) | null = null;
        thread: NodeWorker;
        constructor() {
            if (fail === "constructor") throw new Error("CSP blocked");
            this.thread = new NodeWorker(`
                const { parentPort } = require("node:worker_threads");
                globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) };
                ${workerSource}
                parentPort.on("message", (data) => self.onmessage({ data }));
            `, { eval: true });
            workers.push(this);
            this.thread.on("message", (data) => {
                const deliver = () => {
                    replies.push(data.id);
                    if (!failureSent && (fail === "runtime" || (fail === "encode" && commands.get(data.id) === "encode"))) {
                        failureSent = true;
                        this.onerror?.({ preventDefault() {} });
                    } else {
                        this.onmessage?.({ data });
                    }
                };
                // 首帧等待第二帧返回，确定性验证媒体帧序，不依赖线程启动速度。
                if (reverseFirstPair && data.id === 0 && !secondReplied) {
                    firstReply = deliver;
                } else {
                    deliver();
                    if (data.id === 1) { secondReplied = true; firstReply?.(); }
                }
            });
            this.thread.on("error", () => this.onerror?.({ preventDefault() {} }));
        }
        postMessage(data: { id: number; command?: string }, transfer: NodeTransferable[]) {
            commands.set(data.id, data.command || "quantize");
            this.thread.postMessage(data, transfer);
        }
        terminate() {
            terminations.push(this.thread.terminate());
        }
    }
    return {
        workers, replies, revoked, terminations, commands,
        windowRef: {
            Worker: BrowserWorker,
            navigator: { hardwareConcurrency: cores },
            URL: {
                createObjectURL: () => `blob:worker-${++urls}`,
                revokeObjectURL: (url: string) => revoked.push(url)
            }
        } as unknown as GifWindowLike
    };
}

test("real worker replies may arrive out of order while GIF pixels and timing stay correct", async (t) => {
    const red = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255]);
    const green = new Uint8Array([0, 255, 0, 255, 0, 0, 0, 255]);
    const blue = new Uint8Array([0, 0, 255, 255, 0, 0, 0, 255]);
    const frames = [red, red, green, blue, blue, red];
    const options = { frames, duration: 0.3 };
    const expected = await convertXVideoToGif(new Blob(["fallback"]), createGifVideoMock(options).windowRef);
    const env = workerEnvironment({ reverseFirstPair: true });
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const mock = createGifVideoMock(options);
    Object.assign(mock.windowRef, { Worker: env.windowRef.Worker, navigator: env.windowRef.navigator });
    const originalURL = mock.windowRef.URL;
    mock.windowRef.URL = {
        createObjectURL: (blob: Blob) => blob.type === "text/javascript"
            ? env.windowRef.URL.createObjectURL(blob) : originalURL.createObjectURL(blob),
        revokeObjectURL: (url: string) => url.startsWith("blob:worker-")
            ? env.windowRef.URL.revokeObjectURL(url) : originalURL.revokeObjectURL(url)
    } as unknown as typeof URL;
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["workers"]), mock.windowRef);
    const bytes = new Uint8Array(await gif.arrayBuffer());
    assert.deepEqual(bytes, new Uint8Array(await expected.arrayBuffer()));
    const reader = new GifReader(bytes);
    assert.equal(reader.numFrames(), 4);
    assert.deepEqual([0, 1, 2, 3].map((i) => reader.frameInfo(i).delay), [10, 5, 10, 5]);
    const composed = new Uint8Array(red.length);
    for (const [i, expectedPixels] of [red, green, blue, red].entries()) {
        reader.decodeAndBlitFrameRGBA(i, composed);
        assert.deepEqual(composed, expectedPixels);
    }
    assert.ok(env.replies.indexOf(1) < env.replies.indexOf(0));
    assert.equal(env.workers.length, 2);
    assert.ok([...env.commands.values()].includes("compare"));
    assert.ok([...env.commands.values()].includes("encode"));
    assert.equal(env.terminations.length, 2);
    assert.equal(env.revoked.length, 1);
    assert.deepEqual(mock.revokedUrls, ["blob:gif-source"]);
});

test("concurrent users share at most two workers, transfer ownership, and release the pool", async (t) => {
    const env = workerEnvironment();
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const first = acquireGifWorkers(env.windowRef, workerSource) as AcquiredGifWorkers;
    const second = acquireGifWorkers(env.windowRef, workerSource) as AcquiredGifWorkers;
    const pixels = new Uint8ClampedArray([255, 0, 0, 255]);
    const backup = pixels.slice();
    const jobs = [first.process(pixels, backup)];
    assert.equal(pixels.byteLength, 0);
    assert.equal(backup.byteLength, 4);
    for (let i = 0; i < 4; i++) jobs.push(second.process(backup.slice(), backup));
    const frames = await Promise.all(jobs);
    assert.equal(env.workers.length, 2);
    frames.forEach(({ index, palette }) => assert.deepEqual(palette[index[0]], [255, 0, 0]));
    first.release();
    assert.equal(env.terminations.length, 0);
    second.release();
    assert.equal(env.terminations.length, 2);
});

test("decoder failure with a frame in flight releases workers and the video source", async (t) => {
    const env = workerEnvironment();
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const mock = createGifVideoMock({ failOn: "seek" });
    Object.assign(mock.windowRef, env.windowRef);
    await assert.rejects(context.gifTest.convertXVideoToGif(new Blob(["broken"]), mock.windowRef), /无法解码/);
    assert.equal(env.workers.length, 2);
    assert.equal(env.terminations.length, 2);
    assert.deepEqual(env.revoked, ["blob:worker-2", "blob:worker-1"]);
    assert.equal(mock.cleanup.paused, true);
    assert.equal(mock.cleanup.sourceRemoved, true);
});

test("worker failure after transfer falls back without losing pixels or leaving resources", async (t) => {
    const env = workerEnvironment({ fail: "runtime" });
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const pool = acquireGifWorkers(env.windowRef, workerSource) as AcquiredGifWorkers;
    const pixels = new Uint8ClampedArray([0, 255, 0, 255]);
    const jobs = Array.from({ length: 4 }, () => pool.process(pixels.slice(), pixels));
    for (const { index, palette } of await Promise.all(jobs)) {
        assert.deepEqual(palette[index[0]], [0, 255, 0]);
    }
    pool.release();
    assert.ok(env.terminations.length >= 2);
    assert.equal(env.revoked.length, 1);
});

test("low-core devices use one worker and blocked or absent workers retain fallback", async (t) => {
    const env = workerEnvironment({ cores: 2 });
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const pool = acquireGifWorkers(env.windowRef, workerSource) as AcquiredGifWorkers;
    const pixels = new Uint8ClampedArray([0, 0, 255, 255]);
    const { index, palette } = await pool.process(pixels.slice(), pixels);
    assert.deepEqual(palette[index[0]], [0, 0, 255]);
    assert.equal(env.workers.length, 1);
    pool.release();
    const blocked = workerEnvironment({ fail: "constructor" });
    assert.equal(acquireGifWorkers(blocked.windowRef, workerSource), null);
    assert.equal(blocked.revoked.length, 1);
    assert.equal(acquireGifWorkers({} as GifWindowLike, workerSource), null);
});

test("stalled workers time out and recover transferred pixels", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let terminated = 0;
    const windowRef = {
        navigator: { hardwareConcurrency: 2 },
        URL: { createObjectURL: () => "blob:stalled", revokeObjectURL() {} },
        Worker: class {
            postMessage(data: unknown, transfer: Transferable[]) { structuredClone(data, { transfer }); }
            terminate() { terminated++; }
        }
    } as unknown as GifWindowLike;
    const pool = acquireGifWorkers(windowRef, workerSource) as AcquiredGifWorkers;
    const pixels = new Uint8ClampedArray([255, 0, 0, 255]);
    const result = pool.process(pixels.slice(), pixels);
    t.mock.timers.tick(15000);
    const { index, palette } = await result;
    assert.deepEqual(palette[index[0]], [255, 0, 0]);
    assert.equal(terminated, 1);
    pool.release();
});

test("independent encoded chunks retain canvas coordinates and queued frame timing", async (t) => {
    const env = workerEnvironment();
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const pool = acquireGifWorkers(env.windowRef, workerSource) as AcquiredGifWorkers;
    const palette: GifColor[] = [[255, 0, 0], [0, 255, 0]];
    const first = { index: new Uint8Array([0, 0]), palette, width: 2, height: 1, left: 0, top: 0, transparentIndex: -1, delay: 50 };
    const second = { ...first, index: new Uint8Array([1]), width: 1, left: 1, delay: 60 };
    const last = { ...second, index: new Uint8Array([0]), delay: 70 };
    const jobs = [pool.encode(first, true), pool.encode(second, false), pool.encode(last, false)];
    last.delay = 10;
    const chunks = await Promise.all(jobs);
    // gifenc 的字节缓冲均为普通 ArrayBuffer，收窄元素类型以满足 BlobPart（与 src/x-gif.ts 同法）。
    const gif = new Blob([...chunks.map((chunk) => chunk.bytes as Uint8Array<ArrayBuffer>), new Uint8Array([0x3b])]);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.width, 2);
    assert.equal(reader.height, 1);
    assert.equal(reader.loopCount(), 0);
    assert.deepEqual([0, 1, 2].map((i) => reader.frameInfo(i).delay), [5, 6, 7]);
    const pixels = new Uint8Array(8);
    for (let i = 0; i < 3; i++) {
        reader.decodeAndBlitFrameRGBA(i, pixels);
        assert.deepEqual([...pixels], i === 1 ? [255, 0, 0, 255, 0, 255, 0, 255] : [255, 0, 0, 255, 255, 0, 0, 255]);
    }
    pool.release();
});

test("an encoding worker failure preserves GIF pixels and timing through fallback", async (t) => {
    const env = workerEnvironment({ fail: "encode" });
    t.after(async () => { env.workers.forEach((worker) => worker.terminate()); await Promise.all(env.terminations); });
    const mock = createGifVideoMock({ duration: 0.12 });
    Object.assign(mock.windowRef, env.windowRef);
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["fallback"]), mock.windowRef);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.numFrames(), 2);
    assert.deepEqual([0, 1].map((i) => reader.frameInfo(i).delay), [5, 7]);
    const pixels = new Uint8Array(8);
    reader.decodeAndBlitFrameRGBA(0, pixels);
    assert.deepEqual([...pixels], [255, 0, 0, 255, 0, 0, 0, 255]);
    reader.decodeAndBlitFrameRGBA(1, pixels);
    assert.deepEqual([...pixels], [0, 0, 0, 255, 0, 255, 0, 255]);
    assert.equal(env.terminations.length, 2);
    assert.equal(mock.cleanup.sourceRemoved, true);
});

test("blank bitmap captures retry at the same timestamp without dropping true black or dark frames", async () => {
    const red = new Uint8Array([255, 0, 0, 255]);
    const green = new Uint8Array([0, 255, 0, 255]);
    const black = new Uint8Array([0, 0, 0, 255]);
    const dark = new Uint8Array([0, 0, 1, 255]);
    const frames = [red, green, black, dark];
    const captures = [new Uint8Array(4), black, black, dark];
    const mock = createGifVideoMock({ width: 1, duration: 0.19, frames });
    Object.assign(mock.windowRef, {
        OffscreenCanvas: class {},
        createImageBitmap: async () => ({ close() {} }),
        Worker: class {
            onmessage!: (event: { data: unknown }) => void;
            postMessage(job: GifJobData & { id: number }) {
                const result = job.command === "capture"
                    ? { pixels: new Uint8ClampedArray(captures.shift()!) } : runGifJob(job);
                queueMicrotask(() => this.onmessage({ data: { id: job.id, ...result } }));
            }
            terminate() {}
        }
    });
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["blank-capture"]), mock.windowRef);
    assert.deepEqual(mock.seeks, [0.05, 0.1, 0.15]);
    assert.deepEqual(mock.clearedTimes, [0, 0.05, 0.1]);
    assert.deepEqual(mock.drawnTimes, mock.clearedTimes);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.numFrames(), frames.length);
    const pixels = new Uint8Array(4);
    for (const [i, expected] of frames.entries()) {
        reader.decodeAndBlitFrameRGBA(i, pixels);
        assert.deepEqual(pixels, expected);
        assert.equal(reader.frameInfo(i).delay, i === 3 ? 4 : 5);
    }
});

test("failed bitmap capture recovers from the held video frame and closes the bitmap", async () => {
    const mock = createGifVideoMock({ duration: 0.12 });
    let closed = 0;
    let terminated = 0;
    Object.assign(mock.windowRef, {
        navigator: { hardwareConcurrency: 2 },
        OffscreenCanvas: class {},
        createImageBitmap: async () => ({ close() { closed++; } }),
        Worker: class {
            onerror: ((event: { preventDefault(): void }) => void) | null = null;
            postMessage() { queueMicrotask(() => this.onerror!({ preventDefault() {} })); }
            terminate() { terminated++; }
        }
    });
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["capture-fallback"]), mock.windowRef);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.deepEqual([0, 1].map((i) => reader.frameInfo(i).delay), [5, 7]);
    const pixels = new Uint8Array(8);
    reader.decodeAndBlitFrameRGBA(0, pixels);
    assert.deepEqual([...pixels], [255, 0, 0, 255, 0, 0, 0, 255]);
    reader.decodeAndBlitFrameRGBA(1, pixels);
    assert.deepEqual([...pixels], [0, 0, 0, 255, 0, 255, 0, 255]);
    assert.equal(closed, 1);
    assert.equal(terminated, 1);
    assert.equal(mock.cleanup.sourceRemoved, true);
});

function createSuspendedStartupMock(duration: number, frames: Uint8Array[]) {
    const mock = createGifVideoMock({ width: 1, height: 1, duration, frames });
    const blank = new Uint8ClampedArray(4);
    let woken = false;
    let bitmapErrors = 0;
    const origDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mock.video), "currentTime")!;
    Object.defineProperty(mock.video, "currentTime", {
        get() { return origDesc.get!.call(this); },
        set(value: number) {
            if (value > 0) woken = true;
            origDesc.set!.call(this, value);
        }
    });
    const origCreateElement = mock.windowRef.document.createElement;
    mock.windowRef.document.createElement = ((tag: string) => {
        const el = origCreateElement.call(mock.windowRef.document, tag);
        if (tag === "canvas") {
            const canvas = el as unknown as {
                getContext: (...args: unknown[]) => {
                    getImageData: (...idArgs: unknown[]) => { data: Uint8ClampedArray };
                };
            };
            const origGetContext = canvas.getContext;
            canvas.getContext = function (...args: unknown[]) {
                const ctx = origGetContext.apply(this, args);
                const origGetImageData = ctx.getImageData;
                ctx.getImageData = function (...idArgs: unknown[]) {
                    return woken ? origGetImageData.apply(this, idArgs) : { data: blank.slice() };
                };
                return ctx;
            };
        }
        return el;
    }) as typeof mock.windowRef.document.createElement;
    const currentPixels = () => woken
        ? new Uint8ClampedArray(frames[Math.min(Math.round(mock.video.currentTime / 0.05), frames.length - 1)])
        : blank.slice();
    Object.assign(mock.windowRef, {
        OffscreenCanvas: class {},
        createImageBitmap: async () => {
            if (!woken) {
                bitmapErrors++;
                throw new DOMException("The source image could not be decoded.", "InvalidStateError");
            }
            return { close() {} };
        },
        Worker: class {
            onmessage!: (event: { data: unknown }) => void;
            postMessage(job: GifJobData & { id: number }) {
                const result = job.command === "capture" ? { pixels: currentPixels() } : runGifJob(job);
                queueMicrotask(() => this.onmessage({ data: { id: job.id, ...result } }));
            }
            terminate() {}
        }
    });
    return { mock, get bitmapErrors() { return bitmapErrors; } };
}

test("suspended metadata startup wakes frame 0 without black flicker on multi-frame video", async () => {
    const red = new Uint8Array([255, 0, 0, 255]);
    const green = new Uint8Array([0, 255, 0, 255]);
    const blue = new Uint8Array([0, 0, 255, 255]);
    const env = createSuspendedStartupMock(0.3, [red, green, blue]);
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["cellular-multi"]), env.mock.windowRef);
    assert.deepEqual(env.mock.seeks.slice(0, 3), [0.05, 0, 0.05]);
    assert.equal(env.bitmapErrors, 1);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.numFrames(), 3);
    assert.deepEqual([0, 1, 2].map((i) => reader.frameInfo(i).delay), [5, 5, 20]);
    const pixels = new Uint8Array(4);
    for (const [i, expected] of [red, green, blue].entries()) {
        reader.decodeAndBlitFrameRGBA(i, pixels);
        assert.deepEqual(pixels, expected);
    }
});

test("suspended metadata startup preserves a genuine black first frame without leaking wake frame", async () => {
    const black = new Uint8Array([0, 0, 0, 255]);
    const red = new Uint8Array([255, 0, 0, 255]);
    const env = createSuspendedStartupMock(0.1, [black, red]);
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["cellular-black-first"]), env.mock.windowRef);
    assert.deepEqual(env.mock.seeks, [0.05, 0, 0.05]);
    assert.equal(env.bitmapErrors, 1);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.numFrames(), 2);
    assert.deepEqual([0, 1].map((i) => reader.frameInfo(i).delay), [5, 5]);
    const pixels = new Uint8Array(4);
    reader.decodeAndBlitFrameRGBA(0, pixels);
    assert.deepEqual(pixels, black);
    reader.decodeAndBlitFrameRGBA(1, pixels);
    assert.deepEqual(pixels, red);
});

test("suspended metadata startup wakes an ultra-short single-frame video using half duration", async () => {
    const red = new Uint8Array([255, 0, 0, 255]);
    const env = createSuspendedStartupMock(0.04, [red]);
    const gif = await context.gifTest.convertXVideoToGif(new Blob(["cellular-short"]), env.mock.windowRef);
    assert.deepEqual(env.mock.seeks, [0.02, 0]);
    assert.equal(env.bitmapErrors, 1);
    const reader = new GifReader(new Uint8Array(await gif.arrayBuffer()));
    assert.equal(reader.numFrames(), 1);
    assert.equal(reader.frameInfo(0).delay, 4);
    const pixels = new Uint8Array(4);
    reader.decodeAndBlitFrameRGBA(0, pixels);
    assert.deepEqual(pixels, red);
});
