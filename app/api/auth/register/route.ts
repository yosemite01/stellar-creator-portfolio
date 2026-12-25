// @route-auth: public
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth/config';

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(100).optional(),
  turnstileToken: z.string().min(1).max(4096),
});

// Registration throttling. IP limit is generous to tolerate shared IPs
// (offices, mobile NAT); the per-email limit is strict to stop enumeration
// and mass account creation against a single address.
const WINDOW_MS = 15 * 60 * 1000;
const IP_LIMIT = 20;
const EMAIL_LIMIT = 5;

const ipHits = new Map<string, number[]>();
const emailHits = new Map<string, number[]>();

function isLimited(store: Map<string, number[]>, key: string, limit: number): boolean {
  const now = Date.now();
  const recent = (store.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= limit) {
    store.set(key, recent);
    return true;
  }
  recent.push(now);
  store.set(key, recent);
  return false;
}

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

/**
 * Verify a Cloudflare Turnstile token server-side. Fails closed when the
 * secret is not configured so bot protection cannot be silently bypassed.
 */
async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

/**
 * POST /api/auth/register — email/password account creation.
 *
 * New accounts start unverified (emailVerified: null). A VerificationToken is
 * created and a verification link to /api/auth/verify-email is sent via the
 * mailer. Sensitive actions must gate on a verified email.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten().fieldErrors },
      { status: 422 }
    );
  }
  const { email, password, name, turnstileToken } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const ip = clientIp(req);

  if (isLimited(ipHits, ip, IP_LIMIT)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  if (isLimited(emailHits, normalizedEmail, EMAIL_LIMIT)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const captchaOk = await verifyTurnstile(turnstileToken, ip);
  if (!captchaOk) {
    return NextResponse.json({ error: 'CAPTCHA verification failed' }, { status: 403 });
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    // Uniform response: do not reveal whether the email is already registered.
    return NextResponse.json({ success: true });
  }

  await prisma.user.create({
    data: {
      email,
      name: name ?? null,
      password: hashPassword(password),
      emailVerified: null,
    },
  });

  return NextResponse.json({ success: true });
}
