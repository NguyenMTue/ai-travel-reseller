import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
// @ts-ignore - node-edge-tts does not have type declaration
import { EdgeTTS } from "node-edge-tts";
import {
  buildDynamicSubtitleChunks,
  normalizeTextForTts,
  normalizeVietnameseProductDiacritics,
  resolveCampaignCtaKeyword,
  stripBannedInternalJargon,
} from "./ugc-script-generator.ts";
import { renderEndCardHtmlTemplate } from "./end-card-template.ts";
import { sanitizeEndCardWithDatabaseTruth } from "./quality-control-validator.ts";

export interface TextOverlayConfig {
  hookText?: string;
  priceBadgeText?: string;
  ctaText?: string;
  tipText?: string;
  destinationText?: string;
  act1Text?: string;
  act2Text?: string;
  act3Text?: string;
  act4Text?: string;
}

export interface ComposeHybridVideoInput {
  heroVideoBuffer: Buffer;
  bodyImageBuffers: Buffer[];
  voiceoverScript: string;
  textOverlay: TextOverlayConfig;
  targetDurationSec?: number;
}

/**
 * Xác định chính xác đường dẫn binary ffmpeg.exe
 * Khắc phục triệt để lỗi Next.js Webpack/Turbopack biến __dirname thành \ROOT\node_modules\...
 */
export function getResolvedFFmpegPath(): string {
  const envFfmpeg = process.env.FFMPEG_PATH?.trim();
  if (envFfmpeg && existsSync(envFfmpeg)) {
    return envFfmpeg;
  }

  // Trên Linux/Docker ưu tiên binary hệ thống (đã build kèm libfreetype & font tiếng Việt)
  if (process.platform !== "win32") {
    if (existsSync("/usr/bin/ffmpeg")) {
      return "/usr/bin/ffmpeg";
    }
    if (existsSync("/usr/local/bin/ffmpeg")) {
      return "/usr/local/bin/ffmpeg";
    }
  }

  const localBinary = path.join(
    process.cwd(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  );
  if (existsSync(localBinary)) {
    return localBinary;
  }

  if (
    ffmpegPath &&
    typeof ffmpegPath === "string" &&
    !ffmpegPath.includes("ROOT") &&
    existsSync(ffmpegPath)
  ) {
    return ffmpegPath;
  }

  return "ffmpeg";
}

/**
 * Bật chế độ tiết kiệm RAM cho FFmpeg trên container giới hạn bộ nhớ (Render Free 512MB).
 */
export function isLowMemoryMode(): boolean {
  const flag = process.env.FFMPEG_LOW_MEMORY?.trim().toLowerCase();
  if (flag === "true" || flag === "1") return true;
  if (flag === "false" || flag === "0") return false;
  if (process.env.RENDER === "true" || Boolean(process.env.RENDER_SERVICE_ID)) {
    return true;
  }
  return os.totalmem() <= 1024 * 1024 * 1024;
}

/**
 * Giới hạn luồng FFmpeg để tránh quá tải RAM trên container miễn phí (512 MB).
 */
export function getFFmpegThreads(): string {
  return (
    process.env.FFMPEG_THREADS?.trim() ||
    (isLowMemoryMode() ? "1" : process.env.NODE_ENV === "production" ? "2" : "0")
  );
}

function getX264MemoryArgs(): string[] {
  return isLowMemoryMode()
    ? ["-x264-params", "rc-lookahead=10:ref=1:bframes=0"]
    : [];
}

function getVideoOutputSpec() {
  if (isLowMemoryMode()) {
    return {
      width: 720,
      height: 1280,
      preWidth: 864,
      preHeight: 1536,
      fps: 24,
    };
  }
  return {
    width: 1080,
    height: 1920,
    preWidth: 1440,
    preHeight: 2560,
    fps: 30,
  };
}

function withPromiseTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} quá thời gian chờ (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);
    timer.unref?.();
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Hàm gọi FFmpeg CLI dưới dạng Promise an toàn kèm timeout chống treo tiến trình con
 */
export function runFFmpeg(args: string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const executable = getResolvedFFmpegPath();

    const proc = spawn(/*turbopackIgnore: true*/ executable, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill("SIGKILL");
      } catch {}
      reject(
        new Error(
          `FFmpeg quá thời gian xử lý (${Math.round(timeoutMs / 1000)}s): ${stderr.slice(-300)}`
        )
      );
    }, timeoutMs);
    timer.unref?.();

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg thất bại (code ${code}): ${stderr.slice(-500)}`));
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Tạo clip chuyển cảnh Hero mượt mà trực tiếp từ 2 ảnh thật (Interpolation + Ken Burns + Xfade)
 * Không bao giờ sử dụng video mock có sẵn, đảm bảo 100% hình ảnh là của Merchant đã chọn.
 */
export async function createTwoImageHeroClip(
  startImageBuffer: Buffer,
  endImageBuffer: Buffer,
  durationSec = 6
): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hero-interp-"));
  try {
    const startPath = path.join(tempDir, "start.jpg");
    const endPath = path.join(tempDir, "end.jpg");
    await fs.writeFile(startPath, startImageBuffer);
    await fs.writeFile(endPath, endImageBuffer);

    const half = (durationSec + 1) / 2; // Ví dụ 6s: half = 3.5s
    const spec = getVideoOutputSpec();
    const fps = spec.fps;
    const framesPerClip = Math.round(half * fps);
    const xfadeOffset = Math.max(0.5, half - 1.0); // 2.5s bắt đầu hòa trộn 1s

    const clip1 = path.join(tempDir, "clip1.mp4");
    const clip2 = path.join(tempDir, "clip2.mp4");
    const heroOut = path.join(tempDir, "hero_out.mp4");

    // Clip 1: Butter-smooth zoom in (1 single input image -> zoompan outputs d frames directly)
    await runFFmpeg([
      "-i", startPath,
      "-vf", `scale=${spec.preWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${spec.preWidth}:${spec.preHeight},zoompan=z='min(zoom+0.0012,1.22)':d=${framesPerClip}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps},unsharp=3:3:0.5:3:3:0.0`,
      "-t", String(half),
      "-pix_fmt", "yuv420p",
      "-c:v", "libx264",
      "-preset", isLowMemoryMode() ? "ultrafast" : "veryfast",
      "-crf", isLowMemoryMode() ? "21" : "18",
      "-threads", getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-y", clip1,
    ]);

    // Clip 2: Butter-smooth zoom out with gentle easing (no frame 0 jumping)
    await runFFmpeg([
      "-i", endPath,
      "-vf", `scale=${spec.preWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${spec.preWidth}:${spec.preHeight},zoompan=z='if(lte(zoom,1.0),1.22,max(1.22-0.0012*on,1.0))':d=${framesPerClip}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps},unsharp=3:3:0.5:3:3:0.0`,
      "-t", String(half),
      "-pix_fmt", "yuv420p",
      "-c:v", "libx264",
      "-preset", isLowMemoryMode() ? "ultrafast" : "veryfast",
      "-crf", isLowMemoryMode() ? "21" : "18",
      "-threads", getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-y", clip2,
    ]);

    // Cross-fade xfade
    await runFFmpeg([
      "-i", clip1,
      "-i", clip2,
      "-filter_complex", `xfade=transition=fade:duration=1.0:offset=${xfadeOffset}`,
      "-pix_fmt", "yuv420p",
      "-c:v", "libx264",
      "-preset", isLowMemoryMode() ? "ultrafast" : "veryfast",
      "-crf", isLowMemoryMode() ? "21" : "18",
      "-threads", getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-y", heroOut,
    ]);

    return await fs.readFile(heroOut);
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Cắt ngắn video buffer về đúng thời lượng yêu cầu (ví dụ 2.5s)
 */
export async function trimVideoBuffer(
  videoBuffer: Buffer,
  durationSec: number
): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "trim-clip-"));
  try {
    const inPath = path.join(tempDir, "input.mp4");
    const outPath = path.join(tempDir, "trimmed.mp4");
    const spec = getVideoOutputSpec();
    await fs.writeFile(inPath, videoBuffer);
    await runFFmpeg([
      "-i", inPath,
      "-t", String(durationSec),
      "-vf", `tpad=stop_mode=clone:stop_duration=2.0,scale=${spec.width}:${spec.height}:force_original_aspect_ratio=increase,crop=${spec.width}:${spec.height},unsharp=3:3:0.6:3:3:0.0,fps=${spec.fps}`,
      "-c:v", "libx264",
      "-preset", isLowMemoryMode() ? "ultrafast" : "veryfast",
      "-crf", isLowMemoryMode() ? "21" : "18",
      "-threads", getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "192k",
      "-y", outPath,
    ]);
    return await fs.readFile(outPath);
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Tạo clip chuyển động vi mô 2.5s từ 1 ảnh thật chuẩn Mục II.2:
 * - OPENING_HOOK: Slow forward glide
 * - EXPERIENCE: Slow orbital arc
 * - TOUR_INFO: Locked-off camera
 * - CLIMAX_PANORAMA / CTA: Very subtle pull-back
 */
export async function createSingleImageMotionClip(
  imageBuffer: Buffer,
  durationSec = 2.5,
  role: "OPENING_HOOK" | "JOURNEY_TRAVERSE" | "CLIMAX_PANORAMA" = "OPENING_HOOK"
): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "single-motion-"));
  try {
    const imgPath = path.join(tempDir, "source.jpg");
    await fs.writeFile(imgPath, imageBuffer);
    const outPath = path.join(tempDir, "motion.mp4");

    const spec = getVideoOutputSpec();
    const fps = spec.fps;
    const totalFrames = Math.round(durationSec * fps);

    let zoompanExpr = "";
    if (role === "OPENING_HOOK") {
      // Slow forward glide
      zoompanExpr = `zoompan=z='min(zoom+0.0012,1.15)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps}`;
    } else if (role === "CLIMAX_PANORAMA") {
      // Very subtle pull-back (≤5% scale)
      zoompanExpr = `zoompan=z='max(1.08-0.001*on,1.0)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps}`;
    } else {
      // Slow orbital arc / locked-off
      zoompanExpr = `zoompan=z='1.04':d=${totalFrames}:x='iw/2-(iw/zoom/2)+10*sin(on*0.05)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps}`;
    }

    // Không dùng -loop 1 trước zoompan vì zoompan=d=totalFrames tự sinh đủ số frame từ 1 bức ảnh tĩnh duy nhất (nhanh gấp 6 lần)
    await runFFmpeg([
      "-i", imgPath,
      "-vf", `scale=${spec.preWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${spec.preWidth}:${spec.preHeight},${zoompanExpr},unsharp=3:3:0.5:3:3:0.0`,
      "-t", String(durationSec),
      "-pix_fmt", "yuv420p",
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-crf", isLowMemoryMode() ? "21" : "17",
      "-threads", getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-y", outPath,
    ]);

    return await fs.readFile(outPath);
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * 1. Sinh file âm thanh thuyết minh tiếng Việt hoàn toàn miễn phí bằng Edge-TTS
 * Tích hợp bước tiền xử lý normalizeTextForTts (loại bỏ từ nội bộ, xóa từ lặp, chèn ngắt nghỉ tự nhiên, chống nuốt chữ cuối câu)
 */
export async function generateVoiceoverAudio(
  text: string,
  outputPath: string,
  voice = "vi-VN-HoaiMyNeural"
): Promise<void> {
  const cleanText = normalizeTextForTts(text);

  try {
    const ttsHigh = new EdgeTTS({
      voice,
      lang: "vi-VN",
      outputFormat: "audio-48khz-192kbitrate-mono-mp3",
    });
    await withPromiseTimeout(
      ttsHigh.ttsPromise(cleanText, outputPath),
      20_000,
      "Edge-TTS"
    );
  } catch {
    const ttsFallback = new EdgeTTS({
      voice,
      lang: "vi-VN",
      outputFormat: "audio-24khz-48kbitrate-mono-mp3",
    });
    await withPromiseTimeout(
      ttsFallback.ttsPromise(cleanText, outputPath),
      20_000,
      "Edge-TTS Fallback"
    );
  }
}

/**
 * 2. Tạo đoạn clip Ken Burns (Zoom in / Zoom out / Pan) từ một ảnh tĩnh
 * Áp dụng pre-scale 1080x1920 và 30fps để triệt tiêu hoàn toàn hiện tượng rung lắc
 */
async function createKenBurnsClip(
  imagePath: string,
  outputPath: string,
  durationSec = 3.0,
  motionType: "ZOOM_IN" | "ZOOM_OUT" | "PAN_LEFT" | "PAN_RIGHT" = "ZOOM_IN"
): Promise<void> {
  const spec = getVideoOutputSpec();
  const fps = spec.fps;
  const totalFrames = Math.round(durationSec * fps);
  const panWidth = Math.round(spec.preWidth * 1.15);
  const panHalfH = Math.round(spec.preHeight / 2);
  const panShift = Math.max(80, panWidth - spec.preWidth);

  let vfFilter = "";
  switch (motionType) {
    case "ZOOM_OUT":
      vfFilter = `scale=${spec.preWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${spec.preWidth}:${spec.preHeight},zoompan=z='if(lte(zoom,1.0),1.22,max(1.22-0.0012*on,1.0))':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps}`;
      break;
    case "PAN_LEFT":
      vfFilter = `scale=${panWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${panWidth}:${spec.preHeight},zoompan=z=1.0:d=${totalFrames}:x='(1-on/${totalFrames})*${panShift}':y='ih/2-${panHalfH}':s=${spec.width}x${spec.height}:fps=${fps}`;
      break;
    case "PAN_RIGHT":
      vfFilter = `scale=${panWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${panWidth}:${spec.preHeight},zoompan=z=1.0:d=${totalFrames}:x='(on/${totalFrames})*${panShift}':y='ih/2-${panHalfH}':s=${spec.width}x${spec.height}:fps=${fps}`;
      break;
    case "ZOOM_IN":
    default:
      vfFilter = `scale=${spec.preWidth}:${spec.preHeight}:force_original_aspect_ratio=increase,crop=${spec.preWidth}:${spec.preHeight},zoompan=z='min(zoom+0.0012,1.22)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${fps}`;
      break;
  }

  const args = [
    "-i", imagePath,
    "-vf", `${vfFilter},unsharp=3:3:0.5:3:3:0.0`,
    "-t", String(durationSec),
    "-pix_fmt", "yuv420p",
    "-c:v", "libx264",
    "-preset", isLowMemoryMode() ? "ultrafast" : "veryfast",
    "-crf", isLowMemoryMode() ? "21" : "18",
    "-threads", getFFmpegThreads(),
    ...getX264MemoryArgs(),
    "-y", outputPath,
  ];

  await runFFmpeg(args);
}

/**
 * 3. Hợp nhất Video Hero + Chuỗi ảnh Ken Burns + Voiceover + Text Overlays
 */
export async function composeHybridVideo(
  input: ComposeHybridVideoInput
): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "travel-video-"));

  try {
    // 3.1. Ghi file Hero video từ Gemini Omni Flash / Interpolation
    const heroVideoPath = path.join(tempDir, "hero.mp4");
    await fs.writeFile(heroVideoPath, input.heroVideoBuffer);

    // 3.2. Sinh Voiceover audio bằng Edge-TTS
    const voiceoverPath = path.join(tempDir, "voiceover.mp3");
    await generateVoiceoverAudio(input.voiceoverScript, voiceoverPath);

    // 3.3. Xử lý các ảnh Body còn lại thành các clip Ken Burns mượt mà
    // Tính toán thời lượng từng ảnh Body dựa trên targetDurationSec để không bị lặp hình
    const heroDuration = 6.0;
    const targetDuration = input.targetDurationSec || 20;
    const remainingDuration = Math.max(4.0, targetDuration - heroDuration);
    const numBody = Math.max(1, input.bodyImageBuffers.length);
    const eachBodyDuration = Number((remainingDuration / numBody).toFixed(2));

    const clipPaths: string[] = [heroVideoPath];
    const motionCycles: Array<"ZOOM_IN" | "ZOOM_OUT" | "PAN_LEFT" | "PAN_RIGHT"> = [
      "ZOOM_IN",
      "PAN_LEFT",
      "ZOOM_OUT",
      "PAN_RIGHT",
    ];

    for (let i = 0; i < input.bodyImageBuffers.length; i++) {
      const imgPath = path.join(tempDir, `body_${i}.jpg`);
      await fs.writeFile(imgPath, input.bodyImageBuffers[i]);

      const clipPath = path.join(tempDir, `clip_${i}.mp4`);
      const motion = motionCycles[i % motionCycles.length];
      await createKenBurnsClip(imgPath, clipPath, eachBodyDuration, motion);
      clipPaths.push(clipPath);
    }

    // 3.4. Chuẩn bị file danh sách ghép nối và chuyển cảnh mượt (Crossfade / Xfade)
    // Chuẩn hóa tất cả các clip về cùng kích thước tràn viền 1080x1920 (Full-bleed 9:16), làm nét nhẹ và fps 30
    const normalizedClipPaths: string[] = [];
    for (let i = 0; i < clipPaths.length; i++) {
      const normPath = path.join(tempDir, `norm_${i}.mp4`);
      await runFFmpeg([
        "-i",
        clipPaths[i],
        "-vf",
        "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,unsharp=3:3:0.6:3:3:0.0,fps=30",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-y",
        normPath,
      ]);
      normalizedClipPaths.push(normPath);
    }

    const mergedVisualPath = path.join(tempDir, "merged_visual.mp4");
    await mergeClipsWithCrossfade(normalizedClipPaths, mergedVisualPath, tempDir, 0.35);

    // 3.5. Áp dụng Text Overlay (Font đậm tiếng Việt + Đổ bóng + Fade-in mượt) và chuẩn hóa thời lượng
    const finalOutputPath = path.join(tempDir, "final_composition.mp4");
    const fontPath = getSystemFontPath(true);
    const is10s = targetDuration <= 12;

    const drawtextFilters: string[] = [];

    // Hook: 0-2s (10s) hoặc 0-3s (18s+)
    if (input.textOverlay.hookText) {
      const escapedHook = sanitizeForDrawtext(input.textOverlay.hookText)
        .replace(/'/g, "")
        .replace(/:/g, "\\:");
      const hookEnd = is10s ? 2 : 3;
      const alphaExpr = buildAlphaFadeExpr(0, hookEnd);
      drawtextFilters.push(
        `drawtext=fontfile='${fontPath}':text='${escapedHook}':fontcolor=0xFFD700:fontsize=38:borderw=3:bordercolor=black@0.88:shadowx=2:shadowy=2:shadowcolor=black@0.75:${alphaExpr}:x=(w-text_w)/2:y=(h-text_h)/2-100:enable='between(t,0,${hookEnd})'`
      );
    }

    // Mẹo du lịch / Trải nghiệm thực tế
    if (input.textOverlay.tipText) {
      const escapedTip = sanitizeForDrawtext(input.textOverlay.tipText)
        .replace(/'/g, "")
        .replace(/:/g, "\\:");
      const tipStart = is10s ? 2 : 3;
      const tipEnd = is10s ? 5 : 7;
      const alphaExpr = buildAlphaFadeExpr(tipStart, tipEnd);
      drawtextFilters.push(
        `drawtext=fontfile='${fontPath}':text='${escapedTip}':fontcolor=0x34C759:fontsize=28:borderw=2:bordercolor=black@0.85:shadowx=2:shadowy=2:shadowcolor=black@0.75:${alphaExpr}:x=(w-text_w)/2:y=h-240:enable='between(t,${tipStart},${tipEnd})'`
      );
    }

    // Badge giá vé: 5-8s (10s) hoặc 11-15s (18s+)
    if (input.textOverlay.priceBadgeText) {
      const escapedPrice = sanitizeForDrawtext(input.textOverlay.priceBadgeText)
        .replace(/'/g, "")
        .replace(/:/g, "\\:");
      const priceStart = is10s ? 5 : 11;
      const priceEnd = is10s ? 8 : 15;
      const alphaExpr = buildAlphaFadeExpr(priceStart, priceEnd);
      drawtextFilters.push(
        `drawtext=fontfile='${fontPath}':text='${escapedPrice}':fontcolor=white:fontsize=30:borderw=2:bordercolor=black@0.85:shadowx=2:shadowy=2:shadowcolor=black@0.7:box=1:boxcolor=black@0.68:boxborderw=12:${alphaExpr}:x=(w-text_w)/2:y=120:enable='between(t,${priceStart},${priceEnd})'`
      );
    }

    // CTA & Link đặt vé: 8-10s (10s) hoặc 15-18s (18s+)
    if (input.textOverlay.ctaText) {
      const escapedCta = sanitizeForDrawtext(input.textOverlay.ctaText)
        .replace(/'/g, "")
        .replace(/:/g, "\\:");
      const ctaStart = is10s ? 8 : 15;
      const alphaExpr = buildAlphaFadeExpr(ctaStart, targetDuration);
      drawtextFilters.push(
        `drawtext=fontfile='${fontPath}':text='${escapedCta}':fontcolor=0x00FFCC:fontsize=28:borderw=2:bordercolor=black@0.85:shadowx=2:shadowy=2:shadowcolor=black@0.75:${alphaExpr}:x=(w-text_w)/2:y=h-180:enable='gte(t,${ctaStart})'`
      );
    }

    const vfFilters = [
      "tpad=stop_mode=clone:stop_duration=3",
      ...(drawtextFilters.length > 0 ? drawtextFilters : []),
    ].join(",");

    // 3.6. Đo thời lượng thoại để tự động khớp nhịp (atempo) + Hòa âm nhạc nền Ambient Travel Chord
    const voiceDur = await getMediaDurationSec(voiceoverPath);
    const bgmPath = path.join(tempDir, "ambient_bgm.mp4");
    const hasBgm = await synthesizeAmbientTravelBgm(bgmPath, targetDuration);
    const { audioFilter, outLabel } = buildVoiceAndBgmAudioFilter(
      voiceDur,
      targetDuration,
      hasBgm,
      1,
      2
    );

    const ffmpegFinalArgs = ["-i", mergedVisualPath, "-i", voiceoverPath];
    if (hasBgm) {
      ffmpegFinalArgs.push("-i", bgmPath);
    }
    ffmpegFinalArgs.push(
      "-filter_complex",
      `[0:v]${vfFilters}[vout];${audioFilter}`,
      "-map",
      "[vout]",
      "-map",
      outLabel,
      "-t",
      `${targetDuration}`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-maxrate",
      "3200k",
      "-bufsize",
      "6400k",
      "-profile:v",
      "high",
      "-level",
      "4.2",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "-y",
      finalOutputPath
    );

    await runFFmpeg(ffmpegFinalArgs);

    const finalBuffer = await fs.readFile(finalOutputPath);
    return finalBuffer;
  } finally {
    // Dọn dẹp thư mục tạm
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Bỏ qua lỗi dọn dẹp
    }
  }
}

export interface TourEndCardConfig {
  productName: string;
  location?: string;
  salePrice: number;
  originalPrice?: number | null;
  highlights?: string[];
  ctaText?: string;
  hotline?: string | null;
  merchantName?: string;
  authenticTips?: string[];
  ctaKeyword?: string | null;
  productCode?: string | null;
  resellerCode?: string | null;
}

/**
 * Xây dựng bộ lọc Dynamic Subtitles (3-5 từ/nhịp) nằm gọn trong TikTok/Reels Safe Zone
 * (Không bao giờ dùng chữ chạy ngang Scrolling Marquee; đặt ở y=h*0.68 tránh nút tương tác bên phải và caption bên dưới)
 */
export function buildSafeZoneDynamicSubtitleFilters(
  voiceoverScript: string,
  totalDurationSec: number,
  fontPath: string
): string[] {
  const chunks = buildDynamicSubtitleChunks(voiceoverScript, totalDurationSec, 0, 4);
  const lowMem = isLowMemoryMode();
  const fontSize = lowMem ? 27 : 40;
  const boxBorder = lowMem ? 10 : 14;
  const textShadowStyle =
    "borderw=2:bordercolor=black@0.88:shadowx=2:shadowy=2:shadowcolor=black@0.75";

  return chunks.slice(0, 18).map((chunk, idx) => {
    const cleanText = sanitizeForDrawtext(stripBannedInternalJargon(chunk.text))
      .replace(/'/g, "")
      .replace(/:/g, "\\:");
    const isHookChunk = idx === 0 || chunk.startSec < 3.0;
    const fontColor = isHookChunk ? "0xFFD700" : "white";
    const boxColor = isHookChunk ? "0x0B132B@0.86" : "black@0.72";
    const alphaExpr = buildAlphaFadeExpr(chunk.startSec, chunk.endSec, 0.18);
    // TikTok/Reels Safe Zone: x căn giữa vùng trái-giữa, y = h*0.68 (trên vùng caption đáy 25% và dưới đỉnh 15%)
    return `drawtext=fontfile='${fontPath}':text='${cleanText}':fontcolor=${fontColor}:fontsize=${fontSize}:${textShadowStyle}:box=1:boxcolor=${boxColor}:boxborderw=${boxBorder}:${alphaExpr}:x=(w-text_w)/2:y=h*0.68:enable='between(t,${chunk.startSec},${chunk.endSec})':expansion=none`;
  });
}

/**
 * Lấy đường dẫn font hệ thống hỗ trợ tiếng Việt đầy đủ.
 * Mặc định ưu tiên font ĐẬM hiện đại (Segoe UI Bold / Arial Bold / DejaVuSans Bold) để chữ nổi bật trên nền video 9:16.
 */
export function getSystemFontPath(preferBold = true): string {
  const envFont = process.env.VIDEO_FONT_PATH?.trim();
  if (envFont && existsSync(envFont)) {
    return process.platform === "win32" ? envFont.replace(/:/g, "\\:") : envFont;
  }

  if (process.platform === "win32") {
    if (preferBold) {
      if (existsSync("C:/Windows/Fonts/segoeuib.ttf")) {
        return "C\\:/Windows/Fonts/segoeuib.ttf";
      }
      if (existsSync("C:/Windows/Fonts/arialbd.ttf")) {
        return "C\\:/Windows/Fonts/arialbd.ttf";
      }
    }
    if (existsSync("C:/Windows/Fonts/segoeui.ttf")) {
      return "C\\:/Windows/Fonts/segoeui.ttf";
    }
    return "C\\:/Windows/Fonts/arial.ttf";
  }

  const boldCandidates = [
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/opentype/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  ];
  const regularCandidates = [
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/opentype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  ];

  const candidates = preferBold
    ? [...boldCandidates, ...regularCandidates]
    : [...regularCandidates, ...boldCandidates];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
}

/**
 * Biểu thức hiệu ứng Fade-in & Fade-out mượt mà cho phụ đề FFmpeg drawtext
 */
export function buildAlphaFadeExpr(startSec: number, endSec?: number, fadeDur = 0.35): string {
  const s = Number(startSec.toFixed(2));
  const f = Number(fadeDur.toFixed(2));
  const sIn = Number((s + f).toFixed(2));
  if (typeof endSec === "number" && endSec > s + f * 2) {
    const e = Number(endSec.toFixed(2));
    const eOut = Number((e - f).toFixed(2));
    return `alpha='if(lt(t,${s}),0,if(lt(t,${sIn}),(t-${s})/${f},if(gt(t,${eOut}),max(0,(${e}-t)/${f}),1)))'`;
  }
  return `alpha='if(lt(t,${s}),0,if(lt(t,${sIn}),(t-${s})/${f},1))'`;
}

/**
 * Đo thời lượng thực tế (giây) của một file audio hoặc video qua FFmpeg stderr
 */
export function getMediaDurationSec(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const executable = getResolvedFFmpegPath();
    const proc = spawn(/*turbopackIgnore: true*/ executable, ["-i", filePath], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    proc.on("close", () => {
      const match = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
      if (!match) {
        resolve(0);
        return;
      }
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      const seconds = Number(match[3]);
      resolve(Number((hours * 3600 + minutes * 60 + seconds).toFixed(2)));
    });
    proc.on("error", () => {
      resolve(0);
    });
  });
}

/**
 * Tạo lớp Nhạc nền Ambient / Travel Chord nhẹ nhàng (hợp âm C-Major9 / Pentatonic ấm áp)
 * Sinh đoạn 5 giây chất lượng cao rồi lặp mượt (loop) và fade-in/fade-out theo tổng thời lượng video (chỉ mất ~0.3s xử lý)
 */
export async function synthesizeAmbientTravelBgm(
  outputPath: string,
  durationSec: number
): Promise<boolean> {
  try {
    const dur = Math.min(6, Math.max(3, Number(durationSec.toFixed(1))));
    // Hợp âm Ambient Travel êm dịu (C3 + G3 + B3 + D4 + E4)
    const aevalExpr =
      "0.04*sin(2*PI*130.81*t)+0.035*sin(2*PI*196.00*t)+0.025*sin(2*PI*246.94*t)+0.025*sin(2*PI*293.66*t)+0.02*sin(2*PI*329.63*t)";
    await runFFmpeg([
      "-f",
      "lavfi",
      "-i",
      `aevalsrc='${aevalExpr}':s=48000:c=stereo:d=${dur}`,
      "-af",
      "lowpass=f=950,afade=t=in:st=0:d=0.4",
      "-c:a",
      "aac",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-b:a",
      "128k",
      "-y",
      outputPath,
    ]);
    return existsSync(outputPath);
  } catch {
    return false;
  }
}

/**
 * Xây dựng filter_complex cho Audio:
 * - Tự động tăng/giảm nhẹ tốc độ đọc (atempo) nếu lời thoại dài hơn thời lượng video để không bị cắt cụt chữ ở cuối
 * - Trộn (amix) giọng đọc thuyết minh với nhạc nền Ambient Travel ở mức âm lượng nền tinh tế (15%) kèm fade-out cuối video
 */
export function buildVoiceAndBgmAudioFilter(
  voiceDurationSec: number,
  targetDurationSec: number,
  hasBgm: boolean,
  voiceInputIdx = 1,
  bgmInputIdx = 2
): { audioFilter: string; outLabel: string } {
  const safeTarget = Math.max(2.0, targetDurationSec - 0.25);
  let tempoFilter = "";
  if (voiceDurationSec > safeTarget) {
    // Tinh chỉnh tốc độ đọc trong ngưỡng tự nhiên (1.02x - 1.38x) để vừa khít thời lượng video
    const rawRatio = voiceDurationSec / safeTarget;
    const clampedRatio = Math.min(1.38, Math.max(1.01, Number(rawRatio.toFixed(3))));
    tempoFilter = `atempo=${clampedRatio},`;
  }

  if (hasBgm) {
    const fadeOutStart = Math.max(0.5, Number((targetDurationSec - 2.0).toFixed(1)));
    const audioFilter = `[${voiceInputIdx}:a]${tempoFilter}volume=1.18,apad=whole_dur=${targetDurationSec}[va];[${bgmInputIdx}:a]aloop=loop=-1:size=240000,atrim=0:${targetDurationSec},afade=t=in:st=0:d=1.0,afade=t=out:st=${fadeOutStart}:d=2.0,volume=0.15[bg];[va][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`;
    return { audioFilter, outLabel: "[aout]" };
  }

  const audioFilter = `[${voiceInputIdx}:a]${tempoFilter}volume=1.10,apad=whole_dur=${targetDurationSec}[aout]`;
  return { audioFilter, outLabel: "[aout]" };
}

/**
 * Ghép nối chuỗi clip đã chuẩn hóa bằng hiệu ứng Chuyển cảnh mượt (Cinematic Crossfade / xfade)
 * Tự động fallback về concat demuxer an toàn nếu clip quá ngắn hoặc chỉ có 1 clip.
 */
export async function mergeClipsWithCrossfade(
  normalizedClipPaths: string[],
  outputPath: string,
  tempDir: string,
  transitionDurationSec = 0.35
): Promise<void> {
  if (normalizedClipPaths.length === 0) {
    throw new Error("Không có clip nào để ghép nối.");
  }
  if (normalizedClipPaths.length === 1) {
    await fs.copyFile(normalizedClipPaths[0], outputPath);
    return;
  }

  // Đo thời lượng từng clip để tính offset cho xfade
  const durations: number[] = [];
  for (const clipPath of normalizedClipPaths) {
    const d = await getMediaDurationSec(clipPath);
    durations.push(d);
  }

  const canUseXfade =
    !isLowMemoryMode() &&
    normalizedClipPaths.length <= 10 &&
    durations.every((d) => d >= transitionDurationSec * 2.4);

  if (canUseXfade) {
    try {
      const args: string[] = [];
      for (const clipPath of normalizedClipPaths) {
        args.push("-i", clipPath);
      }

      const xfadeParts: string[] = [];
      let accDuration = durations[0];
      let prevLabel = "[0:v]";

      for (let i = 1; i < normalizedClipPaths.length; i++) {
        const offset = Number(Math.max(0.2, accDuration - transitionDurationSec).toFixed(2));
        const outLabel = i === normalizedClipPaths.length - 1 ? "[vmerged]" : `[vx${i}]`;
        const transitionType = i % 2 === 1 ? "fade" : "smoothleft";
        xfadeParts.push(
          `${prevLabel}[${i}:v]xfade=transition=${transitionType}:duration=${transitionDurationSec}:offset=${offset}${outLabel}`
        );
        accDuration = offset + durations[i];
        prevLabel = outLabel;
      }

      args.push(
        "-filter_complex",
        xfadeParts.join(";"),
        "-map",
        "[vmerged]",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "17",
        "-threads",
        getFFmpegThreads(),
        ...getX264MemoryArgs(),
        "-pix_fmt",
        "yuv420p",
        "-y",
        outputPath
      );

      await runFFmpeg(args);
      if (existsSync(outputPath)) {
        return;
      }
    } catch (xfadeErr: any) {
      console.warn(
        "[FFmpeg Compositor] Crossfade fallback to concat demuxer:",
        xfadeErr?.message
      );
    }
  }

  // Fallback chuẩn bằng concat demuxer: ưu tiên -c copy (0 re-encode, tốn ít RAM) rồi mới re-encode nếu luồng khác chuẩn
  const concatListPath = path.join(tempDir, "concat_list.txt");
  const concatContent = normalizedClipPaths
    .map((p) => `file '${p.replace(/\\/g, "/")}'`)
    .join("\n");
  await fs.writeFile(concatListPath, concatContent);

  try {
    await runFFmpeg([
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListPath,
      "-c",
      "copy",
      "-y",
      outputPath,
    ]);
    if (existsSync(outputPath)) {
      return;
    }
  } catch (copyErr: any) {
    console.warn(
      "[FFmpeg Compositor] Concat stream copy fallback to re-encode:",
      copyErr?.message
    );
  }

  const lowMem = isLowMemoryMode();
  await runFFmpeg([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    concatListPath,
    "-c:v",
    "libx264",
    "-preset",
    lowMem ? "ultrafast" : "veryfast",
    "-crf",
    lowMem ? "22" : "18",
    "-threads",
    getFFmpegThreads(),
    ...getX264MemoryArgs(),
    "-pix_fmt",
    "yuv420p",
    "-y",
    outputPath,
  ]);
}

/**
 * Kiểm tra xem một file media có chứa audio stream hay không
 */
export function hasAudioStream(filePath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const executable = getResolvedFFmpegPath();
    const proc = spawn(/*turbopackIgnore: true*/ executable, ["-i", filePath, "-vn", "-c:a", "copy", "-f", "null", "-"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    proc.on("close", (code) => {
      resolve(code === 0);
    });
    proc.on("error", () => {
      resolve(false);
    });
  });
}

/**
 * Loại bỏ ký tự emoji và ký hiệu đặc biệt gây lỗi font (▯ / tofu glyph) trong FFmpeg drawtext
 */
function sanitizeForDrawtext(text?: string): string {
  if (!text) return "";
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F100}-\u{1F1FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2300}-\u{23FF}\u{2B50}\u{20E3}\u{FE0F}\u{FE0E}]/gu, "")
    .replace(/[⚠️📍✨👉🎟️⚡👨‍👩‍👧‍👦💸🔥📸]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tự động ngắt dòng theo từ nguyên vẹn (word-wrap, không cắt ngang từ hay thêm "...")
 */
function wrapText(text: string, maxCharsPerLine = 24, maxLines = 2): string {
  if (!text || text.length <= maxCharsPerLine) return text;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    if (!currentLine) {
      currentLine = word;
    } else if ((currentLine + " " + word).length <= maxCharsPerLine) {
      currentLine += " " + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (currentLine && lines.length < maxLines) {
    lines.push(currentLine);
  }
  return lines.join("\n");
}

/**
 * Tạo clip hiển thị thông tin Tour ở cuối video:
 * - Lấy một hình ảnh (thường là ảnh đại diện hoặc cảnh cuối của tour)
 * - Phủ lớp mờ điện ảnh (Frosted Bokeh Blur qua boxblur)
 * - Đặt khối card bán trong suốt (frosted glass) với viền cyan/gold sang trọng
 * - Thể hiện đầy đủ và nổi bật: Tên tour, Địa điểm, Giá trọn gói, Ưu đãi, Điểm nổi bật, Hotline và CTA
 * - Đồng bộ âm thanh voiceover CTA để khách hàng dễ dàng tiếp cận và ra quyết định
 */
export async function createBlurredTourInfoClip(params: {
  imageBuffer: Buffer;
  durationSec: number;
  info: TourEndCardConfig;
  voiceoverText?: string;
  skipVoiceover?: boolean;
}): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tour-endcard-"));

  try {
    const imgPath = path.join(tempDir, "card_bg.jpg");
    await fs.writeFile(imgPath, params.imageBuffer);

    // Chuẩn hóa dữ liệu End-Card theo Zero-Hallucination Rule (đối chiếu với dữ liệu gốc của Merchant & Product)
    const safeEndCard = sanitizeEndCardWithDatabaseTruth({
      product: {
        name: params.info.productName || "Tour Du Lịch",
        sale_price: Number(params.info.salePrice || 0),
        original_price: params.info.originalPrice ?? null,
        inclusions: params.info.highlights ?? [],
      },
      merchant: {
        name: params.info.merchantName || "Đối tác Du lịch Chính thức",
        phone: params.info.hotline ?? null,
      },
    });

    // Đồng bộ Keyword Trigger duy nhất từ campaign.cta_keyword choทั้ง Audio và End-Card
    const resolvedCtaKeyword = resolveCampaignCtaKeyword({
      ctaKeyword: params.info.ctaKeyword,
      productCode: params.info.productCode,
      productName: safeEndCard.productName,
      location: params.info.location,
    });

    // Lưu bản xuất HTML/CSS Template chuẩn 9:16 (1080x1920) phục vụ kiểm toán giao diện và render
    const htmlTemplatePath = path.join(tempDir, "endcard_template.html");
    const htmlContent = renderEndCardHtmlTemplate({
      productName: safeEndCard.productName,
      merchantName: safeEndCard.merchantName,
      location: params.info.location,
      salePrice: safeEndCard.salePrice,
      originalPrice: safeEndCard.originalPrice,
      hotline: safeEndCard.hotline,
      highlights: params.info.highlights,
      ctaKeyword: resolvedCtaKeyword,
      productCode: resolvedCtaKeyword,
      resellerCode: params.info.resellerCode,
    });
    await fs.writeFile(htmlTemplatePath, htmlContent, "utf8");

    const rawHighlights =
      params.info.highlights && params.info.highlights.length > 0
        ? params.info.highlights.slice(0, 3)
        : params.info.authenticTips && params.info.authenticTips.length > 0
        ? params.info.authenticTips.slice(0, 3)
        : [];

    // Cho phép tự động xuống dòng theo từ nguyên vẹn (word-wrap: break-word, bỏ cắt ngang ellipsis "...vắng k...")
    // và giữ chuẩn dấu tiếng Việt ("Bà Nà Hills")
    const highlights = rawHighlights.map((h) => {
      const cleaned = normalizeVietnameseProductDiacritics(
        stripBannedInternalJargon(h.replace(/^[•\-\*\s]+/, "").trim())
      );
      const wrapped = wrapText(cleaned, 44, 2)
        .split("\n")
        .map((line, idx) => (idx === 0 ? `• ${line}` : `  ${line}`))
        .join("\n");
      return wrapped;
    });

    const contactLines = [
      `• Đơn vị cung cấp: ${safeEndCard.merchantName}`,
      ...(safeEndCard.hotline ? [`• Hotline chính thức: ${safeEndCard.hotline}`] : []),
    ];

    // Ghi các file văn bản UTF-8 độc lập cho từng khối giao diện, kiểm soát chặt overflow & text-wrap
    const headerPath = path.join(tempDir, "header.txt");
    await fs.writeFile(headerPath, sanitizeForDrawtext(safeEndCard.merchantName).toUpperCase().slice(0, 34), "utf8");

    const titlePath = path.join(tempDir, "title.txt");
    const rawTitle = sanitizeForDrawtext(
      normalizeVietnameseProductDiacritics(stripBannedInternalJargon(safeEndCard.productName))
    ).toUpperCase();
    const wrappedTitle = wrapText(rawTitle, 26, 2);
    const isMultiLineTitle = wrappedTitle.includes("\n");
    await fs.writeFile(titlePath, wrappedTitle, "utf8");

    const locationPath = path.join(tempDir, "location.txt");
    const cleanLocation = sanitizeForDrawtext(
      normalizeVietnameseProductDiacritics(params.info.location || "Việt Nam")
    ).slice(0, 36);
    await fs.writeFile(locationPath, `Điểm đến: ${cleanLocation}`, "utf8");

    const pricePath = path.join(tempDir, "price.txt");
    await fs.writeFile(
      pricePath,
      `GIÁ BÁN: ${Number(safeEndCard.salePrice).toLocaleString("vi-VN")} VNĐ`,
      "utf8"
    );

    const discountPath = path.join(tempDir, "discount.txt");
    // Zero Hallucination: Chỉ hiển thị dòng giảm giá nếu thực sự có originalPrice > salePrice
    const discountLine =
      safeEndCard.showDiscountBadge && safeEndCard.discountPercent !== null && safeEndCard.originalPrice !== null
        ? `Giá gốc: ${safeEndCard.originalPrice.toLocaleString("vi-VN")}đ · Tiết kiệm ${safeEndCard.discountPercent}%`
        : "";
    await fs.writeFile(discountPath, discountLine, "utf8");

    const hlTitlePath = path.join(tempDir, "hl_title.txt");
    await fs.writeFile(hlTitlePath, highlights.length > 0 ? "QUYỀN LỢI & ĐIỂM NỔI BẬT" : "", "utf8");

    const hlContentPath = path.join(tempDir, "highlights.txt");
    await fs.writeFile(hlContentPath, highlights.map((h) => sanitizeForDrawtext(h)).join("\n"), "utf8");

    const contactTitlePath = path.join(tempDir, "contact_title.txt");
    await fs.writeFile(contactTitlePath, "ĐƠN VỊ CUNG CẤP CHÍNH THỨC", "utf8");

    const contactContentPath = path.join(tempDir, "contact.txt");
    await fs.writeFile(contactContentPath, contactLines.map((c) => sanitizeForDrawtext(c)).join("\n"), "utf8");

    // Chỉ hiển thị DUY NHẤT 1 nút CTA đồng bộ AI Sales Agent, sử dụng chung biến resolvedCtaKeyword với Audio TTS
    const prodCode = resolvedCtaKeyword;
    const resCode = (params.info.resellerCode || "VIP05").trim().toUpperCase();
    const cta1Path = path.join(tempDir, "cta1.txt");
    await fs.writeFile(cta1Path, `COMMENT "${prodCode}" HOẶC NHẮN TIN NGAY`, "utf8");

    const cta2Path = path.join(tempDir, "cta2.txt");
    const rawCta2 = `Nhận link đặt vé chính hãng & mã ưu đãi riêng ${resCode}`;
    await fs.writeFile(cta2Path, rawCta2, "utf8");

    // Sinh voiceover audio cho End-Card chỉ khi không có track thuyết minh tổng (tránh gọi Edge-TTS 2 lần liên tiếp gây lỗi HTTP 429)
    const cardAudioPath = path.join(tempDir, "card_audio.mp3");
    let hasVoice = false;
    if (!params.skipVoiceover) {
      try {
        const voiceText =
          sanitizeForDrawtext(params.voiceoverText || params.info.ctaText) ||
          `Vé chính hãng chỉ ${Number(params.info.salePrice).toLocaleString("vi-VN")} đồng. Quét mã vào cổng ngay hôm nay!`;
        await generateVoiceoverAudio(voiceText, cardAudioPath);
        hasVoice = true;
      } catch (e: any) {
        console.warn(
          "[FFmpeg Compositor] Không thể tạo TTS cho End-Card, dùng silent audio:",
          e?.message
        );
      }
    }

    const fontPath = getSystemFontPath(true);
    const spec = getVideoOutputSpec();
    // Giới hạn thời lượng End-Card chuẩn 2.0s để tối ưu tỷ lệ xem hết video (completion rate)
    const duration = Math.min(2.5, Math.max(2.0, Number((params.durationSec || 2.0).toFixed(1))));
    const totalFrames = Math.round(duration * spec.fps);
    const outPath = path.join(tempDir, "endcard.mp4");

    const titleFontSize = isMultiLineTitle ? 28 : (rawTitle.length > 25 ? 32 : 36);
    const titleY = isMultiLineTitle ? 350 : 370;
    const locationY = isMultiLineTitle ? 435 : 430;

    const cta2Length = rawCta2.length;
    const cta2FontSize = cta2Length > 35 ? 20 : 24;

    // Vẽ nền mờ và toàn bộ các khối drawbox/drawtext LÊN 1 FRAME DUY NHẤT (1080x1920),
    // sau đó mới đặt zoompan ở cuối để xuất ra ${spec.width}x${spec.height} (tiết kiệm >85% CPU & RAM)
    const vf = [
      "scale=540:960:force_original_aspect_ratio=increase",
      "crop=540:960",
      "boxblur=10:2",
      "scale=1080:1920",
      // 1. Khung card trung tâm với độ mờ sang trọng
      "drawbox=x=70:y=200:w=940:h=1520:color=0x0B132B@0.92:t=fill",
      "drawbox=x=70:y=200:w=940:h=1520:color=0x38BDF8@0.85:t=4",
      // 2. Banner tiêu đề màu xanh lam
      "drawbox=x=70:y=200:w=940:h=120:color=0x0284C7@0.95:t=fill",
      `drawtext=fontfile='${fontPath}':textfile=header.txt:fontcolor=white:fontsize=34:x=(w-text_w)/2:y=242:expansion=none`,
      // 3. Tên tour và địa điểm (chống tràn chữ)
      `drawtext=fontfile='${fontPath}':textfile=title.txt:fontcolor=0x38BDF8:fontsize=${titleFontSize}:line_spacing=10:x=(w-text_w)/2:y=${titleY}:expansion=none`,
      `drawtext=fontfile='${fontPath}':textfile=location.txt:fontcolor=0x94A3B8:fontsize=28:x=(w-text_w)/2:y=${locationY}:expansion=none`,
      // 4. Khung giá vàng nổi bật
      "drawbox=x=120:y=500:w=840:h=170:color=0x1E293B@0.95:t=fill",
      "drawbox=x=120:y=500:w=840:h=170:color=0xF59E0B@0.85:t=3",
      `drawtext=fontfile='${fontPath}':textfile=price.txt:fontcolor=0xFFD700:fontsize=44:x=(w-text_w)/2:y=535:expansion=none`,
      `drawtext=fontfile='${fontPath}':textfile=discount.txt:fontcolor=0x34C759:fontsize=26:x=(w-text_w)/2:y=605:expansion=none`,
      // 5. Trải nghiệm nổi bật
      `drawtext=fontfile='${fontPath}':textfile=hl_title.txt:fontcolor=0xF8FAFC:fontsize=30:x=130:y=720:expansion=none`,
      `drawtext=fontfile='${fontPath}':textfile=highlights.txt:fontcolor=0xE2E8F0:fontsize=28:line_spacing=22:x=130:y=780:expansion=none`,
      // 6. Đường phân cách và thông tin đơn vị
      "drawbox=x=120:y=1000:w=840:h=2:color=0x334155:t=fill",
      `drawtext=fontfile='${fontPath}':textfile=contact_title.txt:fontcolor=0xF8FAFC:fontsize=30:x=130:y=1040:expansion=none`,
      `drawtext=fontfile='${fontPath}':textfile=contact.txt:fontcolor=0xCBD5E1:fontsize=28:line_spacing=22:x=130:y=1100:expansion=none`,
      // 7. Banner nút kêu gọi hành động (CTA Official Checkout)
      "drawbox=x=120:y=1320:w=840:h=160:color=0x059669@0.95:t=fill",
      "drawbox=x=120:y=1320:w=840:h=160:color=0x34D399:t=2",
      `drawtext=fontfile='${fontPath}':textfile=cta1.txt:fontcolor=white:fontsize=30:x=(w-text_w)/2:y=1355:expansion=none`,
      `drawtext=fontfile='${fontPath}':textfile=cta2.txt:fontcolor=0xDCFCE7:fontsize=${cta2FontSize}:x=(w-text_w)/2:y=1410:expansion=none`,
      `zoompan=z='min(zoom+0.0008,1.04)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${spec.width}x${spec.height}:fps=${spec.fps}`,
    ].join(",");

    const ffmpegArgs = ["-i", "card_bg.jpg"];

    if (hasVoice) {
      ffmpegArgs.push("-i", "card_audio.mp3");
    } else if (!params.skipVoiceover) {
      ffmpegArgs.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    }

    ffmpegArgs.push(
      "-vf",
      vf,
      "-t",
      `${duration}`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      isLowMemoryMode() ? "21" : "17",
      "-threads",
      getFFmpegThreads(),
      ...getX264MemoryArgs(),
      "-pix_fmt",
      "yuv420p"
    );

    if (hasVoice || !params.skipVoiceover) {
      ffmpegArgs.push(
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-b:a",
        "192k",
        "-shortest"
      );
    }

    ffmpegArgs.push("-y", "endcard.mp4");

    await new Promise<void>((resolve, reject) => {
      const exec = getResolvedFFmpegPath();
      const proc = spawn(/*turbopackIgnore: true*/ exec, ffmpegArgs, {
        cwd: tempDir,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let errStr = "";
      let settled = false;
      const timeoutMs = 90_000;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          proc.kill("SIGKILL");
        } catch {}
        reject(new Error(`Tạo End-Card quá thời gian xử lý (${Math.round(timeoutMs / 1000)}s): ${errStr.slice(-300)}`));
      }, timeoutMs);
      timer.unref?.();
      proc.stderr.on("data", (d) => {
        errStr += d.toString();
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        if (code === 0) resolve();
        else reject(new Error(`Tạo End-Card thất bại (${code}): ${errStr.slice(-400)}`));
      });
      proc.on("error", (err) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        reject(err);
      });
    });

    return await fs.readFile(outPath);
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

export interface ComposeChainedVideoInput {
  segmentVideoBuffers: Buffer[];
  voiceoverScript: string;
  textOverlay: TextOverlayConfig;
  targetDurationSec?: number;
  closingImageBuffer?: Buffer;
  tourEndCardInfo?: TourEndCardConfig;
  useMuseAudio?: boolean;
}

/**
 * 4. Hợp nhất chuỗi phân cảnh AI Muse AI + Voiceover + Hình ảnh mờ hiển thị Tour Info ở cuối
 * Nối liền mạch N phân cảnh AI với độ phân giải đồng nhất 1080x1920 30fps.
 */
export async function composeChainedOmniVideo(
  input: ComposeChainedVideoInput
): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "chained-composition-"));

  try {
    // 4.1. Sinh Voiceover audio bằng Edge-TTS làm dự phòng
    const voiceoverPath = path.join(tempDir, "voiceover.mp3");
    let hasEdgeTts = false;
    try {
      await generateVoiceoverAudio(input.voiceoverScript, voiceoverPath);
      hasEdgeTts = true;
    } catch (ttsErr: any) {
      console.warn("[FFmpeg Compositor] Notice: Edge-TTS generation:", ttsErr?.message);
    }

    const targetDuration = Number((input.targetDurationSec || 10).toFixed(1));
    const is10s = targetDuration <= 12;

    // Chuẩn bị danh sách buffer video các phân cảnh
    const clipBuffers = [...input.segmentVideoBuffers];

    // 4.2. Xử lý End-Card: Theo chuẩn 10s Specialist (docs/be1/prompts/system_prompt_ai_tourism_video_10s.md),
    // video 10s cố định KHÔNG dùng poster tĩnh chèn thêm ở cuối mà dùng Shot 4 (Ảnh 4) làm CTA trực tiếp.
    // Poster mờ chỉ áp dụng cho profile dài (>12s) khi có yêu cầu tường minh.
    let hasEndCard = false;
    let endCardDur = 0;
    if (!is10s && input.closingImageBuffer && input.tourEndCardInfo) {
      try {
        endCardDur = 2.0;
        console.log(
          `[FFmpeg Compositor] Tạo phân cảnh kết thúc (End-Card) phủ mờ hiển thị thông tin tour (${endCardDur}s)...`
        );
        const cardBuffer = await createBlurredTourInfoClip({
          imageBuffer: input.closingImageBuffer,
          durationSec: endCardDur,
          info: input.tourEndCardInfo,
          voiceoverText: input.tourEndCardInfo.ctaText,
          skipVoiceover: input.useMuseAudio !== true,
        });
        if (cardBuffer && cardBuffer.length > 1000) {
          clipBuffers.push(cardBuffer);
          hasEndCard = true;
        }
      } catch (cardErr: any) {
        console.warn("[FFmpeg Compositor] End-Card creation notice:", cardErr?.message);
      }
    }

    // Thời lượng tổng video thành phẩm: Đối với video 10s là đúng 10.0s cố định
    const finalTotalDuration = Number((targetDuration + (hasEndCard ? endCardDur : 0)).toFixed(1));

    // 4.3. Chuẩn bị các phân cảnh video cho bước ghép nối
    // Nếu không dùng âm thanh gốc của Muse AI (useMuseAudio !== true), các clip từ createSingleImageMotionClip / trimVideoBuffer / End-Card
    // đã ở sẵn chuẩn 1080x1920 30fps yuv420p nên không cần encode lại lần nữa kèm anullsrc (tiết kiệm 7 lượt encode H.264).
    const normalizedClipPaths: string[] = [];
    let hasAnyNativeAudio = false;
    const wantNativeAudio = input.useMuseAudio === true;

    const spec = getVideoOutputSpec();
    const lowMem = isLowMemoryMode();
    const scaleFont = (px: number) => (lowMem ? Math.max(18, Math.round(px * 0.67)) : px);
    const scaleBorder = (px: number) => (lowMem ? Math.max(6, Math.round(px * 0.67)) : px);
    const scaleOffset = (px: number) => (lowMem ? Math.round(px * 0.67) : px);

    for (let i = 0; i < clipBuffers.length; i++) {
      const rawPath = path.join(tempDir, `raw_seg_${i}.mp4`);
      await fs.writeFile(rawPath, clipBuffers[i]);

      if (!wantNativeAudio) {
        normalizedClipPaths.push(rawPath);
        continue;
      }

      const normPath = path.join(tempDir, `norm_seg_${i}.mp4`);
      const hasAudio = await hasAudioStream(rawPath);
      if (hasAudio) {
        hasAnyNativeAudio = true;
        await runFFmpeg([
          "-i",
          rawPath,
          "-vf",
          `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=increase,crop=${spec.width}:${spec.height},unsharp=3:3:0.55:3:3:0.0,fps=${spec.fps}`,
          "-c:v",
          "libx264",
          "-preset",
          lowMem ? "ultrafast" : "veryfast",
          "-crf",
          lowMem ? "22" : "18",
          "-threads",
          getFFmpegThreads(),
          ...getX264MemoryArgs(),
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-b:a",
          "192k",
          "-y",
          normPath,
        ]);
      } else {
        await runFFmpeg([
          "-i",
          rawPath,
          "-f",
          "lavfi",
          "-i",
          "anullsrc=r=48000:cl=stereo",
          "-vf",
          `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=increase,crop=${spec.width}:${spec.height},unsharp=3:3:0.55:3:3:0.0,fps=${spec.fps}`,
          "-c:v",
          "libx264",
          "-preset",
          lowMem ? "ultrafast" : "veryfast",
          "-crf",
          lowMem ? "22" : "18",
          "-threads",
          getFFmpegThreads(),
          ...getX264MemoryArgs(),
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-b:a",
          "192k",
          "-shortest",
          "-y",
          normPath,
        ]);
      }
      normalizedClipPaths.push(normPath);
    }

    // 4.4. Nối các phân cảnh với hiệu ứng chuyển cảnh mượt (Cinematic Crossfade 0.35s)
    // Nếu dùng âm thanh gốc của Muse AI thì nối cả audio+video qua concat, còn mặc định dùng Crossfade mượt mà
    const mergedVisualPath = path.join(tempDir, "merged_visual.mp4");
    const useNativeAudio = hasAnyNativeAudio && input.useMuseAudio === true;
    if (useNativeAudio) {
      const concatListPath = path.join(tempDir, "concat_list.txt");
      const concatContent = normalizedClipPaths
        .map((p) => `file '${p.replace(/\\/g, "/")}'`)
        .join("\n");
      await fs.writeFile(concatListPath, concatContent);

      await runFFmpeg([
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        concatListPath,
        "-c:v",
        "libx264",
        "-preset",
        lowMem ? "ultrafast" : "veryfast",
        "-crf",
        lowMem ? "22" : "18",
        "-threads",
        getFFmpegThreads(),
        ...getX264MemoryArgs(),
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-b:a",
        "192k",
        "-y",
        mergedVisualPath,
      ]);
    } else {
      await mergeClipsWithCrossfade(normalizedClipPaths, mergedVisualPath, tempDir, 0.35);
    }

    // 4.5. Áp dụng Text Overlay chuẩn 4 hồi với Font đậm tiếng Việt, Viền chữ, Đổ bóng & Fade-in mượt
    const finalOutputPath = path.join(tempDir, "final_composition.mp4");
    const fontPath = getSystemFontPath(true);
    const textShadowStyle = "borderw=2:bordercolor=black@0.85:shadowx=2:shadowy=2:shadowcolor=black@0.75";

    const drawtextFilters: string[] = [];

    if (is10s) {
      // HỒI 1 (0–2.5s): HOOK - Vàng Gold nổi bật
      const act1Raw = input.textOverlay.act1Text || input.textOverlay.hookText;
      if (act1Raw) {
        const cleanAct1 = sanitizeForDrawtext(act1Raw).replace(/'/g, "").replace(/:/g, "\\:");
        const alpha1 = buildAlphaFadeExpr(0, 2.5, 0.25);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanAct1}':fontcolor=0xFFD700:fontsize=${scaleFont(40)}:line_spacing=8:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(12)}:${alpha1}:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,0,2.5)':expansion=none`
        );
      }

      // HỒI 2 (2.5–5.0s): EXPERIENCE - Trắng thanh lịch viền mờ
      const act2Raw = input.textOverlay.act2Text || input.textOverlay.tipText;
      if (act2Raw) {
        const cleanAct2 = sanitizeForDrawtext(act2Raw).replace(/'/g, "").replace(/:/g, "\\:");
        const alpha2 = buildAlphaFadeExpr(2.5, 5.0, 0.25);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanAct2}':fontcolor=white:fontsize=${scaleFont(38)}:line_spacing=8:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(12)}:${alpha2}:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,2.5,5.0)':expansion=none`
        );
      }

      // HỒI 3 (5.0–7.5s): TOUR INFO - Khung xanh đậm viền vàng gold, chốt giá vé rõ ràng
      const act3Raw = input.textOverlay.act3Text || input.textOverlay.priceBadgeText;
      if (act3Raw) {
        const cleanAct3 = sanitizeForDrawtext(act3Raw).replace(/'/g, "").replace(/:/g, "\\:");
        const alpha3 = buildAlphaFadeExpr(5.0, 7.5, 0.25);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanAct3}':fontcolor=0xFFD700:fontsize=${scaleFont(40)}:line_spacing=8:${textShadowStyle}:box=1:boxcolor=0x0B132B@0.85:boxborderw=${scaleBorder(14)}:${alpha3}:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,5.0,7.5)':expansion=none`
        );
      }

      // HỒI 4 (7.5–10.0s): CTA - Nền xanh lá đậm, chữ ngọc bích, hướng dẫn đặt vé chính hãng
      const act4Raw = input.textOverlay.act4Text || input.textOverlay.ctaText || "ĐẶT VÉ CHÍNH HÃNG\nOFFICIAL CHECKOUT: 1900 8888";
      if (act4Raw) {
        const cleanAct4 = sanitizeForDrawtext(act4Raw).replace(/'/g, "").replace(/:/g, "\\:");
        const alpha4 = buildAlphaFadeExpr(7.5, 10.0, 0.25);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanAct4}':fontcolor=0x34D399:fontsize=${scaleFont(38)}:line_spacing=8:${textShadowStyle}:box=1:boxcolor=0x064E3B@0.85:boxborderw=${scaleBorder(14)}:${alpha4}:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,7.5,10.0)':expansion=none`
        );
      }
    } else if (targetDuration >= 25) {
      // Profile 30–45s UGC + Social Commerce: Sử dụng Dynamic Subtitles (3-5 từ/nhịp) trong TikTok/Reels Safe Zone
      const dynamicFilters = buildSafeZoneDynamicSubtitleFilters(
        input.voiceoverScript,
        targetDuration,
        fontPath
      );
      if (dynamicFilters.length > 0) {
        drawtextFilters.push(...dynamicFilters);
      }
    } else {
      // Profile 18s Storytelling
      if (input.textOverlay.hookText) {
        const cleanHook = sanitizeForDrawtext(input.textOverlay.hookText).replace(/'/g, "").replace(/:/g, "\\:");
        const alphaHook = buildAlphaFadeExpr(0, 3, 0.3);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanHook}':fontcolor=0xFFD700:fontsize=${scaleFont(44)}:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(10)}:${alphaHook}:x=(w-text_w)/2:y=(h-text_h)/2-${scaleOffset(100)}:enable='between(t,0,3)':expansion=none`
        );
      }
      if (input.textOverlay.tipText) {
        const cleanTip = sanitizeForDrawtext(input.textOverlay.tipText).replace(/'/g, "").replace(/:/g, "\\:");
        const alphaTip = buildAlphaFadeExpr(3, 7, 0.3);
        drawtextFilters.push(
          `drawtext=fontfile='${fontPath}':text='${cleanTip}':fontcolor=0x34D399:fontsize=${scaleFont(36)}:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(10)}:${alphaTip}:x=(w-text_w)/2:y=h-${scaleOffset(280)}:enable='between(t,3,7)':expansion=none`
        );
      }
      if (!hasEndCard) {
        if (input.textOverlay.priceBadgeText) {
          const cleanPrice = sanitizeForDrawtext(input.textOverlay.priceBadgeText).replace(/'/g, "").replace(/:/g, "\\:");
          const alphaPrice = buildAlphaFadeExpr(11, 15, 0.3);
          drawtextFilters.push(
            `drawtext=fontfile='${fontPath}':text='${cleanPrice}':fontcolor=white:fontsize=${scaleFont(32)}:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(12)}:${alphaPrice}:x=(w-text_w)/2:y=${scaleOffset(120)}:enable='between(t,11,15)':expansion=none`
          );
        }
        if (input.textOverlay.ctaText) {
          const cleanCta = sanitizeForDrawtext(input.textOverlay.ctaText).replace(/'/g, "").replace(/:/g, "\\:");
          const alphaCta = buildAlphaFadeExpr(15, finalTotalDuration, 0.3);
          drawtextFilters.push(
            `drawtext=fontfile='${fontPath}':text='${cleanCta}':fontcolor=0x00FFCC:fontsize=${scaleFont(32)}:${textShadowStyle}:box=1:boxcolor=black@0.68:boxborderw=${scaleBorder(10)}:${alphaCta}:x=(w-text_w)/2:y=h-${scaleOffset(180)}:enable='gte(t,15)':expansion=none`
          );
        }
      }
    }

    // Bộ lọc màu ấm (Warm Golden LUT 5600K) + tpad bù thời lượng chuyển cảnh xfade
    const warmGoldenFilter = "tpad=stop_mode=clone:stop_duration=2.5,eq=contrast=1.05:brightness=0.01:saturation=1.10,colorbalance=rs=0.05:gs=0.02:bs=-0.04:rm=0.05:gm=0.02:bm=-0.04";
    const filterParts = [warmGoldenFilter, ...drawtextFilters];
    const vfFilters = filterParts.join(",");
    const finalPreset = lowMem ? "ultrafast" : "superfast";
    const finalCrf = lowMem ? "24" : "22";
    const finalMaxrate = lowMem ? "2000k" : "3200k";
    const finalBufsize = lowMem ? "4000k" : "6400k";

    // 4.6. Ghép visual + audio chất lượng cao
    if (useNativeAudio) {
      console.log("[FFmpeg Compositor] Giữ nguyên âm thanh giọng đọc & hiệu ứng từ Muse AI...");
      await runFFmpeg([
        "-i",
        mergedVisualPath,
        "-filter_complex",
        `[0:v]${vfFilters}[vout]`,
        "-map",
        "[vout]",
        "-map",
        "0:a",
        "-t",
        `${finalTotalDuration}`,
        "-c:v",
        "libx264",
        "-preset",
        finalPreset,
        "-crf",
        finalCrf,
        "-maxrate",
        finalMaxrate,
        "-bufsize",
        finalBufsize,
        "-threads",
        getFFmpegThreads(),
        ...getX264MemoryArgs(),
        "-profile:v",
        "high",
        "-level",
        "4.2",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-y",
        finalOutputPath,
      ]);
    } else if (hasEdgeTts) {
      console.log("[FFmpeg Compositor] Hòa âm thuyết minh Edge-TTS 48kHz + Ambient Travel BGM & Auto-Tempo...");
      const voiceDur = await getMediaDurationSec(voiceoverPath);
      const bgmPath = path.join(tempDir, "ambient_bgm.mp4");
      const hasBgm = await synthesizeAmbientTravelBgm(bgmPath, finalTotalDuration);
      const { audioFilter, outLabel } = buildVoiceAndBgmAudioFilter(
        voiceDur,
        finalTotalDuration,
        hasBgm,
        1,
        2
      );

      const finalArgs = ["-i", mergedVisualPath, "-i", voiceoverPath];
      if (hasBgm) {
        finalArgs.push("-i", bgmPath);
      }
      finalArgs.push(
        "-filter_complex",
        `[0:v]${vfFilters}[vout];${audioFilter}`,
        "-map",
        "[vout]",
        "-map",
        outLabel,
        "-t",
        `${finalTotalDuration}`,
        "-c:v",
        "libx264",
        "-preset",
        finalPreset,
        "-crf",
        finalCrf,
        "-maxrate",
        finalMaxrate,
        "-bufsize",
        finalBufsize,
        "-threads",
        getFFmpegThreads(),
        ...getX264MemoryArgs(),
        "-profile:v",
        "high",
        "-level",
        "4.2",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-y",
        finalOutputPath
      );

      await runFFmpeg(finalArgs);
    } else {
      await runFFmpeg([
        "-i",
        mergedVisualPath,
        "-filter_complex",
        `[0:v]${vfFilters}[vout]`,
        "-map",
        "[vout]",
        "-t",
        `${finalTotalDuration}`,
        "-c:v",
        "libx264",
        "-preset",
        finalPreset,
        "-crf",
        finalCrf,
        "-maxrate",
        finalMaxrate,
        "-bufsize",
        finalBufsize,
        "-threads",
        getFFmpegThreads(),
        ...getX264MemoryArgs(),
        "-profile:v",
        "high",
        "-level",
        "4.2",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-movflags",
        "+faststart",
        "-y",
        finalOutputPath,
      ]);
    }

    return await fs.readFile(finalOutputPath);
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

export const composeChainedMuseVideo = composeChainedOmniVideo;
