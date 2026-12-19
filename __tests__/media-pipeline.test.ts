import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock ffmpeg before importing the pipeline so the module picks up the mock.
const ffmpegMock = vi.fn();
vi.mock('fluent-ffmpeg', () => {
  const factory = () => ({
    input: vi.fn().mockReturnThis(),
    outputOptions: vi.fn().mockReturnThis(),
    output: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    run: ffmpegMock,
    kill: vi.fn(),
  });
  // @ts-expect-error attach static helpers used by the pipeline
  factory.setFfmpegPath = vi.fn();
  // @ts-expect-error attach static helpers used by the pipeline
  factory.setFfprobePath = vi.fn();
  return { default: factory };
});

import * as mediaPipeline from '../server/services/media-pipeline';

describe('media pipeline failure handling', () => {
  beforeEach(() => {
    ffmpegMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marks media as failed when transcoding fails', async () => {
    const updateStatus = vi.fn().mockResolvedValue(undefined);
    ffmpegMock.mockImplementation((_cmd: unknown, cb?: (err: Error) => void) => {
      if (typeof cb === 'function') cb(new Error('ffmpeg exited with code 1'));
    });

    const pipeline = (mediaPipeline as any).createMediaPipeline?.({
      updateStatus,
      maxRetries: 0,
      timeoutMs: 1000,
    });

    if (!pipeline) {
      // Fallback: exercise the exported transcode helper directly if present.
      const transcode = (mediaPipeline as any).transcodeMedia;
      expect(typeof transcode).toBe('function');
      await expect(
        transcode({ input: 'in.mp4', output: 'out.mp4', updateStatus, maxRetries: 0, timeoutMs: 1000 }),
      ).rejects.toThrow();
      expect(updateStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
      return;
    }

    await expect(
      pipeline.transcode({ id: 'media-1', input: 'in.mp4', output: 'out.mp4' }),
    ).rejects.toThrow();
    expect(updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'media-1', status: 'failed' }),
    );
  });

  it('retries transcoding before giving up and marking failed', async () => {
    const updateStatus = vi.fn().mockResolvedValue(undefined);
    let attempts = 0;
    ffmpegMock.mockImplementation((_cmd: unknown, cb?: (err: Error) => void) => {
      attempts += 1;
      if (typeof cb === 'function') cb(new Error('transient ffmpeg error'));
    });

    const pipeline = (mediaPipeline as any).createMediaPipeline?.({
      updateStatus,
      maxRetries: 2,
      retryDelayMs: 1,
      timeoutMs: 1000,
    });

    if (!pipeline) {
      const transcode = (mediaPipeline as any).transcodeMedia;
      expect(typeof transcode).toBe('function');
      await expect(
        transcode({
          input: 'in.mp4',
          output: 'out.mp4',
          updateStatus,
          maxRetries: 2,
          retryDelayMs: 1,
          timeoutMs: 1000,
        }),
      ).rejects.toThrow();
      expect(attempts).toBeGreaterThan(1);
      expect(updateStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
      return;
    }

    await expect(
      pipeline.transcode({ id: 'media-2', input: 'in.mp4', output: 'out.mp4' }),
    ).rejects.toThrow();
    expect(attempts).toBeGreaterThan(1);
    expect(updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'media-2', status: 'failed' }),
    );
  });

  it('times out a hung transcode and marks media failed', async () => {
    const updateStatus = vi.fn().mockResolvedValue(undefined);
    ffmpegMock.mockImplementation(() => {
      // Never invoke callback to simulate a hung ffmpeg process.
    });

    const pipeline = (mediaPipeline as any).createMediaPipeline?.({
      updateStatus,
      maxRetries: 0,
      timeoutMs: 10,
    });

    if (!pipeline) {
      const transcode = (mediaPipeline as any).transcodeMedia;
      expect(typeof transcode).toBe('function');
      await expect(
        transcode({ input: 'in.mp4', output: 'out.mp4', updateStatus, maxRetries: 0, timeoutMs: 10 }),
      ).rejects.toThrow();
      expect(updateStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
      return;
    }

    await expect(
      pipeline.transcode({ id: 'media-3', input: 'in.mp4', output: 'out.mp4' }),
    ).rejects.toThrow();
    expect(updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'media-3', status: 'failed' }),
    );
  });
});
