/**
 * Test/story-only fixtures for mobile screens (#1924-#1927).
 *
 * These used to be hardcoded inside the screens. Production code must not
 * import this file; screens load real data via `services/screenDataApi`.
 */

import type { ActivityEvent, ActivityEventType } from '../types';
import type { Bounty } from '../services/ApiClient';
import type { CreatorProfile, DetailsItem } from '../services/screenDataApi';

export const MOCK_CREATOR: CreatorProfile = {
  id: 'alex-studio',
  name: 'Alex Chen',
  title: 'Product Designer',
  discipline: 'UI/UX Design',
  bio: 'Crafting intuitive digital experiences that solve real problems. Specialized in design systems and user-centered methodology.',
  tagline: 'Design systems that scale',
  linkedIn: 'https://linkedin.com/in/alexchen',
  twitter: 'https://x.com/alexchen',
  portfolio: 'https://alexchen.design',
  skills: ['Figma', 'Design Systems', 'Prototyping', 'User Research', 'Accessibility', 'Design Thinking', 'Wireframing', 'Motion Design'],
  stats: { projects: 48, clients: 22, experience: 8 },
  hourlyRate: 120,
  responseTime: '2 hours',
  availability: 'available',
  rating: 4.9,
  reviewCount: 37,
  projects: [
    { id: 'p1', title: 'SaaSPro Design System', description: 'Comprehensive design system for enterprise SaaS', category: 'Design System', tags: ['Figma', 'Enterprise'], year: 2024 },
    { id: 'p2', title: 'FinTech Mobile App', description: 'Redesigned mobile banking app with improved UX', category: 'Product Design', tags: ['Mobile', 'Finance'], year: 2023 },
    { id: 'p3', title: 'E-commerce Redesign', description: 'Complete redesign — 40% conversion increase', category: 'E-commerce', tags: ['UX Research', 'Conversion'], year: 2023 },
    { id: 'p4', title: 'Healthcare Dashboard', description: 'Accessible analytics dashboard for clinicians', category: 'Healthcare', tags: ['Accessibility', 'Data Viz'], year: 2022 },
  ],
  services: [
    { id: 's1', name: 'Design System Audit', description: 'Full audit and improvement plan for your design system', basePrice: 1200, deliveryTime: 7, rating: 5.0, reviewCount: 12 },
    { id: 's2', name: 'UX Research Sprint', description: 'User interviews, synthesis, and actionable insights', basePrice: 2400, deliveryTime: 14, rating: 4.9, reviewCount: 8 },
    { id: 's3', name: 'Prototype & Handoff', description: 'High-fidelity prototype with developer-ready specs', basePrice: 800, deliveryTime: 5, rating: 4.8, reviewCount: 17 },
  ],
};

export const MOCK_BOUNTIES: Bounty[] = [
  { id: '1', title: 'DeFi Dashboard UI', status: 'open' },
  { id: '2', title: 'Smart Contract Audit', status: 'in-progress' },
  { id: '3', title: 'Mobile Wallet Design', status: 'completed' },
].map((b) => ({
  description: '',
  budget: 500,
  deadline: '2030-01-01T00:00:00Z',
  difficulty: 'intermediate' as const,
  category: 'Design',
  tags: [],
  applicants: 0,
  creator: { id: 'c1', name: 'Creator' },
  ...b,
  status: b.status as Bounty['status'],
}));

export const MOCK_NAMES = ['Alice Chen', 'Bob Martinez', 'Sarah Johnson', 'David Kim', 'Emma Wilson'];

const EVENT_TYPES: ActivityEventType[] = [
  'bounty_posted', 'bounty_applied', 'bounty_accepted', 'bounty_rejected', 'bounty_completed',
  'review_received', 'review_left', 'payment_received', 'payment_sent',
  'message_received', 'profile_viewed', 'match_found', 'dispute_opened', 'dispute_resolved',
];

export function buildMockActivityEvents(count = 50): ActivityEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `evt-${i}`,
    type: EVENT_TYPES[i % EVENT_TYPES.length],
    title: EVENT_TYPES[i % EVENT_TYPES.length].replace(/_/g, ' '),
    relatedId: `item-${i}`,
    relatedName: MOCK_NAMES[i % MOCK_NAMES.length],
    read: i > 15,
    createdAt: new Date(Date.now() - i * 3_600_000 * 6).toISOString(),
  }));
}

export const MOCK_DETAILS: DetailsItem = {
  id: 'project-1',
  title: 'E-Commerce Dashboard Redesign',
  description: 'A comprehensive redesign of an existing e-commerce platform dashboard, focusing on improving user experience, accessibility, and performance.',
  images: [
    'https://via.placeholder.com/400x300?text=Dashboard+1',
    'https://via.placeholder.com/400x300?text=Dashboard+2',
    'https://via.placeholder.com/400x300?text=Dashboard+3',
  ],
  metrics: [
    { label: 'Timeline', value: '3 months' },
    { label: 'Team Size', value: '5 people' },
    { label: 'Impact', value: '45% ↑ conversion' },
    { label: 'Users Impacted', value: '50K+' },
  ],
  tags: ['UI/UX Design', 'Web App', 'E-commerce', 'Dashboard', 'Figma', 'Design System'],
};
