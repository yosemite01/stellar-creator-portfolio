/**
 * Sample admin data, moved out of lib/services/admin-service.ts so the admin
 * pages can no longer render mock data (#1913, #1914). Test use only.
 */
import type { AdminBounty, AuditAction, AuditLog, ContentReport } from '@/lib/services/admin-service';

export const mockBounties: AdminBounty[] = [
  { id: 'b1', title: 'Brand Identity for Web3 Startup', postedBy: 'Marcus Webb', budget: 3000, status: 'open', category: 'Brand Strategy', applicants: 12, postedAt: '2026-03-23' },
  { id: 'b2', title: 'Technical Documentation for API', postedBy: 'Marcus Webb', budget: 1500, status: 'open', category: 'Technical Writing', applicants: 8, postedAt: '2026-03-22' },
  { id: 'b3', title: 'Social Media Campaign Content', postedBy: 'Priya Singh', budget: 2500, status: 'flagged', category: 'Content Creation', applicants: 15, postedAt: '2026-03-18', flagReason: 'Suspicious payment terms reported by 2 users' },
  { id: 'b4', title: 'UX Research & Usability Testing', postedBy: 'Tom Nguyen', budget: 4000, status: 'in-progress', category: 'UX Research', applicants: 6, postedAt: '2026-03-10' },
  { id: 'b5', title: 'Logo Design for SaaS Product', postedBy: 'Marcus Webb', budget: 800, status: 'completed', category: 'Brand Strategy', applicants: 20, postedAt: '2026-02-15' },
];

export const mockReports: ContentReport[] = [
  {
    id: 'r1', type: 'bounty', targetId: 'b3',
    targetTitle: 'Social Media Campaign Content',
    reason: 'Suspicious payment terms — asking for work before payment',
    reportedBy: 'Alex Chen', creatorName: 'Priya Singh',
    flagCount: 5, isAutoBlurred: true,
    status: 'open', createdAt: '2026-03-20',
  },
  {
    id: 'r2', type: 'profile', targetId: 'u6',
    targetTitle: 'Priya Singh — Profile',
    reason: 'Fake portfolio samples, copied from other creators',
    reportedBy: 'Maya Patel', creatorName: 'Priya Singh',
    flagCount: 3, isAutoBlurred: true,
    status: 'open', createdAt: '2026-03-19',
  },
  {
    id: 'r3', type: 'message', targetId: 'msg-99',
    targetTitle: 'DM from Priya Singh',
    reason: 'Spam / unsolicited promotional messages',
    reportedBy: 'Jordan Maxwell', creatorName: 'Priya Singh',
    flagCount: 1, isAutoBlurred: false,
    status: 'open', createdAt: '2026-03-21',
  },
  {
    id: 'r4', type: 'bounty', targetId: 'b2',
    targetTitle: 'Technical Documentation for API',
    reason: 'Budget seems unrealistically low for scope',
    reportedBy: 'Sophia Rodriguez', creatorName: 'Marcus Webb',
    flagCount: 2, isAutoBlurred: false,
    status: 'resolved', createdAt: '2026-03-15',
  },
  {
    id: 'r5', type: 'portfolio', targetId: 'port-12',
    targetTitle: 'Brand Identity Portfolio Item',
    reason: 'NSFW imagery included in design samples',
    reportedBy: 'Tom Nguyen', creatorName: 'Alex Chen',
    flagCount: 4, isAutoBlurred: true,
    status: 'open', createdAt: '2026-03-24',
  },
];

export const mockAuditLogs: AuditLog[] = [
  { id: 'a1', action: 'user.suspend', adminName: 'Admin', targetId: 'u6', targetLabel: 'Priya Singh', timestamp: '2026-03-22T14:30:00Z', note: 'Multiple reports of fraudulent activity' },
  { id: 'a2', action: 'verification.approve', adminName: 'Admin', targetId: 'u1', targetLabel: 'Alex Chen', timestamp: '2026-03-15T10:00:00Z' },
  { id: 'a3', action: 'bounty.flag', adminName: 'Admin', targetId: 'b3', targetLabel: 'Social Media Campaign Content', timestamp: '2026-03-20T09:15:00Z', note: 'Flagged pending investigation' },
  { id: 'a4', action: 'verification.approve', adminName: 'Admin', targetId: 'u2', targetLabel: 'Maya Patel', timestamp: '2026-01-20T09:00:00Z' },
  { id: 'a5', action: 'report.resolve', adminName: 'Admin', targetId: 'r4', targetLabel: 'Budget report on API bounty', timestamp: '2026-03-16T11:00:00Z', note: 'Reviewed — budget is valid for scope' },
  { id: 'a6', action: 'db.backup', adminName: 'System', targetId: 'db-prod', targetLabel: 'PostgreSQL Production', timestamp: '2026-06-25T02:00:00Z', note: 'Daily WAL-G basebackup successfully completed' },
  { id: 'a7', action: 'db.restore_drill', adminName: 'System', targetId: 'db-test', targetLabel: 'PostgreSQL Restore Drill', timestamp: '2026-06-01T04:12:00Z', note: 'Monthly restore drill completed. Smoke tests passed (Duration: 245s, Size: 20.4GB)' },
];

export function addAuditLog(
  logs: AuditLog[],
  action: AuditAction,
  targetId: string,
  targetLabel: string,
  note?: string
): AuditLog[] {
  const entry: AuditLog = {
    id: `a${Date.now()}`,
    action,
    adminName: 'Admin',
    targetId,
    targetLabel,
    timestamp: new Date().toISOString(),
    note,
  };
  return [entry, ...logs];
}
