// Admin service — shared admin types. Bounty and report moderation use the
// real API (/api/admin/bounties, /api/admin/moderation); sample data for tests
// lives in __tests__/fixtures/admin-fixtures.ts (#1913, #1914).

export type UserRole = 'ADMIN' | 'CLIENT' | 'CREATOR' | 'USER';
export type UserStatus = 'active' | 'suspended' | 'pending';
export type BountyStatus = 'open' | 'in-progress' | 'completed' | 'cancelled' | 'flagged';
export type ReportStatus = 'open' | 'resolved' | 'dismissed' | 'escalated' | 'removed';
export type AuditAction =
  | 'user.suspend' | 'user.activate' | 'user.delete' | 'user.role_change'
  | 'bounty.approve' | 'bounty.flag' | 'bounty.delete'
  | 'report.resolve' | 'report.dismiss' | 'report.remove' | 'report.escalate'
  | 'verification.approve' | 'verification.revoke'
  | 'db.backup' | 'db.restore_drill';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  joinedAt: string;
  lastActive: string;
  bounties: number;
  reports: number;
}

export interface AdminBounty {
  id: string;
  title: string;
  postedBy: string;
  budget: number;
  status: BountyStatus;
  category: string;
  applicants: number;
  postedAt: string;
  flagReason?: string;
}

export interface ContentReport {
  id: string;
  type: 'bounty' | 'profile' | 'message' | 'portfolio';
  targetId: string;
  targetTitle: string;
  reason: string;
  reportedBy: string;
  /** Name or address of the creator who owns the content. */
  creatorName: string;
  /** Cumulative number of unique users who flagged this content. */
  flagCount: number;
  /**
   * Content with 3+ flags is auto-blurred pending admin review.
   * Admins see a warning badge so they can prioritise the queue.
   */
  isAutoBlurred: boolean;
  status: ReportStatus;
  createdAt: string;
  /** Set when admin escalates to the legal team. */
  escalateReason?: string;
  /** Set when admin removes the content and sends a creator notification. */
  removalReason?: string;
}

export interface AuditLog {
  id: string;
  action: AuditAction;
  adminName: string;
  targetId: string;
  targetLabel: string;
  timestamp: string;
  note?: string;
}

export interface PlatformStats {
  totalUsers: number;
  activeUsers: number;
  totalBounties: number;
  openBounties: number;
  totalRevenue: number;
  pendingReports: number;
  newUsersThisWeek: number;
  completedBountiesThisMonth: number;
}

// ── Mock data ──────────────────────────────────────────────────────────────────

export const mockStats: PlatformStats = {
  totalUsers: 1284,
  activeUsers: 847,
  totalBounties: 342,
  openBounties: 89,
  totalRevenue: 128400,
  pendingReports: 7,
  newUsersThisWeek: 43,
  completedBountiesThisMonth: 28,
};

export const mockUsers: AdminUser[] = [
  { id: 'u1', name: 'Alex Chen', email: 'alex@example.com', role: 'CREATOR', status: 'active', joinedAt: '2024-01-15', lastActive: '2026-03-24', bounties: 12, reports: 0 },
  { id: 'u2', name: 'Maya Patel', email: 'maya@example.com', role: 'CREATOR', status: 'active', joinedAt: '2024-02-03', lastActive: '2026-03-23', bounties: 8, reports: 0 },
  { id: 'u3', name: 'Jordan Maxwell', email: 'jordan@example.com', role: 'CREATOR', status: 'pending', joinedAt: '2026-03-20', lastActive: '2026-03-20', bounties: 0, reports: 0 },
  { id: 'u4', name: 'Sophia Rodriguez', email: 'sophia@example.com', role: 'CREATOR', status: 'active', joinedAt: '2024-03-10', lastActive: '2026-03-22', bounties: 5, reports: 1 },
  { id: 'u5', name: 'Marcus Webb', email: 'marcus@example.com', role: 'CLIENT', status: 'active', joinedAt: '2024-06-01', lastActive: '2026-03-25', bounties: 7, reports: 0 },
  { id: 'u6', name: 'Priya Singh', email: 'priya@example.com', role: 'CLIENT', status: 'suspended', joinedAt: '2024-08-14', lastActive: '2026-02-10', bounties: 2, reports: 3 },
  { id: 'u7', name: 'Tom Nguyen', email: 'tom@example.com', role: 'USER', status: 'active', joinedAt: '2025-01-05', lastActive: '2026-03-21', bounties: 0, reports: 0 },
];
