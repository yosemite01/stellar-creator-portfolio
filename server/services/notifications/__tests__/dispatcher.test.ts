import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    notificationPreference: {
      findUnique: vi.fn(),
    },
    inAppNotification: {
      create: vi.fn().mockResolvedValue({ id: 'inapp-1' }),
    },
    emailDeliveryLog: {
      create: vi.fn().mockResolvedValue({ id: 'email-1' }),
    },
    pushSubscription: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}));

import {
  UnifiedNotificationDispatcher,
  dispatchNotification,
} from '../dispatcher';
import { prisma } from '@/lib/prisma';
import crypto from 'crypto';
import { generateVapidKeys } from '../web-push';

function subscription(endpoint = 'https://push.example.com/send/abc') {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  return {
    endpoint,
    p256dh: ua.getPublicKey().toString('base64url'),
    auth: crypto.randomBytes(16).toString('base64url'),
  };
}

function configureVapid() {
  const keys = generateVapidKeys();
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:ops@example.com';
}

describe('UnifiedNotificationDispatcher (#1758)', () => {
  let dispatcher: UnifiedNotificationDispatcher;

  beforeEach(() => {
    vi.clearAllMocks();
    dispatcher = new UnifiedNotificationDispatcher();
  });

  it('delivers to enabled channels and records in outbox', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue(null);
    configureVapid();
    vi.mocked(prisma.pushSubscription.findMany).mockResolvedValueOnce([subscription()] as any);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 201 }));

    const result = await dispatcher.dispatch({
      userId: 'user-123',
      recipientEmail: 'user@example.com',
      channels: ['in_app', 'email', 'push'],
      title: 'Bounty Accepted',
      body: 'Your bounty application has been accepted.',
      category: 'bounty',
    });

    expect(result.results).toHaveLength(3);
    const inAppStatus = result.results.find((r) => r.channel === 'in_app');
    const emailStatus = result.results.find((r) => r.channel === 'email');
    const pushStatus = result.results.find((r) => r.channel === 'push');

    expect(inAppStatus?.delivered).toBe(true);
    expect(emailStatus?.delivered).toBe(true);
    expect(pushStatus?.delivered).toBe(true);

    expect(prisma.inAppNotification.create).toHaveBeenCalled();
    expect(prisma.emailDeliveryLog.create).toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect((init as RequestInit).headers).toMatchObject({ 'Content-Encoding': 'aes128gcm' });
    fetchSpy.mockRestore();
  });

  it('skips push without subscriptions or VAPID keys, and prunes gone devices', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue(null);
    configureVapid();
    const none = await dispatcher.dispatch({ userId: 'u', channels: ['push'], title: 't', body: 'b' });
    expect(none.results[0]).toMatchObject({ delivered: false, status: 'SKIPPED' });

    const sub = subscription();
    vi.mocked(prisma.pushSubscription.findMany).mockResolvedValueOnce([sub] as any);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 410 }));
    const gone = await dispatcher.dispatch({ userId: 'u', channels: ['push'], title: 't', body: 'b' });
    expect(gone.results[0]).toMatchObject({ delivered: false, status: 'FAILED' });
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { endpoint: sub.endpoint } });
    fetchSpy.mockRestore();

    delete process.env.VAPID_PRIVATE_KEY;
    const unconfigured = await dispatcher.dispatch({ userId: 'u', channels: ['push'], title: 't', body: 'b' });
    expect(unconfigured.results[0]).toMatchObject({ status: 'SKIPPED', reason: 'Web Push is not configured' });
  });

  it('respects user channel opt-outs in preferences', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue({
      userId: 'user-123',
      emailBountyAlerts: false, // opted out of bounty emails
      inAppEnabled: true,
    } as any);

    const result = await dispatcher.dispatch({
      userId: 'user-123',
      recipientEmail: 'user@example.com',
      channels: ['in_app', 'email'],
      title: 'New Bounty',
      body: 'A new bounty was posted',
      category: 'bounty',
    });

    const emailStatus = result.results.find((r) => r.channel === 'email');
    const inAppStatus = result.results.find((r) => r.channel === 'in_app');

    expect(emailStatus?.delivered).toBe(false);
    expect(emailStatus?.status).toBe('SKIPPED');
    expect(emailStatus?.reason).toContain('opted out');

    expect(inAppStatus?.delivered).toBe(true);
    expect(inAppStatus?.status).toBe('SENT');
  });

  it('suppresses / defers delivery during quiet hours for non-high priority', async () => {
    const isQuiet = vi.spyOn(dispatcher, 'isInQuietHours').mockReturnValue(true);

    const result = await dispatcher.dispatch({
      userId: 'user-123',
      channels: ['push', 'email'],
      title: 'Reminder',
      body: 'Quiet hours check',
      priority: 'normal',
    });

    const pushStatus = result.results.find((r) => r.channel === 'push');
    expect(pushStatus?.delivered).toBe(false);
    expect(pushStatus?.status).toBe('DEFERRED_QUIET_HOURS');

    isQuiet.mockRestore();
  });
});
