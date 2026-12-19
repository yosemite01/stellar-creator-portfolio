/**
 * Admin role hierarchy and permission matrix. Pure functions with no server
 * imports, so they are safe to use from client components (e.g. the admin
 * sidebar). Server-side guards live in ./admin-auth.
 */

export type AdminRole = 'SUPPORT' | 'MODERATOR' | 'FINANCE' | 'SUPERADMIN';

/**
 * Check if user's role has access to required role level.
 * Higher roles can access lower role functionality.
 */
export function canAccess(userRole: AdminRole, requiredRole: AdminRole): boolean {
  const roleHierarchy: Record<AdminRole, number> = {
    SUPPORT: 1,
    MODERATOR: 2,
    FINANCE: 3,
    SUPERADMIN: 4,
  };

  return roleHierarchy[userRole] >= roleHierarchy[requiredRole];
}

/**
 * Check if user has permission for an action.
 */
export function hasPermission(userRole: AdminRole, action: AdminAction): boolean {
  const permissions: Record<AdminRole, AdminAction[]> = {
    SUPPORT: ['VIEW_REPORTS', 'VIEW_ANALYTICS'],
    MODERATOR: [
      'VIEW_REPORTS', 'VIEW_ANALYTICS', 'MANAGE_USERS', 
      'MODERATE_CONTENT', 'RESOLVE_DISPUTES'
    ],
    FINANCE: [
      'VIEW_REPORTS', 'VIEW_ANALYTICS', 'MANAGE_PAYOUTS',
      'VERIFY_ON_CHAIN'
    ],
    SUPERADMIN: [
      'VIEW_REPORTS', 'VIEW_ANALYTICS', 'MANAGE_USERS',
      'MODERATE_CONTENT', 'RESOLVE_DISPUTES', 'MANAGE_PAYOUTS',
      'VERIFY_ON_CHAIN', 'CONFIGURE_SYSTEM'
    ],
  };

  return permissions[userRole]?.includes(action) ?? false;
}

/**
 * All admin actions with required roles.
 */
export type AdminAction =
  // User management (create, update, delete, suspend, role change)
  | 'MANAGE_USERS'
  // Content moderation (reports, flags)
  | 'MODERATE_CONTENT'
  // Dispute resolution
  | 'RESOLVE_DISPUTES'
  // View analytics
  | 'VIEW_ANALYTICS'
  // Payout management (approve, approve, cancel)
  | 'MANAGE_PAYOUTS'
  // On-chain verification (Stellar)
  | 'VERIFY_ON_CHAIN'
  // System configuration
  | 'CONFIGURE_SYSTEM'
  // Report viewing
  | 'VIEW_REPORTS';

const ADMIN_ROLES: readonly AdminRole[] = ['SUPPORT', 'MODERATOR', 'FINANCE', 'SUPERADMIN'];

/**
 * Validate that a value is a known admin role. Used at the request boundary
 * before any role change is applied.
 */
export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);
}

/**
 * Result of validating an admin role change request.
 */
export type RoleChangeValidation =
  | { ok: true; targetRole: AdminRole }
  | { ok: false; reason: string };

/**
 * Validate a role change request at the boundary: the target role must be a
 * known admin role, and an admin may never change their own role
 * (self-promotion / self-demotion prevention).
 */
export function validateRoleChange(input: {
  actorId: string;
  targetUserId: string;
  newRole: unknown;
}): RoleChangeValidation {
  if (!isAdminRole(input.newRole)) {
    return { ok: false, reason: 'Invalid role' };
  }
  if (input.actorId === input.targetUserId) {
    return { ok: false, reason: 'Admins cannot change their own role' };
  }
  return { ok: true, targetRole: input.newRole };
}

/**
 * Audit log entry emitted for every admin role change state transition.
 */
export interface RoleChangeAuditEvent {
  action: 'ADMIN_ROLE_CHANGED';
  actorId: string;
  targetUserId: string;
  previousRole: AdminRole | null;
  newRole: AdminRole;
  stepUpVerified: boolean;
  timestamp: string;
}

/**
 * Build the audit event for a role change. Callers must persist this event
 * whenever a role change is applied.
 */
export function buildRoleChangeAuditEvent(params: {
  actorId: string;
  targetUserId: string;
  previousRole: AdminRole | null;
  newRole: AdminRole;
  stepUpVerified: boolean;
  timestamp?: string;
}): RoleChangeAuditEvent {
  return {
    action: 'ADMIN_ROLE_CHANGED',
    actorId: params.actorId,
    targetUserId: params.targetUserId,
    previousRole: params.previousRole,
    newRole: params.newRole,
    stepUpVerified: params.stepUpVerified,
    timestamp: params.timestamp ?? new Date().toISOString(),
  };
}

/**
 * Whether a role change requires step-up verification. Every admin role
 * change requires step-up before it may be applied.
 */
export function requiresStepUpForRoleChange(): boolean {
  return true;
}
