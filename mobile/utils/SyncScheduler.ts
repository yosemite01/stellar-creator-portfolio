import { useEffect, useState } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { synchronizeDatabase } from '../src/database/db';

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline';

interface SyncSchedulerOptions {
  apiBaseUrl: string;
  accessToken: string;
  syncIntervalMs?: number; // Default: 30000 (30 seconds)
}

/**
 * Manages periodic synchronization with network status awareness.
 * Syncs every 30 seconds when online, pauses when offline.
 */
export function useSyncScheduler(options: SyncSchedulerOptions): SyncStatus {
  const {
    apiBaseUrl,
    accessToken,
    syncIntervalMs = 30000,
  } = options;

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [isOnline, setIsOnline] = useState(true);

  // Track connectivity with NetInfo. `window` has no addEventListener in
  // React Native, so the browser online/offline events crashed every
  // screen under the (app) layout on device.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      setIsOnline(state.isConnected !== false);
    });
    return unsubscribe;
  }, []);

  // Update sync status based on online state
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
    } else if (syncStatus === 'offline') {
      setSyncStatus('idle');
    }
  }, [isOnline]);

  // Periodic sync
  useEffect(() => {
    if (!isOnline) {
      return;
    }

    const performSync = async () => {
      setSyncStatus('syncing');
      try {
        const result = await synchronizeDatabase(apiBaseUrl, accessToken);
        if (result.success) {
          setSyncStatus('idle');
        } else {
          setSyncStatus('error');
          console.error('Sync error:', result.error);
        }
      } catch (error) {
        setSyncStatus('error');
        console.error('Sync failed:', error);
      }
    };

    performSync();
    const intervalId = setInterval(performSync, syncIntervalMs);

    return () => clearInterval(intervalId);
  }, [isOnline, apiBaseUrl, accessToken, syncIntervalMs]);

  return syncStatus;
}
