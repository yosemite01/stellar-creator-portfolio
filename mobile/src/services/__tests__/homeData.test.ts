import { apiClient } from '../ApiClient';
import { bountyToItem, dueLabel, fetchHomeData } from '../homeData';

jest.mock('../ApiClient', () => ({
  apiClient: { getBounties: jest.fn(), getCreatorDirectory: jest.fn() },
}));

const getBounties = apiClient.getBounties as jest.Mock;
const getCreatorDirectory = apiClient.getCreatorDirectory as jest.Mock;

const NOW = Date.parse('2026-01-10T00:00:00Z');
const bounty = {
  id: 'b1',
  title: 'Logo',
  description: 'd',
  budget: 1200,
  deadline: '2026-01-12T00:00:00Z',
  difficulty: 'beginner' as const,
  category: 'Design',
  tags: ['brand'],
  applicants: 2,
  status: 'open' as const,
  creator: { id: 'c', name: 'C' },
};
const creator = (id: string, rating: number, acceptingWork = true) => ({
  id,
  displayName: `Creator ${id}`,
  bio: null,
  discipline: 'Design',
  skills: ['a', 'b', 'c', 'd'],
  rating,
  completedProjects: 3,
  acceptingWork,
});

describe('homeData', () => {
  beforeEach(() => jest.resetAllMocks());

  it('labels deadlines', () => {
    expect(dueLabel('2026-01-11T00:00:00Z', NOW)).toBe('1 day left');
    expect(dueLabel('2026-01-15T00:00:00Z', NOW)).toBe('5 days left');
    expect(dueLabel('2026-01-01T00:00:00Z', NOW)).toBe('Closed');
    expect(dueLabel('not a date', NOW)).toBe('');
  });

  it('maps a bounty to a feed item', () => {
    expect(bountyToItem(bounty, NOW)).toMatchObject({
      id: 'b1',
      kind: 'bounty',
      subtitle: 'Design · beginner',
      due: '2 days left',
      status: 'Live',
      tags: ['brand'],
    });
  });

  it('combines bounties and creators, best-rated first', async () => {
    getBounties.mockResolvedValue({ items: [bounty], pagination: { total: 9 } });
    getCreatorDirectory.mockResolvedValue({
      data: [creator('x', 3.5, false), creator('y', 4.9)],
    });
    const data = await fetchHomeData();
    expect(data.projectBountyItems).toHaveLength(1);
    expect(data.featuredCreators.map((c) => c.id)).toEqual(['y', 'x']);
    expect(data.featuredCreators[0].tags).toHaveLength(3);
    expect(data.quickMetrics.map((m) => m.value)).toEqual([9, 1]);
  });

  it('still returns creators when bounties fail', async () => {
    getBounties.mockRejectedValue(new Error('down'));
    getCreatorDirectory.mockResolvedValue({ data: [creator('y', 4)] });
    const data = await fetchHomeData();
    expect(data.projectBountyItems).toEqual([]);
    expect(data.featuredCreators).toHaveLength(1);
    expect(data.quickMetrics).toHaveLength(1);
  });

  it('throws when both sources fail', async () => {
    getBounties.mockRejectedValue(new Error('down'));
    getCreatorDirectory.mockRejectedValue(new Error('down too'));
    await expect(fetchHomeData()).rejects.toThrow('down');
  });
});
