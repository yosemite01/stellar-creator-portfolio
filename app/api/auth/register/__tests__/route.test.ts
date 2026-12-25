import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../route';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock('@/lib/auth/config', () => ({
  hashPassword: vi.fn((pwd) => `hashed_${pwd}`),
}));

import { prisma } from '@/lib/prisma';

function turnstileReplies(success: boolean) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () => new Response(JSON.stringify({ success }), { headers: { 'content-type': 'application/json' } }),
  );
}

let ipCounter = 0;
function registerRequest(body: Record<string, unknown>) {
  ipCounter += 1;
  return new NextRequest('http://localhost:3000/api/auth/register', {
    method: 'POST',
    headers: { 'x-forwarded-for': `198.51.100.${ipCounter}` },
    body: JSON.stringify(body),
  });
}

describe('POST /api/auth/register', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret';
  });

  it('422s on invalid input (short password, bad email)', async () => {
    const res = await POST(registerRequest({ email: 'not-an-email', password: '123' }));
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.error).toBe('Invalid input');
  });

  it('403s when Turnstile verification fails', async () => {
    turnstileReplies(false);
    const res = await POST(
      registerRequest({ email: 'bot@example.com', password: 'password123', turnstileToken: 'bad' }),
    );
    expect(res.status).toBe(403);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('fails closed when TURNSTILE_SECRET_KEY is unset', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const fetchSpy = turnstileReplies(true);
    const res = await POST(
      registerRequest({ email: 'nosecret@example.com', password: 'password123', turnstileToken: 'tok' }),
    );
    expect(res.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('answers a duplicate email exactly like a new one, without creating a user', async () => {
    turnstileReplies(true);
    (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'existing-id' });
    const res = await POST(
      registerRequest({ email: 'test@example.com', password: 'password123', turnstileToken: 'tok' }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('creates an unverified user with a hashed password on valid input', async () => {
    turnstileReplies(true);
    (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (prisma.user.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'new-user-id' });

    const res = await POST(
      registerRequest({
        email: 'newuser@example.com',
        password: 'password123',
        name: 'New User',
        turnstileToken: 'tok',
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'newuser@example.com',
          password: 'hashed_password123',
          name: 'New User',
          emailVerified: null,
        }),
      }),
    );
  });

  it('rate limits repeated attempts for the same email', async () => {
    turnstileReplies(true);
    (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'existing-id' });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await POST(
        registerRequest({ email: 'spam@example.com', password: 'password123', turnstileToken: 'tok' }),
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });
});
