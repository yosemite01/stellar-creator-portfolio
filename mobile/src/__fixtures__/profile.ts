/**
 * Profile fixtures — test/story use only (#1920). Never import from app code.
 */
import type { ProfileApiData } from '../hooks/useProfileData';

export const MOCK_PROFILE_API: ProfileApiData = {
  creator: {
    id: 'user-1',
    name: 'Sarah Anderson',
    title: 'Senior UI/UX Designer',
    discipline: 'Design',
    bio: 'Passionate about creating beautiful and functional designs that solve real problems.',
    avatar: '',
    coverImage: '',
    tagline: '',
    skills: ['UI Design', 'UX Research', 'Prototyping', 'Design Systems', 'Figma', 'Adobe XD'],
    rating: 4.9,
    reviewCount: 42,
  },
  reputation: { totalReviews: 42, averageRating: 4.9 },
};
