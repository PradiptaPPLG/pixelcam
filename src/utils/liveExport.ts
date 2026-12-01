/* ============================================================
   PIXELCAM — Live Booth Exporter
   Composites multi-slot 3s clips into any Template or Theme Strip
   and exports as animated GIF (via gifenc) or Video (MP4 / WebM).
   ============================================================ */

import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import type { TemplatePreset } from "@/data/templatesData";
import type { StripCustomization, ThemePreset } from "@/utils/theme";
import type { StickerPlacement } from "@/utils/sticker";
import { LIVE_FPS, LIVE_FRAME_INTERVAL_MS } from "@/utils/liveBooth";

export interface LiveExportOptions {
  liveClips: Blob[][];
  fallbackPhotos: string[];
  template: TemplatePreset | null;
  theme: ThemePreset;
  customization: StripCustomization;
  filterCss: string;
  placements?: StickerPlacement[];
  outputWidth?: number;
  onProgress?: (pct: number) => void;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src.slice(0, 64)}`));
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  filterCss: string,
): void {
  if (!srcW || !srcH || !w || !h) return;
  const scale = Math.max(w / srcW, h / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = x + (w - drawW) / 2;
  const drawY = y + (h - drawH) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.filter = filterCss && filterCss !== "none" ? filterCss : "none";
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function drawStickers(
  ctx: CanvasRenderingContext2D,
  stickers: { placement: StickerPlacement; img: HTMLImageElement }[],
  canvasW: number,
  canvasH: number,
  scaleFactor: number,
): void {
  if (stickers.length === 0) return;
  const baseSize = 100 * scaleFactor;
  for (const { placement: p, img } of stickers) {
    ctx.save();
    ctx.translate(canvasW / 2 + p.x * scaleFactor, canvasH / 2 + p.y * scaleFactor);
    ctx.rotate((p.rotation * Math.PI) / 180);
    ctx.scale(p.scale, p.scale);
    ctx.drawImage(img, -baseSize / 2, -baseSize / 2, baseSize, baseSize);
    ctx.restore();
  }
}

interface PreparedAssets {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  slotBitmaps: ImageBitmap[][];
  fallbackImages: HTMLImageElement[];
  overlayImg: HTMLImageElement | null;
  stickers: { placement: StickerPlacement; img: HTMLImageElement }[];
  maxFrames: number;
  scaleFactor: number;
}

async function prepareAssets(options: LiveExportOptions): Promise<PreparedAssets> {
  const outputWidth = options.outputWidth ?? 480;
  const scaleFactor = outputWidth / 320;

  const slotBitmaps = await Promise.all(
    options.liveClips.map(async (clip) => {
      if (!clip || clip.length === 0) return [];
      return Promise.all(clip.map((blob) => createImageBitmap(blob)));
    }),
  );

  const fallbackImages = await Promise.all(
    options.fallbackPhotos.map((src) => loadImage(src).catch(() => null)),
  ).then((imgs) => imgs.filter((img): img is HTMLImageElement => img !== null));

  const overlayImg = options.template
    ? await loadImage(options.template.overlaySrc)
    : null;

  const placements = options.placements ?? [];
  const stickers = (
    await Promise.all(
      placements.map(async (placement) => {
        try {
          const img = await loadImage(placement.url);
          return { placement, img };
        } catch {
          return null;
        }
      }),
    )
  ).filter((item): item is { placement: StickerPlacement; img: HTMLImageElement } => item !== null);

  const maxFrames = Math.max(
    1,
    ...slotBitmaps.map((frames) => frames.length),
  );

  const toEven = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  const canvas = document.createElement("canvas");
  canvas.width = toEven(outputWidth);

  if (options.template) {
    canvas.height = toEven(Math.round(canvas.width / options.template.aspectRatio));
  } else {
    const { style } = options.theme;
    const { title, footerText, showDate, showLogo } = options.customization;
    const pad = style.padding * scaleFactor;
    const contentW = canvas.width - pad * 2;
    const imgW = contentW - style.photoBorderWidth * 2 * scaleFactor;
    const imgH = Math.round(imgW * (3 / 4));
    const slotH = imgH + style.photoBorderWidth * 2 * scaleFactor;
    const count = Math.max(options.liveClips.length, options.fallbackPhotos.length, 1);
    const titleH = title.trim() ? 30 * scaleFactor : 0;
    const footerItems =
      (showDate ? 18 : 0) +
      (footerText.trim() ? 20 : 0) +
      (showLogo ? 24 : 0);
    const footerH = footerItems > 0 ? (16 + footerItems) * scaleFactor : 0;
    const gaps = Math.max(0, count - 1) * style.gap * scaleFactor;
    canvas.height = toEven(Math.round(pad * 2 + titleH + count * slotH + gaps + footerH));
  }

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  return {
    canvas,
    ctx,
    slotBitmaps,
    fallbackImages,
    overlayImg,
    stickers,
    maxFrames,
    scaleFactor,
  };
}

function drawStripFrame(
  assets: PreparedAssets,
  options: LiveExportOptions,
  tick: number,
): void {
  const { canvas, ctx, slotBitmaps, fallbackImages, overlayImg, stickers, scaleFactor } = assets;
  const { template, theme, customization, filterCss } = options;
  const W = canvas.width;
  const H = canvas.height;

  ctx.clearRect(0, 0, W, H);

  if (template) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, W, H);

    template.slots.forEach((slot, i) => {
      const sx = (slot.xPct / 100) * W;
      const sy = (slot.yPct / 100) * H;
      const sw = (slot.widthPct / 100) * W;
      const sh = (slot.heightPct / 100) * H;

      const frames = slotBitmaps[i];
      if (frames && frames.length > 0) {
        const bmp = frames[tick % frames.length];
        drawCoverImage(ctx, bmp, bmp.width, bmp.height, sx, sy, sw, sh, filterCss);
      } else if (fallbackImages[i]) {
        const img = fallbackImages[i];
        drawCoverImage(
          ctx,
          img,
          img.naturalWidth,
          img.naturalHeight,
          sx,
          sy,
          sw,
          sh,
          filterCss,
        );
      }
    });

    if (overlayImg) {
      ctx.drawImage(overlayImg, 0, 0, W, H);
    }
    drawStickers(ctx, stickers, W, H, scaleFactor);
    return;
  }

  // Standard Theme Strip
  const { style } = theme;
  ctx.fillStyle = style.paper;
  ctx.fillRect(0, 0, W, H);

  const pad = style.padding * scaleFactor;
  let cursorY = pad;

  if (customization.title.trim()) {
    ctx.fillStyle = style.topLabel;
    ctx.font = `600 ${Math.round(15 * scaleFactor)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(
      style.mono ? customization.title.toUpperCase() : customization.title,
      W / 2,
      cursorY,
    );
    cursorY += 30 * scaleFactor;
  }

  const borderW = style.photoBorderWidth * scaleFactor;
  const contentW = W - pad * 2;
  const imgW = contentW - borderW * 2;
  const imgH = Math.round(imgW * (3 / 4));
  const count = Math.max(slotBitmaps.length, fallbackImages.length);

  for (let i = 0; i < count; i++) {
    if (borderW > 0) {
      ctx.fillStyle = style.photoBorder;
      ctx.fillRect(pad, cursorY, contentW, imgH + borderW * 2);
    }
    const frames = slotBitmaps[i];
    if (frames && frames.length > 0) {
      const bmp = frames[tick % frames.length];
      drawCoverImage(
        ctx,
        bmp,
        bmp.width,
        bmp.height,
        pad + borderW,
        cursorY + borderW,
        imgW,
        imgH,
        filterCss,
      );
    } else if (fallbackImages[i]) {
      const img = fallbackImages[i];
      drawCoverImage(
        ctx,
        img,
        img.naturalWidth,
        img.naturalHeight,
        pad + borderW,
        cursorY + borderW,
        imgW,
        imgH,
        filterCss,
      );
    }
    cursorY += imgH + borderW * 2 + style.gap * scaleFactor;
  }

  cursorY += 10 * scaleFactor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  if (customization.showDate) {
    const dateLabel = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).toUpperCase();
    ctx.fillStyle = style.accent;
    ctx.font = `600 ${Math.round(11 * scaleFactor)}px monospace`;
    ctx.fillText(dateLabel, W / 2, cursorY);
    cursorY += 18 * scaleFactor;
  }

  if (customization.footerText.trim()) {
    ctx.fillStyle = style.bottomLabel;
    ctx.font = `500 ${Math.round(12 * scaleFactor)}px sans-serif`;
    ctx.fillText(customization.footerText, W / 2, cursorY);
    cursorY += 20 * scaleFactor;
  }

  if (customization.showLogo) {
    ctx.fillStyle = style.bottomLabel;
    ctx.font = `600 ${Math.round(12 * scaleFactor)}px sans-serif`;
    ctx.fillText("PixelCam", W / 2, cursorY);
  }

  drawStickers(ctx, stickers, W, H, scaleFactor);
}

function cleanupAssets(assets: PreparedAssets): void {
  for (const frames of assets.slotBitmaps) {
    for (const bmp of frames) {
      bmp.close();
    }
  }
}

export async function exportLiveStripAsGif(
  options: LiveExportOptions,
): Promise<Blob> {
  const assets = await prepareAssets({ ...options, outputWidth: options.outputWidth ?? 420 });
  try {
    const gif = GIFEncoder();
    const { canvas, ctx, maxFrames } = assets;

    for (let tick = 0; tick < maxFrames; tick++) {
      drawStripFrame(assets, options, tick);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const palette = quantize(data, 256, { format: "rgb565" });
      const index = applyPalette(data, palette, "rgb565");
      gif.writeFrame(index, width, height, { palette, delay: LIVE_FRAME_INTERVAL_MS });
      options.onProgress?.(Math.round(((tick + 1) / maxFrames) * 100));
      // Yield occasionally so UI stays responsive.
      if (tick % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    gif.finish();
    const bytes = new Uint8Array(gif.bytes());
    return new Blob([bytes], { type: "image/gif" });
  } finally {
    cleanupAssets(assets);
  }
}

function pickSupportedVideoMime(): { mimeType: string; extension: "mp4" | "webm" } {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "video/webm", extension: "webm" };
  }
  const candidates: { mimeType: string; extension: "mp4" | "webm" }[] = [
    { mimeType: "video/mp4;codecs=avc1.42E01E", extension: "mp4" },
    { mimeType: "video/mp4", extension: "mp4" },
    { mimeType: "video/webm;codecs=vp9", extension: "webm" },
    { mimeType: "video/webm;codecs=vp8", extension: "webm" },
    { mimeType: "video/webm", extension: "webm" },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: "video/webm", extension: "webm" };
}

async function pickSupportedH264Config(
  width: number,
  height: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined") return null;
  const codecs = [
    "avc1.64002a", // High L4.2 (supports 1080p+)
    "avc1.4d002a", // Main L4.2
    "avc1.42002a", // Baseline L4.2
    "avc1.640028", // High L4.0
    "avc1.4d0028", // Main L4.0
    "avc1.42001f", // Baseline L3.1
    "avc1.4d001f", // Main L3.1
    "avc1.42E01E",
  ];
  for (const codec of codecs) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: 8_000_000,
      framerate: LIVE_FPS,
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return config;
    } catch {
      // Try next codec profile.
    }
  }
  return null;
}

export async function exportLiveStripAsVideo(
  options: LiveExportOptions,
): Promise<{ blob: Blob; extension: "mp4" | "webm" }> {
  const assets = await prepareAssets({ ...options, outputWidth: options.outputWidth ?? 1080 });
  const { canvas, maxFrames } = assets;
  const totalTicks = maxFrames; // 3 seconds (no replay loop)

  // Prefer WebCodecs H.264 + mp4-muxer so WhatsApp/mobile/desktop all accept the .mp4.
  const h264Config = await pickSupportedH264Config(canvas.width, canvas.height);
  if (h264Config && typeof VideoFrame !== "undefined") {
    try {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: "avc",
          width: canvas.width,
          height: canvas.height,
        },
        fastStart: "in-memory",
      });

      let encoderError: unknown = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encoderError = err;
        },
      });
      encoder.configure(h264Config);

      const frameDurationUs = Math.round(1_000_000 / LIVE_FPS);
      for (let tick = 0; tick < totalTicks; tick++) {
        if (encoderError) throw encoderError;
        drawStripFrame(assets, options, tick);
        const frame = new VideoFrame(canvas, {
          timestamp: tick * frameDurationUs,
          duration: frameDurationUs,
        });
        encoder.encode(frame, { keyFrame: tick % LIVE_FPS === 0 });
        frame.close();
        options.onProgress?.(Math.round(((tick + 1) / totalTicks) * 100));
        if (tick % 4 === 0) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      await encoder.flush();
      encoder.close();
      if (encoderError) throw encoderError;
      muxer.finalize();
      cleanupAssets(assets);

      return {
        blob: new Blob([target.buffer], { type: "video/mp4" }),
        extension: "mp4",
      };
    } catch (err) {
      console.warn("WebCodecs MP4 failed, falling back to MediaRecorder:", err);
    }
  }

  // Fallback to MediaRecorder if WebCodecs H.264 is unavailable.
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    cleanupAssets(assets);
    throw new Error("Video recording is not supported in this browser.");
  }

  const { mimeType, extension } = pickSupportedVideoMime();
  const stream = canvas.captureStream(LIVE_FPS);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 8_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  try {
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      recorder.onerror = () => reject(new Error("MediaRecorder failed"));
    });

    drawStripFrame(assets, options, 0);
    recorder.start();

    for (let tick = 1; tick < totalTicks; tick++) {
      await new Promise((r) => setTimeout(r, LIVE_FRAME_INTERVAL_MS));
      drawStripFrame(assets, options, tick);
      options.onProgress?.(Math.round(((tick + 1) / totalTicks) * 100));
    }

    await new Promise((r) => setTimeout(r, LIVE_FRAME_INTERVAL_MS));
    recorder.stop();
    const blob = await done;
    return { blob, extension };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    cleanupAssets(assets);
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
