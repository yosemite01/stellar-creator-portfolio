/**
 * screenDataApi (#1924-#1927): screens get API data through the shared
 * client, errors propagate (so screens show their error state), and no
 * screen ships a MOCK_ constant.
 */
import * as fs from 'fs';
import * as path from 'path';

jest.mock('../ApiClient', () => ({
  apiClient: {
    getCreator: jest.fn(),
    getBounties: jest.fn(),
    getBounty: jest.fn(),
    getActivities: jest.fn(),
    markActivityRead: jest.fn(),
  },
}));

import { apiClient } from '../ApiClient';
import {
  fetchActivityEvents,
  fetchCreatorProfile,
  fetchDetails,
  fetchFocusBounties,
  toActivityEventType,
} from '../screenDataApi';
import { MOCK_BOUNTIES, MOCK_CREATOR } from '../../test-fixtures/screenMocks';

const api = apiClient as jest.Mocked<typeof apiClient>;

afterEach(() => jest.resetAllMocks());

describe('fetchCreatorProfile', () => {
  it('maps the API creator onto the profile view model', async () => {
    api.getCreator.mockResolvedValue({ ...MOCK_CREATOR, avatar: '', coverImage: '' } as never);
    const profile = await fetchCreatorProfile('alex-studio');
    expect(api.getCreator).toHaveBeenCalledWith('alex-studio');
    expect(profile.name).toBe('Alex Chen');
    expect(profile.projects).toHaveLength(4);
  });

  it('defaults optional collections when the API omits them', async () => {
    api.getCreator.mockResolvedValue({ id: 'x', name: 'X' } as never);
    const profile = await fetchCreatorProfile('x');
    expect(profile).toMatchObject({ id: 'x', skills: [], projects: [], bio: '' });
  });

  it('propagates API errors', async () => {
    api.getCreator.mockRejectedValue(new Error('404'));
    await expect(fetchCreatorProfile('missing')).rejects.toThrow('404');
  });
});

describe('fetchFocusBounties', () => {
  it('returns open and in-progress bounties only', async () => {
    api.getBounties.mockResolvedValue({ items: MOCK_BOUNTIES, pagination: {} } as never);
    await expect(fetchFocusBounties()).resolves.toEqual([
      { id: '1', title: 'DeFi Dashboard UI' },
      { id: '2', title: 'Smart Contract Audit' },
    ]);
  });

  it('returns an empty list for an empty page', async () => {
    api.getBounties.mockResolvedValue({ items: [], pagination: {} } as never);
    await expect(fetchFocusBounties()).resolves.toEqual([]);
  });
});

describe('fetchActivityEvents', () => {
  it('maps notifications to timeline events', async () => {
    api.getActivities.mockResolvedValue({
      items: [
        { id: 'n1', type: 'payment.received', title: 'Paid', body: '250 XLM', read: false, createdAt: '2030-01-01T00:00:00Z' },
        { id: 'n2', type: 'application', title: 'Applied', body: '', read: true, bountyId: 'b9', createdAt: '2030-01-01T00:00:00Z' },
      ],
      pagination: {},
    } as never);
    const events = await fetchActivityEvents(20, 40);
    expect(api.getActivities).toHaveBeenCalledWith({ limit: 20, offset: 40 });
    expect(events[0]).toMatchObject({ id: 'n1', type: 'payment_received', subtitle: '250 XLM', read: false });
    expect(events[1]).toMatchObject({ type: 'bounty_applied', relatedId: 'b9', subtitle: undefined });
  });

  it('maps unknown notification types to a generic message event', () => {
    expect(toActivityEventType('review_received')).toBe('review_received');
    expect(toActivityEventType('something_new')).toBe('message_received');
  });
});

describe('fetchDetails', () => {
  it('builds the details view model from a bounty', async () => {
    api.getBounty.mockResolvedValue(MOCK_BOUNTIES[0]);
    const d = await fetchDetails('1');
    expect(d.title).toBe('DeFi Dashboard UI');
    expect(d.metrics?.map((m) => m.label)).toEqual(['Budget', 'Deadline', 'Difficulty', 'Applicants']);
    expect(d.tags).toContain('Design');
  });
});

describe('no mock data in production screens', () => {
  it.each([
    'screens/CreatorProfileScreen.tsx',
    'screens/FocusTimerScreen.tsx',
    'screens/ActivityTimelineScreen.tsx',
    'screens/DetailsView.tsx',
    'services/ActivityTimelineService.ts',
    'services/ChatTranslationService.ts',
  ])('%s has no MOCK_ constants', (file) => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
    expect(src).not.toMatch(/\bMOCK_[A-Z_]+/);
    expect(src).not.toMatch(/test-fixtures/);
  });
});
