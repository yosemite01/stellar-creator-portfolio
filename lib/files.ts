import { z } from 'zod';

export const MAX_STORAGE_BYTES = 100 * 1024 * 1024; // 100 MB default quota

export interface StoredFile {
  id: string;
  ownerId: string;
  name: string;
  size: number;
  storageKey: string;
  createdAt: string;
}

export interface StorageQuota {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  fileCount: number;
}

export interface FileStore {
  listByOwner(ownerId: string): Promise<StoredFile[]>;
  findById(id: string): Promise<StoredFile | null>;
  deleteById(id: string): Promise<void>;
  deleteObject(storageKey: string): Promise<void>;
}

export const deleteFileSchema = z.object({
  fileId: z.string().min(1, 'fileId is required'),
});

export type DeleteFileInput = z.infer<typeof deleteFileSchema>;

export class FileNotFoundError extends Error {
  constructor(message = 'File not found') {
    super(message);
    this.name = 'FileNotFoundError';
  }
}

export class FileForbiddenError extends Error {
  constructor(message = 'You do not have access to this file') {
    super(message);
    this.name = 'FileForbiddenError';
  }
}

export function computeQuota(
  files: StoredFile[],
  limitBytes: number = MAX_STORAGE_BYTES,
): StorageQuota {
  const usedBytes = files.reduce((total, file) => total + Math.max(0, file.size), 0);
  return {
    usedBytes,
    limitBytes,
    remainingBytes: Math.max(0, limitBytes - usedBytes),
    fileCount: files.length,
  };
}

export async function getStorageQuota(
  store: FileStore,
  ownerId: string,
  limitBytes: number = MAX_STORAGE_BYTES,
): Promise<StorageQuota> {
  const files = await store.listByOwner(ownerId);
  return computeQuota(files, limitBytes);
}

export async function deleteOwnedFile(
  store: FileStore,
  ownerId: string,
  input: DeleteFileInput,
): Promise<{ id: string }> {
  const parsed = deleteFileSchema.parse(input);
  const file = await store.findById(parsed.fileId);
  if (!file) {
    throw new FileNotFoundError();
  }
  if (file.ownerId !== ownerId) {
    throw new FileForbiddenError();
  }
  await store.deleteObject(file.storageKey);
  await store.deleteById(file.id);
  return { id: file.id };
}
