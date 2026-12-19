import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { deleteStoredFile } from '@/lib/storage';

const deleteFileSchema = z.object({
  fileId: z.string().min(1),
});

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const files = await prisma.file.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'desc' },
  });

  const usedBytes = files.reduce((total, file) => total + (file.size ?? 0), 0);
  const quotaBytes = session.user.storageQuotaBytes ?? 0;

  return NextResponse.json({
    files,
    storage: {
      usedBytes,
      quotaBytes,
      remainingBytes: Math.max(quotaBytes - usedBytes, 0),
    },
  });
}

export async function DELETE(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = deleteFileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const file = await prisma.file.findUnique({
    where: { id: parsed.data.fileId },
  });

  if (!file || file.userId !== session.user.id) {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }

  try {
    await deleteStoredFile(file.storageKey);
  } catch (error) {
    console.error('Failed to delete stored file', error);
    return NextResponse.json(
      { error: 'Failed to delete stored file' },
      { status: 500 }
    );
  }

  await prisma.file.delete({ where: { id: file.id } });

  return NextResponse.json({ success: true, fileId: file.id });
}
