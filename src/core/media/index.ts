// Media service: probing, Eagle-rule thumbnails, palettes, previews and hashes.
// All decoding happens in vips/ffmpeg subprocesses (see exec.ts); nothing here imports electron.

import { resolve } from 'node:path';
import type { MediaContext } from './context';
import { Runner } from './exec';
import { isBrowserViewable } from './formats';
import { md5File, dhashOf } from './hash';
import { paletteOf } from './palette';
import { decodeRgb } from './pixels';
import { previewOf } from './preview';
import { probeFile, type ProbeResult } from './probe';
import { makeThumbnail } from './thumbnail';

interface MediaServiceOptions {
  cacheDir: string;
  /** Subprocesses running at once (default 6). */
  concurrency?: number;
  /** Kill an image tool after this long (default 30 s). */
  imageTimeoutMs?: number;
  /** Kill ffmpeg/ffprobe after this long (default 60 s). */
  videoTimeoutMs?: number;
}

export type MediaService = ReturnType<typeof createMediaService>;

export function createMediaService(opts: MediaServiceOptions) {
  const ctx: MediaContext = {
    runner: new Runner(Math.max(1, opts.concurrency ?? 6)),
    cacheDir: resolve(opts.cacheDir),
    imageTimeoutMs: opts.imageTimeoutMs ?? 30_000,
    videoTimeoutMs: opts.videoTimeoutMs ?? 60_000,
    previewJobs: new Map(),
    previewFailures: new Map(),
  };
  return {
    probe: (path: string) => probeFile(ctx, resolve(path)),
    /** Eagle-rule thumbnail: WebP q75, short edge 320 (480 some types). `force`: skip the "show
     *  the original" rules (bookmark screenshots). */
    makeThumbnail: (src: string, probe: ProbeResult, size?: number, o?: { force?: boolean }) =>
      makeThumbnail(ctx, resolve(src), probe, size, o),
    /** Eagle palette from the thumbnail (or the original when noThumbnail). `dims`: the image's
     *  upright size when the caller already knows it (saves a header read). */
    palette: (imagePath: string, dims?: { width: number; height: number }) =>
      paletteOf(ctx, resolve(imagePath), dims),
    /** Browser-viewable large rendition for formats Chromium can't show (HEIC, PSD, TIFF, RAW...). Cached. */
    preview: (src: string, cacheKey: string, maxEdge?: number) =>
      previewOf(ctx, resolve(src), cacheKey, maxEdge),
    /** 64-bit perceptual hash (dHash) as 16 hex chars. */
    dhash: (imagePath: string) => dhashOf(ctx, resolve(imagePath)),
    /** Streamed md5 of the file. Aborting stops the read and rejects with the abort reason. */
    md5: (path: string, signal?: AbortSignal) => md5File(resolve(path), signal),
    /** The picture squeezed to exactly w x h, as RGB bytes (transparency flattened onto white). */
    rgb: (imagePath: string, w: number, h: number) => decodeRgb(ctx, resolve(imagePath), w, h),
    isBrowserViewable,
    close: () => ctx.runner.close(),
  };
}

export type { ThumbnailResult } from './thumbnail';
export type { ProbeResult } from './probe';
