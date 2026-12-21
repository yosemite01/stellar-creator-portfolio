/**
 * Data layer for MessagingScreen (#1922) and FreelancerDirectoryScreen
 * (#1923): API calls through the shared client against a mocked server,
 * mapping, and a guard that the screens ship no MOCK_ constants.
 */
import * as fs from 'fs';
import * as path from 'path';
import { apiClient, ApiError, NetworkError } from '../../services/ApiClient';
import { fetchConversation, toChatMessage, ENCRYPTED_PLACEHOLDER } from '../useConversationMessages';
import { fetchFreelancers, toFreelancer } from '../useFreelancerDirectory';

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  (global as any).fetch = fetchMock;
});

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status >= 200 && status < 300, status, json: async () => body });
}

describe('messages', () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    id: 'm1',
    threadId: 't1',
    senderId: 'u2',
    recipientId: 'u1',
    ciphertext: 'x',
    iv: 'y',
    createdAt: '2026-01-01T10:00:00.000Z',
    status: 'sent',
    readBy: ['u2'],
    metadata: { plainText: 'hello' },
    ...over,
  });

  it('renders API data oldest first', async () => {
    respond(200, {
      messages: [payload({ id: 'm2', createdAt: '2026-01-01T11:00:00.000Z', senderId: 'u1', readBy: ['u1', 'u2'] }), payload()],
      nextCursor: null,
    });
    const out = await fetchConversation('t1', 'u1', 'Alice');
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/messages\?threadId=t1&limit=100$/);
    expect(out.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(out[0]).toMatchObject({ text: 'hello', senderName: 'Alice' });
    expect(out[1]).toMatchObject({ senderName: 'You', status: 'read' });
  });

  it('returns an empty list for an empty conversation', async () => {
    respond(200, { messages: [], nextCursor: null });
    await expect(fetchConversation('t1', 'u1', 'Alice')).resolves.toEqual([]);
  });

  it('surfaces API and network errors', async () => {
    respond(401, { error: { code: 'UNAUTHORIZED', message: 'Sign in' } });
    await expect(apiClient.getMessages({ threadId: 't1' })).rejects.toBeInstanceOf(ApiError);
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(apiClient.getMessages({ threadId: 't1' })).rejects.toBeInstanceOf(NetworkError);
  });

  it('shows a placeholder for end-to-end encrypted bodies', () => {
    const m = toChatMessage(payload({ metadata: {} }) as any, 'u1', 'Alice');
    expect(m).toMatchObject({ text: ENCRYPTED_PLACEHOLDER, encrypted: true });
  });
});

describe('freelancer directory', () => {
  const profile = {
    id: 'c1',
    userId: 'u1',
    displayName: 'Ada',
    bio: null,
    avatar: null,
    discipline: 'Writing',
    skills: ['copy'],
    rating: 4.6,
    completedProjects: 12,
    hourlyRate: 40,
    acceptingWork: false,
    firstActiveAt: '2023-01-01T00:00:00.000Z',
  };

  it('renders API data', async () => {
    respond(200, { data: [profile], nextCursor: null, hasMore: false });
    const out = await fetchFreelancers();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/creators\?limit=100$/);
    expect(out).toEqual([toFreelancer(profile as any)]);
    expect(out[0]).toMatchObject({ name: 'Ada', discipline: 'Writing', bio: '', availability: 'unavailable', hourlyRate: 40 });
  });

  it('maps unrated and undisciplined profiles', () => {
    const f = toFreelancer({ ...profile, rating: 0, discipline: null, firstActiveAt: null } as any);
    expect(f.rating).toBeUndefined();
    expect(f.discipline).toBe('Other');
    expect(f.stats?.experience).toBe(0);
  });

  it('returns an empty directory and surfaces errors', async () => {
    respond(200, { data: [], nextCursor: null, hasMore: false });
    await expect(fetchFreelancers()).resolves.toEqual([]);
    respond(500, { error: 'Failed to load creators' });
    await expect(fetchFreelancers()).rejects.toThrow('Failed to load creators');
  });
});

describe('translation', () => {
  it('posts arbitrary text to /api/translate', async () => {
    respond(200, { translatedText: 'Hola' });

    await expect(
      apiClient.translateMessage({ text: 'Hello world', sourceLocale: 'en', targetLocale: 'es' }),
    ).resolves.toEqual({ translatedText: 'Hola' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/translate$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      text: 'Hello world',
      sourceLocale: 'en',
      targetLocale: 'es',
    });
  });

  it('surfaces backend failures to the translation service', async () => {
    respond(503, { error: 'Translation unavailable' });
    await expect(
      apiClient.translateMessage({ text: 'Hello', targetLocale: 'es' }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe('release build', () => {
  it.each(['MessagingScreen.tsx', 'FreelancerDirectoryScreen.tsx'])('%s has no MOCK_ constants', (file) => {
    const src = fs.readFileSync(path.join(__dirname, '../../screens', file), 'utf8');
    expect(src).not.toMatch(/\bMOCK_[A-Z_]+/);
  });
});
