import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminStats } from '@/lib/services/admin-service';
import { requireAdmin } from '@/lib/auth/admin-roles';

const querySchema = z.object({
  refresh: z.enum(['true', 'false']).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = querySchema.safeParse({
    refresh: request.nextUrl.searchParams.get('refresh') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const stats = await getAdminStats({ bypassCache: parsed.data.refresh === 'true' });
    return NextResponse.json(stats, {
      headers: { 'Cache-Control': 'private, max-age=60' },
    });
  } catch (error) {
    console.error('Failed to load admin stats', error);
    return NextResponse.json({ error: 'Failed to load admin stats' }, { status: 500 });
  }
}
