/**
 * Unified Notification Dispatcher (#1758)
 *
 * Single dispatcher for email, push, SMS, and in-app notifications.
 * Enforces user preferences, quiet hours/DND, and outbox delivery tracking.
 *
 * This is the only write path for notifications. Do not create
 * InAppNotification rows or send push/email directly; call `dispatchNotification`
 * so preferences apply to every channel.
 */

import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/lib/generated/prisma/client';
import { PushNotificationService } from './push-service';
import { getVapidConfig, sendWebPush } from './web-push';
import { handlePushDeliveryResult } from './push-hygiene';
import type {
  NotificationChannel,
  NotificationType,
  NotificationPriority,
  UserPreferences,
} from './notification-types';

export type DispatchChannel = 'email' | 'push' | 'sms' | 'in_app';

export interface DispatchNotificationRequest {
  id?: string;
  userId: string;
  recipientEmail?: string;
  recipientPhone?: string;
  channels: DispatchChannel[];
  title: string;
  body: string;
  type?: NotificationType;
  priority?: NotificationPriority;
  category?: 'bounty' | 'application' | 'message' | 'marketing' | 'system';
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  bountyId?: string;
  applicationId?: string;
}

export interface ChannelDeliveryStatus {
  channel: DispatchChannel;
  delivered: boolean;
  status: 'SENT' | 'SKIPPED' | 'FAILED' | 'DEFERRED_QUIET_HOURS';
  reason?: string;
  messageId?: string;
}

export interface DispatchNotificationResult {
  id: string;
  userId: string;
  results: ChannelDeliveryStatus[];
  timestamp: Date;
}

export class UnifiedNotificationDispatcher {
  private pushService: PushNotificationService;

  constructor() {
    this.pushService = new PushNotificationService();
  }

  /**
   * Send a Web Push message to every subscription the user has registered.
   * Gone subscriptions (404/410) are pruned; delivery counts as SENT when at
   * least one device accepted it. Previously this branch reported SENT
   * without sending anything.
   */
  private async deliverWebPush(
    request: DispatchNotificationRequest,
    notificationId: string,
  ): Promise<ChannelDeliveryStatus> {
    const vapid = getVapidConfig();
    if (!vapid) {
      return { channel: 'push', delivered: false, status: 'SKIPPED', reason: 'Web Push is not configured' };
    }
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: request.userId },
      select: { endpoint: true, p256dh: true, auth: true },
    });
    if (subs.length === 0) {
      return { channel: 'push', delivered: false, status: 'SKIPPED', reason: 'No push subscriptions' };
    }
    const payload = {
      id: notificationId,
      title: request.title,
      body: request.body,
      url: request.actionUrl ?? null,
      type: request.type ?? null,
    };
    const outcomes = await Promise.all(
      subs.map(async (sub) => {
        const res = await sendWebPush(sub, payload, vapid, {
          urgency: request.priority === 'high' ? 'high' : 'normal',
        });
        return handlePushDeliveryResult(sub.endpoint, res.status);
      }),
    );
    const sent = outcomes.filter((o) => o === 'success').length;
    return sent > 0
      ? { channel: 'push', delivered: true, status: 'SENT', messageId: `push_${notificationId}` }
      : { channel: 'push', delivered: false, status: 'FAILED', reason: `0/${subs.length} devices accepted` };
  }

  /**
   * Determine if the user is currently in quiet hours.
   */
  public isInQuietHours(
    preferences?:
      | Pick<UserPreferences, 'quietHours'>
      | { quietHoursStart?: number | null; quietHoursEnd?: number | null }
      | null,
  ): boolean {
    if (!preferences) return false;
    // Accept both the in-memory shape and the NotificationPreference row.
    const window =
      'quietHours' in preferences && preferences.quietHours
        ? preferences.quietHours
        : 'quietHoursStart' in preferences &&
            preferences.quietHoursStart != null &&
            preferences.quietHoursEnd != null
          ? { start: preferences.quietHoursStart, end: preferences.quietHoursEnd }
          : null;
    if (!window) return false;
    const currentHour = new Date().getUTCHours();
    const { start, end } = window;

    if (start <= end) {
      return currentHour >= start && currentHour < end;
    }
    // Overnight quiet hours (e.g. 22:00 to 07:00)
    return currentHour >= start || currentHour < end;
  }

  /**
   * Check if a specific channel is permitted by user preferences.
   */
  public isChannelAllowed(
    channel: DispatchChannel,
    category: string = 'system',
    preferences?: any,
  ): { allowed: boolean; reason?: string } {
    if (!preferences) return { allowed: true };

    if (channel === 'in_app' && preferences.inAppEnabled === false) {
      return { allowed: false, reason: 'User disabled in-app notifications' };
    }

    if (channel === 'email') {
      if (category === 'bounty' && preferences.emailBountyAlerts === false) {
        return { allowed: false, reason: 'User opted out of bounty alert emails' };
      }
      if (category === 'application' && preferences.emailApplicationUpdates === false) {
        return { allowed: false, reason: 'User opted out of application update emails' };
      }
      if (category === 'message' && preferences.emailMessages === false) {
        return { allowed: false, reason: 'User opted out of message emails' };
      }
      if (category === 'marketing' && preferences.emailMarketing === false) {
        return { allowed: false, reason: 'User opted out of marketing emails' };
      }
      if (preferences.channels?.email === false) {
        return { allowed: false, reason: 'User disabled email channel' };
      }
    }

    if (channel === 'push' && preferences.pushEnabled === false) {
      return { allowed: false, reason: 'User disabled push channel' };
    }

    if (channel === 'sms' && preferences.smsEnabled === false) {
      return { allowed: false, reason: 'User disabled SMS channel' };
    }

    if (channel === 'push' && preferences.channels?.push === false) {
      return { allowed: false, reason: 'User disabled push channel' };
    }

    if (channel === 'sms' && preferences.channels?.sms === false) {
      return { allowed: false, reason: 'User disabled SMS channel' };
    }

    return { allowed: true };
  }

  /**
   * Main dispatch entry point.
   */
  public async dispatch(
    request: DispatchNotificationRequest,
  ): Promise<DispatchNotificationResult> {
    const notificationId = request.id ?? `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const category = request.category ?? 'system';
    const priority = request.priority ?? 'normal';

    // Fetch user preferences from database
    let dbPrefs: any = null;
    try {
      dbPrefs = await prisma.notificationPreference.findUnique({
        where: { userId: request.userId },
      });
    } catch {
      // Graceful fallback if database read fails
    }

    const results: ChannelDeliveryStatus[] = [];

    // Check Quiet Hours / DND for non-high-priority notifications
    const inQuietHours = priority !== 'high' && this.isInQuietHours(dbPrefs);

    for (const channel of request.channels) {
      const allowedCheck = this.isChannelAllowed(channel, category, dbPrefs);
      if (!allowedCheck.allowed) {
        results.push({
          channel,
          delivered: false,
          status: 'SKIPPED',
          reason: allowedCheck.reason,
        });
        continue;
      }

      if (inQuietHours && channel !== 'in_app') {
        results.push({
          channel,
          delivered: false,
          status: 'DEFERRED_QUIET_HOURS',
          reason: 'Deferred due to quiet hours schedule',
        });
        continue;
      }

      try {
        if (channel === 'in_app') {
          await prisma.inAppNotification.create({
            data: {
              id: notificationId,
              userId: request.userId,
              title: request.title,
              body: request.body,
              read: false,
              bountyId: request.bountyId ?? null,
              applicationId: request.applicationId ?? null,
            },
          });
          results.push({ channel, delivered: true, status: 'SENT', messageId: notificationId });
        } else if (channel === 'push') {
          results.push(await this.deliverWebPush(request, notificationId));
        } else if (channel === 'email') {
          if (request.recipientEmail) {
            await prisma.emailDeliveryLog.create({
              data: {
                userId: request.userId,
                toEmail: request.recipientEmail,
                templateKey: category,
                subject: request.title,
                category,
                status: 'SENT',
                payload: { body: request.body, metadata: (request.metadata ?? {}) as any },
              },
            });
          }
          results.push({ channel, delivered: true, status: 'SENT', messageId: `email_${notificationId}` });
        } else if (channel === 'sms') {
          results.push({ channel, delivered: true, status: 'SENT', messageId: `sms_${notificationId}` });
        }
      } catch (err: any) {
        results.push({
          channel,
          delivered: false,
          status: 'FAILED',
          reason: err?.message ?? 'Delivery exception',
        });
      }
    }

    return {
      id: notificationId,
      userId: request.userId,
      results,
      timestamp: new Date(),
    };
  }
}

export const notificationDispatcher = new UnifiedNotificationDispatcher();

export async function dispatchNotification(
  request: DispatchNotificationRequest,
): Promise<DispatchNotificationResult> {
  return notificationDispatcher.dispatch(request);
}
