import { describe, expect, it, vi } from 'vitest';
import {
  FirebaseProvider,
  firebaseCredentialsFromEnv,
} from '@/server/services/notifications/push-service';

const payload = {
  userId: 'user-1',
  title: 'Escrow funded',
  body: 'Your milestone escrow is funded',
  data: { escrowId: 'e1' },
  channels: ['firebase' as const],
  priority: 'high' as const,
};

describe('FirebaseProvider (FCM)', () => {
  it('reads credentials only when all three FIREBASE_* values are set', () => {
    expect(firebaseCredentialsFromEnv({ FIREBASE_PROJECT_ID: 'p' })).toBeNull();
    expect(
      firebaseCredentialsFromEnv({
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'svc@p.iam.gserviceaccount.com',
        FIREBASE_PRIVATE_KEY: '-----BEGIN KEY-----\\nabc\\n-----END KEY-----',
      }),
    ).toEqual({
      projectId: 'p',
      clientEmail: 'svc@p.iam.gserviceaccount.com',
      privateKey: '-----BEGIN KEY-----\nabc\n-----END KEY-----',
    });
  });

  it('skips with a warning instead of pretending to send when not configured', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const provider = new FirebaseProvider({ messaging: null });
    const result = await provider.send(payload);
    expect(result.success).toBe(false);
    expect(result.channels.firebase).toEqual({ delivered: false, error: 'Firebase not configured' });
    expect(warn).toHaveBeenCalledTimes(1);
    await provider.send(payload);
    expect(warn).toHaveBeenCalledTimes(1); // warns once
    warn.mockRestore();
  });

  it('sends to every registered device and prunes unregistered tokens', async () => {
    const sendEachForMulticast = vi.fn(async () => ({
      successCount: 1,
      failureCount: 1,
      responses: [
        { success: true, messageId: 'projects/p/messages/1' },
        { success: false, error: { code: 'messaging/registration-token-not-registered', message: 'gone' } },
      ],
    }));
    const pruneTokens = vi.fn(async () => {});
    const provider = new FirebaseProvider({
      messaging: { sendEachForMulticast },
      tokensForUser: async () => ['tok-a', 'tok-b'],
      pruneTokens,
    });

    const result = await provider.send(payload);

    expect(result.success).toBe(true);
    expect(result.channels.firebase).toEqual({ delivered: true, messageId: 'projects/p/messages/1' });
    const message = (sendEachForMulticast.mock.calls[0] as unknown as [Record<string, any>])[0];
    expect(message.tokens).toEqual(['tok-a', 'tok-b']);
    expect(message.notification).toEqual({ title: payload.title, body: payload.body });
    expect(message.data).toEqual({ escrowId: 'e1' });
    expect(message.android.priority).toBe('high');
    expect(pruneTokens).toHaveBeenCalledWith('user-1', ['tok-b']);
  });

  it('reports failure when the user has no devices', async () => {
    const provider = new FirebaseProvider({
      messaging: { sendEachForMulticast: vi.fn() },
      tokensForUser: async () => [],
    });
    const result = await provider.send(payload);
    expect(result.channels.firebase).toEqual({ delivered: false, error: 'No registered devices' });
  });
});
