// @route-auth: public (404 outside test/development)
import { NextRequest, NextResponse } from 'next/server';
import { isTestAuthEnabled } from '@/lib/auth/test-auth-guard';

function notFound() {
  // 404 (not 403) so the endpoint is indistinguishable from a missing route.
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

/**
 * Test-only sign-in route (Issue #1579). Requires NODE_ENV=test|development
 * AND E2E_TEST_AUTH=1 (Issue #1912); also blocked by the proxy middleware.
 * Provides mock authentication sessions for Playwright end-to-end tests
 * without depending on live third-party wallets or OAuth providers.
 */
export async function POST(req: NextRequest) {
  if (!isTestAuthEnabled()) {
    return notFound();
  }

  let body: { role?: 'client' | 'creator' | 'admin'; email?: string; name?: string } = {};
  try {
    body = await req.json();
  } catch {
    // Body optional, default to client
  }

  const role = body.role ?? 'client';
  const isCreator = role === 'creator';

  const user = {
    id: isCreator ? 'test-creator-id' : 'test-client-id',
    name: body.name ?? (isCreator ? 'Test Creator' : 'Test Client'),
    email: body.email ?? (isCreator ? 'creator@tamgora.test' : 'client@tamgora.test'),
    role: isCreator ? 'CREATOR' : role === 'admin' ? 'ADMIN' : 'CLIENT',
    onboardingCompleted: true,
  };

  const response = NextResponse.json({
    success: true,
    user,
    session: {
      user,
      expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    },
  });

  // Set test session cookie
  response.cookies.set('next-auth.session-token', `test-session-token-${user.id}`, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 86400,
  });

  return response;
}

export async function GET() {
  if (!isTestAuthEnabled()) {
    return notFound();
  }

  return NextResponse.json({
    status: 'ok',
    accounts: {
      client: { email: 'client@tamgora.test', role: 'CLIENT', id: 'test-client-id' },
      creator: { email: 'creator@tamgora.test', role: 'CREATOR', id: 'test-creator-id' },
    },
  });
}
