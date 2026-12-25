// @route-auth: session
import { NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth/auth';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/server/services/authorization';
import { computeProfileCompletion } from '@/lib/profile-completion';

export async function GET() {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const user = requireAuth({ user: session.user });

  const profile = await prisma.creatorProfile.findUnique({
    where: { userId: user.id },
    select: {
      displayName: true,
      avatar: true,
      bio: true,
      skills: true,
      portfolio: true,
      githubUrl: true,
      linkedinUrl: true,
      verified: true,
    },
  });

  if (!profile) {
    return NextResponse.json(computeProfileCompletion({}));
  }

  return NextResponse.json(computeProfileCompletion(profile));
}
