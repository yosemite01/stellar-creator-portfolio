/**
 * ProfileScreen renders API data, not MOCK_USER (#1920).
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { MOCK_PROFILE_API } from '../../__fixtures__/profile';

const mockGetCreator = jest.fn();
const mockGetReputation = jest.fn();
jest.mock('../../services/ApiClient', () => ({
  apiClient: {
    getCreator: (...a: unknown[]) => mockGetCreator(...a),
    getCreatorReputation: (...a: unknown[]) => mockGetReputation(...a),
  },
}));

jest.mock('../../offline/OfflineStore', () => ({
  getCache: jest.fn(async () => null),
  setCache: jest.fn(async () => undefined),
}));
jest.mock('../../offline/OfflineQueue', () => ({
  pendingCount: jest.fn(async () => 0),
  deadLetterCount: jest.fn(async () => 0),
}));

jest.mock('../../theme/ThemeProvider', () => ({
  useTheme: () => ({
    isDark: false,
    colors: new Proxy({}, { get: () => '#000000' }),
  }),
}));

jest.mock('../../store/authStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'user-1' } }),
}));

import { ProfileScreen } from '../ProfileScreen';
import { toProfileViewModel, initialsOf } from '../../hooks/useProfileData';

describe('ProfileScreen', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders API data from a mocked server', async () => {
    mockGetCreator.mockResolvedValue({ ...MOCK_PROFILE_API.creator, name: 'Real Person' });
    mockGetReputation.mockResolvedValue({
      aggregation: { totalReviews: 3, averageRating: 4.2, starCounts: {} },
      recentReviews: [],
    });
    const { findByText, queryByText } = render(<ProfileScreen />);
    expect(await findByText('Real Person')).toBeTruthy();
    expect(queryByText('Sarah Anderson')).toBeNull();
    expect(mockGetCreator).toHaveBeenCalledWith('user-1');
  });

  it('renders the error state', async () => {
    mockGetCreator.mockRejectedValue(new Error('Network connection failed'));
    mockGetReputation.mockRejectedValue(new Error('x'));
    const { findByText } = render(<ProfileScreen />);
    expect(await findByText('Could not load your profile')).toBeTruthy();
    expect(await findByText('Network connection failed')).toBeTruthy();
  });

  it('renders the empty state when there is nothing to load', async () => {
    const { getByTestId } = render(<ProfileScreen userId="" />);
    await waitFor(() => expect(getByTestId('profile-empty')).toBeTruthy());
  });
});

describe('toProfileViewModel', () => {
  it('maps reputation into stats and badges', () => {
    const vm = toProfileViewModel(MOCK_PROFILE_API);
    expect(vm.initials).toBe('SA');
    expect(vm.stats.find((s) => s.label === 'Rating')?.value).toBe('4.9');
    expect(vm.badges.map((b) => b.type)).toEqual(['verified', 'top-rated', 'expert']);
  });

  it('computes initials', () => {
    expect(initialsOf('ada')).toBe('A');
    expect(initialsOf('  ')).toBe('?');
  });
});
