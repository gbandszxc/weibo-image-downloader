import { getChangedFrame, encodeGifFrame } from "./x-gif-frame.ts";
import type { GifFrame } from "./x-gif-frame.ts";
import { prepareGifFrame } from "./x-gif-worker.ts";
import type { GifPrepareResult } from "./x-gif-worker.ts";
import { acquireGifWorkers, yieldForGifUi } from "./x-gif-workers.ts";
import type { AcquiredGifWorkers, GifWindowLike } from "./x-gif-workers.ts";

/** esbuild 插件（scripts/gif-worker.mjs）在打包时把该占位符替换为内联 Worker 源码字符串。 */
declare const __X_GIF_WORKER_SOURCE__: string | undefined;

const workerSource = typeof __X_GIF_WORKER_SOURCE__ === "string" ? __X_GIF_WORKER_SOURCE__ : "";

interface QueuedGifFrame {
    result: Promise<GifPrepareResult>;
    delay: number;
}

function hasOpaquePixel(pixels: ImageData["data"]): boolean {
    for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i]) return true;
    }
    return false;
}

function hasVisibleColor(pixels: ImageData["data"]): boolean {
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] && (pixels[i] || pixels[i + 1] || pixels[i + 2])) return true;
    }
    return false;
}

function waitForVideo(video: HTMLVideoElement, eventName: string, action: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error("视频解码超时")), 30000);
        function finish(error?: unknown): void {
            clearTimeout(timer);
            video.removeEventListener(eventName, onReady);
            video.removeEventListener("error", onError);
            if (error) {
                reject(error);
            } else {
                resolve();
            }
        }
        function onReady(): void {
            finish();
        }
        function onError(): void {
            finish(new Error("浏览器无法解码此 GIF 视频源"));
        }
        video.addEventListener(eventName, onReady);
        video.addEventListener("error", onError);
        try {
            action();
        } catch (error) {
            finish(error);
        }
    });
}

export async function convertXVideoToGif(blob: Blob, windowRef: GifWindowLike): Promise<Blob> {
    const video = windowRef.document.createElement("video");
    const sourceUrl = windowRef.URL.createObjectURL(blob);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    let workers: AcquiredGifWorkers | null = null;

    try {
        await waitForVideo(video, "loadeddata", () => {
            video.src = sourceUrl;
            video.load();
        });
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!Number.isFinite(video.duration) || video.duration <= 0 ||
            !width || !height || width > 65535 || height > 65535) {
            throw new Error("GIF 视频源的时长或尺寸无效");
        }

        const canvas = windowRef.document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
            throw new Error("浏览器不支持 Canvas 2D");
        }

        // 逐帧立即包成 Blob：帧字节即刻脱离 gifenc 内部含增长余量的缓冲，避免全部帧
        // 攒到最后一次性拼接时出现约两倍 GIF 体积的峰值内存；输出字节不变。
        const encodedParts: Blob[] = [];
        const encoding: Promise<{ bytes: Uint8Array }>[] = [];
        let firstFrame = true;
        // shortcut: 按 20 FPS 采样，若需要保留更高帧率则改用逐帧解码。
        const frameDelay = 50;
        const durationMs = Math.max(10, Math.round(video.duration * 100) * 10);
        const frameCount = Math.ceil(durationMs / frameDelay);
        workers = acquireGifWorkers(windowRef, workerSource);
        const captureInWorker = workers && typeof windowRef.createImageBitmap === "function" &&
            typeof windowRef.OffscreenCanvas === "function";
        const queuedFrames: QueuedGifFrame[] = [];
        let previousRaw: Uint32Array | null = null;
        let previousPixels: Uint32Array | null = null;
        let pendingFrame: (GifFrame & { delay: number }) | null = null;

        async function writeFrame(frame: GifFrame & { delay: number }): Promise<void> {
            if (!workers) await yieldForGifUi(windowRef);
            const result = workers ? workers.encode(frame, firstFrame) : Promise.resolve({ bytes: encodeGifFrame(frame, firstFrame) });
            firstFrame = false;
            result.catch(() => {});
            encoding.push(result);
            if (encoding.length > 2) encodedParts.push(new Blob([(await encoding.shift()!).bytes as BlobPart], { type: "image/gif" }));
        }

        async function consumeFrame(): Promise<void> {
            const { result, delay } = queuedFrames.shift()!;
            const { index, palette } = await result;
            if (!workers) await yieldForGifUi(windowRef);
            const changed = workers
                ? await workers.compare(index, palette, width, height, previousPixels)
                : getChangedFrame(index, palette, width, height, previousPixels);
            previousPixels = changed.pixels;
            if (changed.frame) {
                if (pendingFrame) await writeFrame(pendingFrame);
                pendingFrame = { ...changed.frame, delay: 0 };
            }
            let remaining = delay;
            // GIF 延迟字段为 16 位，长时间静止时拆分，避免溢出加速播放。
            while (pendingFrame!.delay + remaining > 655350) {
                remaining -= 655350 - pendingFrame!.delay;
                pendingFrame!.delay = 655350;
                await writeFrame(pendingFrame!);
                pendingFrame!.delay = 0;
            }
            pendingFrame!.delay += remaining;
        }

        for (let frame = 0; frame < frameCount; frame++) {
            const time = frame * frameDelay / 1000;
            if (video.currentTime !== time) {
                await waitForVideo(video, "seeked", () => {
                    video.currentTime = time;
                });
            }
            const readFrame = () => {
                context.drawImage(video, 0, 0, width, height);
                return context.getImageData(0, 0, width, height).data;
            };
            let data: ImageData["data"];
            if (captureInWorker) {
                ({ pixels: data } = await workers!.capture(video, width, height, readFrame));
            } else {
                // 大帧绘制与像素读取分开执行，让浏览器先处理输入和页面绘制。
                await yieldForGifUi(windowRef);
                context.drawImage(video, 0, 0, width, height);
                await yieldForGifUi(windowRef);
                data = context.getImageData(0, 0, width, height).data;
            }
            if (!hasVisibleColor(data)) {
                const retryRead = () => {
                    context.clearRect(0, 0, width, height);
                    return readFrame();
                };
                // WebView 在 seeked 后可能暂时读出空帧，离屏暂停的视频不保证再触发视频帧回调。
                await new Promise((resolve) => setTimeout(resolve, 16));
                let retry = retryRead();
                if (!hasVisibleColor(retry) && frame === 0) {
                    // 蜂窝网络下 Chromium 会把 preload="auto" 降级为 metadata，离屏视频挂起启动后
                    // 仍会触发 loadeddata 但尚未解码首帧；需先做非零 seek 再回到 0 唤醒解码管线。
                    const wakeTime = Math.min(frameDelay / 1000, video.duration / 2);
                    if (wakeTime > 0) {
                        await waitForVideo(video, "seeked", () => {
                            video.currentTime = wakeTime;
                        });
                        if (video.currentTime !== 0) {
                            await waitForVideo(video, "seeked", () => {
                                video.currentTime = 0;
                            });
                        }
                        retry = retryRead();
                        for (let attempt = 0; !hasVisibleColor(retry) && attempt < (hasOpaquePixel(retry) ? 1 : 4); attempt++) {
                            await new Promise((resolve) => setTimeout(resolve, 16));
                            retry = retryRead();
                        }
                    }
                } else {
                    for (let attempt = 0; !hasVisibleColor(retry) && !hasOpaquePixel(retry) && attempt < 3; attempt++) {
                        await new Promise((resolve) => setTimeout(resolve, 16));
                        retry = retryRead();
                    }
                }
                if (hasVisibleColor(retry) || (!hasOpaquePixel(data) && hasOpaquePixel(retry))) {
                    data = retry;
                }
            }
            const delay = Math.min(frameDelay, durationMs - frame * frameDelay);
            const raw = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
            let identical = !!previousRaw;
            if (identical) {
                for (let i = 0; i < raw.length; i++) {
                    if (raw[i] !== previousRaw![i]) { identical = false; break; }
                }
            }
            if (identical) {
                queuedFrames[queuedFrames.length - 1].delay += delay;
                continue;
            }

            // 转移像素缓冲区前保留一份，用于重复帧比较和 Worker 失败回退。
            const backup = workers ? data.slice() : data;
            previousRaw = new Uint32Array(backup.buffer, backup.byteOffset, backup.byteLength / 4);
            if (!workers) await yieldForGifUi(windowRef);
            const result = workers ? workers.process(data, backup) : Promise.resolve(prepareGifFrame(data));
            result.catch(() => {}); // 后续按序 await；解码中途失败时也不产生未处理拒绝。
            queuedFrames.push({ result, delay });
            // 保留最新帧累加重复帧时长，最多三个在途帧，避免缓存整段视频。
            if (queuedFrames.length > (workers ? 2 : 1)) {
                await consumeFrame();
            }
        }
        while (queuedFrames.length) await consumeFrame();
        await writeFrame(pendingFrame!);
        while (encoding.length) encodedParts.push(new Blob([(await encoding.shift()!).bytes as BlobPart], { type: "image/gif" }));
        return new Blob([...encodedParts, new Uint8Array([0x3b])], { type: "image/gif" });
    } finally {
        workers?.release();
        video.pause();
        video.removeAttribute("src");
        video.load();
        windowRef.URL.revokeObjectURL(sourceUrl);
    }
}
