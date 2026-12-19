import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockFile = {
  id: 'file-1',
  name: 'report.pdf',
  size: 2048,
  ownerId: 'user-1',
  storageKey: 'uploads/user-1/report.pdf',
};

const store = {
  files: [] as typeof mockFile[],
  deleted: [] as string[],
};

const deleteObject = vi.fn(async (key: string) => {
  store.deleted.push(key);
});

const findFileById = vi.fn(async (id: string) =>
  store.files.find((f) => f.id === id) ?? null,
);

const deleteFileRecord = vi.fn(async (id: string) => {
  store.files = store.files.filter((f) => f.id !== id);
});

const getStorageUsage = vi.fn(async (ownerId: string) => {
  const used = store.files
    .filter((f) => f.ownerId === ownerId)
    .reduce((sum, f) => sum + f.size, 0);
  return { used, quota: 10 * 1024 * 1024 };
});

vi.mock('@/lib/files', () => ({
  deleteObject,
  findFileById,
  deleteFileRecord,
  getStorageUsage,
}));

import { deleteFile, getQuota } from '@/lib/files';

describe('files dashboard: storage quota and deletion', () => {
  beforeEach(() => {
    store.files = [{ ...mockFile }];
    store.deleted = [];
    vi.clearAllMocks();
  });

  it('reports current storage usage against the quota', async () => {
    const { used, quota } = await getQuota('user-1');
    expect(used).toBe(2048);
    expect(quota).toBe(10 * 1024 * 1024);
    expect(used).toBeLessThanOrEqual(quota);
  });

  it('deletes the stored object and removes the file record', async () => {
    const result = await deleteFile('file-1', 'user-1');
    expect(result).toEqual({ ok: true });
    expect(deleteObject).toHaveBeenCalledWith('uploads/user-1/report.pdf');
    expect(deleteFileRecord).toHaveBeenCalledWith('file-1');
    expect(store.files).toHaveLength(0);
    expect(store.deleted).toContain('uploads/user-1/report.pdf');
  });

  it('rejects deletion when the file does not exist', async () => {
    const result = await deleteFile('missing', 'user-1');
    expect(result).toEqual({ ok: false, error: 'not_found' });
    expect(deleteObject).not.toHaveBeenCalled();
    expect(deleteFileRecord).not.toHaveBeenCalled();
  });

  it('rejects deletion when the caller does not own the file', async () => {
    const result = await deleteFile('file-1', 'user-2');
    expect(result).toEqual({ ok: false, error: 'forbidden' });
    expect(deleteObject).not.toHaveBeenCalled();
    expect(deleteFileRecord).not.toHaveBeenCalled();
    expect(store.files).toHaveLength(1);
  });
});
