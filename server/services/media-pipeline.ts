import crypto from 'node:crypto';
import type { Prisma } from '@/lib/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { getMediaDeliveryUrl } from '@/lib/media/cloudfront-signer';
import {
  buildMasterPlaylist,
  rewriteManifestWithSignedUrls,
  type HlsRenditionOutput,
} from '@/lib/media/hls';
import {
  getTranscoderBackend,
  type TranscoderBackend,
} from '@/lib/media/transcoder';
import type { ThumbnailFramePlan } from '@/lib/media/thumbnails';

/**
 * Media transcoding pipeline service & progress tracking state machine (#1770).
 */

export type MediaAssetStatus =
  | 'QUEUED'
  | 'PROBING'
  | 'TRANSCODING'
  | 'THUMBNAILS'
  | 'UPLOADING'
  | 'READY'
  | 'FAILED';

export interface MediaAssetRecord {
  id: string;
  ownerId: string;
  sourceKey: string;
  contentType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  status: MediaAssetStatus;
  progress: number;
  backend: 'ffmpeg' | 'mediaconvert';
  externalJobId: string | null;
  masterPlaylistKey: string | null;
  renditions: HlsRenditionOutput[] | null;
  posterKey: string | null;
  thumbnailKeys: ThumbnailFramePlan[] | null;
  thumbnailsVttKey: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

const VALID_TRANSITIONS: Record<MediaAssetStatus, readonly MediaAssetStatus[]> = {
  QUEUED: ['QUEUED', 'PROBING', 'TRANSCODING', 'FAILED'],
  PROBING: ['PROBING', 'TRANSCODING', 'FAILED'],
  TRANSCODING: ['TRANSCODING', 'THUMBNAILS', 'UPLOADING', 'READY', 'FAILED'],
  THUMBNAILS: ['THUMBNAILS', 'UPLOADING', 'FAILED'],
  UPLOADING: ['UPLOADING', 'READY', 'FAILED'],
  READY: ['READY'],
  FAILED: ['QUEUED', 'FAILED'],
};

export function canTransitionMediaStatus(
  from: MediaAssetStatus,
  to: MediaAssetStatus,
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

const STAGE_RANGES: Record<'PROBING' | 'TRANSCODING' | 'THUMBNAILS' | 'UPLOADING', [number, number]> = {
  PROBING: [0, 5],
  TRANSCODING: [5, 80],
  THUMBNAILS: [80, 90],
  UPLOADING: [90, 100],
};

/**
 * Map a stage-local percentage (0..100) into weighted overall pipeline progress (0..100).
 */
export function computeWeightedProgress(
  stage: 'PROBING' | 'TRANSCODING' | 'THUMBNAILS' | 'UPLOADING',
  stagePercent: number,
): number {
  const [min, max] = STAGE_RANGES[stage];
  const clamped = Math.min(100, Math.max(0, stagePercent));
  return Math.round(min + ((max - min) * clamped) / 100);
}

export interface MediaAssetStore {
  create(input: Omit<MediaAssetRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<MediaAssetRecord>;
  findById(id: string): Promise<MediaAssetRecord | null>;
  findByExternalJobId(externalJobId: string): Promise<MediaAssetRecord | null>;
  listQueued(limit: number): Promise<MediaAssetRecord[]>;
  update(id: string, patch: Partial<MediaAssetRecord>): Promise<MediaAssetRecord>;
}

function mapPrismaAsset(row: {
  id: string;
  ownerId: string;
  sourceKey: string;
  contentType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  status: string;
  progress: number;
  backend: string;
  externalJobId: string | null;
  masterPlaylistKey: string | null;
  renditions: unknown;
  posterKey: string | null;
  thumbnailKeys: unknown;
  thumbnailsVttKey: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}): MediaAssetRecord {
  return {
    ...row,
    status: row.status as MediaAssetStatus,
    backend: row.backend === 'mediaconvert' ? 'mediaconvert' : 'ffmpeg',
    renditions: (row.renditions as HlsRenditionOutput[] | null) ?? null,
    thumbnailKeys: (row.thumbnailKeys as ThumbnailFramePlan[] | null) ?? null,
  };
}

export class PrismaMediaAssetStore implements MediaAssetStore {
  async create(
    input: Omit<MediaAssetRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<MediaAssetRecord> {
    const row = await prisma.mediaAsset.create({
      data: {
        ownerId: input.ownerId,
        sourceKey: input.sourceKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        durationSeconds: input.durationSeconds,
        width: input.width,
        height: input.height,
        status: input.status,
        progress: input.progress,
        backend: input.backend,
        externalJobId: input.externalJobId,
        masterPlaylistKey: input.masterPlaylistKey,
        renditions: (input.renditions ?? undefined) as Prisma.InputJsonValue | undefined,
        posterKey: input.posterKey,
        thumbnailKeys: (input.thumbnailKeys ?? undefined) as Prisma.InputJsonValue | undefined,
        thumbnailsVttKey: input.thumbnailsVttKey,
        errorMessage: input.errorMessage,
        completedAt: input.completedAt,
      },
    });
    return mapPrismaAsset(row);
  }

  async findById(id: string): Promise<MediaAssetRecord | null> {
    const row = await prisma.mediaAsset.findUnique({ where: { id } });
    return row ? mapPrismaAsset(row) : null;
  }

  async findByExternalJobId(externalJobId: string): Promise<MediaAssetRecord | null> {
    const row = await prisma.mediaAsset.findFirst({ where: { externalJobId } });
    return row ? mapPrismaAsset(row) : null;
  }

  async listQueued(limit: number): Promise<MediaAssetRecord[]> {
    const rows = await prisma.mediaAsset.findMany({
      where: { status: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(mapPrismaAsset);
  }

  async update(id: string, patch: Partial<MediaAssetRecord>): Promise<MediaAssetRecord> {
    const row = await prisma.mediaAsset.update({
      where: { id },
      data: {
        ...(patch.durationSeconds !== undefined ? { durationSeconds: patch.durationSeconds } : {}),
        ...(patch.width !== undefined ? { width: patch.width } : {}),
        ...(patch.height !== undefined ? { height: patch.height } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.progress !== undefined ? { progress: patch.progress } : {}),
        ...(patch.backend !== undefined ? { backend: patch.backend } : {}),
        ...(patch.externalJobId !== undefined ? { externalJobId: patch.externalJobId } : {}),
        ...(patch.masterPlaylistKey !== undefined ? { masterPlaylistKey: patch.masterPlaylistKey } : {}),
        ...(patch.renditions !== undefined
          ? { renditions: patch.renditions as unknown as Prisma.InputJsonValue }
          : {}),
        ...(patch.posterKey !== undefined ? { posterKey: patch.posterKey } : {}),
        ...(patch.thumbnailKeys !== undefined
          ? { thumbnailKeys: patch.thumbnailKeys as unknown as Prisma.InputJsonValue }
          : {}),
        ...(patch.thumbnailsVttKey !== undefined ? { thumbnailsVttKey: patch.thumbnailsVttKey } : {}),
        ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}),
        ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt } : {}),
      },
    });
    return mapPrismaAsset(row);
  }
}

export class InMemoryMediaAssetStore implements MediaAssetStore {
  private readonly items = new Map<string, MediaAssetRecord>();

  async create(
    input: Omit<MediaAssetRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<MediaAssetRecord> {
    const now = new Date();
    const record: MediaAssetRecord = {
      ...input,
      id: `media_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(record.id, record);
    return record;
  }

  async findById(id: string): Promise<MediaAssetRecord | null> {
    return this.items.get(id) ?? null;
  }

  async findByExternalJobId(externalJobId: string): Promise<MediaAssetRecord | null> {
    for (const item of this.items.values()) {
      if (item.externalJobId === externalJobId) return item;
    }
    return null;
  }

  async listQueued(limit: number): Promise<MediaAssetRecord[]> {
    return [...this.items.values()]
      .filter((item) => item.status === 'QUEUED')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }

  async update(id: string, patch: Partial<MediaAssetRecord>): Promise<MediaAssetRecord> {
    const existing = this.items.get(id);
    if (!existing) {
      throw new Error(`Media asset ${id} not found`);
    }
    const updated: MediaAssetRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.items.set(id, updated);
    return updated;
  }
}

export interface TranscodeRetryOptions {
  /** Maximum number of attempts (including the first). Defaults to 3. */
  maxAttempts?: number;
  /** Per-attempt timeout in milliseconds. Defaults to 30 minutes. */
  timeoutMs?: number;
  /** Base delay between retries in milliseconds. Defaults to 1000. */
  retryDelayMs?: number;
}

const DEFAULT_TRANSCODE_RETRY: Required<TranscodeRetryOptions> = {
  maxAttempts: 3,
  timeoutMs: 30 * 60 * 1000,
  retryDelayMs: 1000,
};

export class TranscodeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Transcoding timed out after ${timeoutMs}ms`);
    this.name = 'TranscodeTimeoutError';
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TranscodeTimeoutError(timeoutMs)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a transcoding operation with a per-attempt timeout and bounded retries.
 * Throws the last error if all attempts fail.
 */
export async function runWithTimeoutAndRetry<T>(
  operation: () => Promise<T>,
  options: TranscodeRetryOptions = {},
): Promise<T> {
  const { maxAttempts, timeoutMs, retryDelayMs } = {
    ...DEFAULT_TRANSCODE_RETRY,
    ...options,
  };
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await withTimeout(operation(), timeoutMs);
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await delay(retryDelayMs * attempt);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Transition a media asset to FAILED, recording the error message and completion time.
 * Safe to call from any non-terminal status; READY assets are left untouched.
 */
export async function markMediaAssetFailed(
  store: MediaAssetStore,
  assetId: string,
  error: unknown,
): Promise<MediaAssetRecord | null> {
  const asset = await store.findById(assetId);
  if (!asset) return null;
  if (asset.status === 'READY' || asset.status === 'FAILED') return asset;
  const message = error instanceof Error ? error.message : String(error);
  return store.update(assetId, {
    status: 'FAILED',
    errorMessage: message,
    completedAt: new Date(),
  });
}

export interface TranscodeAssetOptions extends TranscodeRetryOptions {
  /** Optional transcoder backend override (defaults to getTranscoderBackend()). */
  backend?: TranscoderBackend;
}

/**
 * Transcode a queued media asset end-to-end with timeout, retry, and failure handling.
 * On any unrecoverable error the asset is transitioned to FAILED so it never stays stuck
 * in a processing state.
 */
export async function transcodeMediaAsset(
  store: MediaAssetStore,
  assetId: string,
  options: TranscodeAssetOptions = {},
): Promise<MediaAssetRecord> {
  const asset = await store.findById(assetId);
  if (!asset) {
    throw new Error(`Media asset ${assetId} not found`);
  }
  if (asset.status === 'READY') {
    return asset;
  }

  const backend = options.backend ?? getTranscoderBackend();

  try {
    if (canTransitionMediaStatus(asset.status, 'PROBING')) {
      await store.update(assetId, { status: 'PROBING', progress: computeWeightedProgress('PROBING', 0) });
    }

    const probe = await runWithTimeoutAndRetry(
      () => backend.probe(asset.sourceKey),
      options,
    );
    await store.update(assetId, {
      durationSeconds: probe.durationSeconds,
      width: probe.width,
      height: probe.height,
      status: 'TRANSCODING',
      progress: computeWeightedProgress('TRANSCODING', 0),
    });

    const renditions = await runWithTimeoutAndRetry(
      () => backend.transcode(asset.sourceKey, probe),
      options,
    );
    await store.update(assetId, {
      renditions,
      status: 'THUMBNAILS',
      progress: computeWeightedProgress('THUMBNAILS', 0),
    });

    const thumbnails = await runWithTimeoutAndRetry(
      () => backend.generateThumbnails(asset.sourceKey, probe),
      options,
    );
    await store.update(assetId, {
      thumbnailKeys: thumbnails,
      status: 'UPLOADING',
      progress: computeWeightedProgress('UPLOADING', 0),
    });

    const masterPlaylistKey = buildMasterPlaylist(renditions);
    const signed = rewriteManifestWithSignedUrls(masterPlaylistKey, (key) =>
      getMediaDeliveryUrl(key),
    );

    return store.update(assetId, {
      masterPlaylistKey: signed,
      status: 'READY',
      progress: 100,
      errorMessage: null,
      completedAt: new Date(),
    });
  } catch (err) {
    const failed = await markMediaAssetFailed(store, assetId, err);
    if (failed) return failed;
    throw err;
  }
}
