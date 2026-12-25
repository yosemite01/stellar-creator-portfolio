// @route-auth: session (recipient only, enforced in push-route.ts)
/**
 * PATCH /api/notifications/push/:id   update a notification's status (recipient only)
 */
export { PATCH } from '@/server/services/notifications/push-route';

export const runtime = 'nodejs';
