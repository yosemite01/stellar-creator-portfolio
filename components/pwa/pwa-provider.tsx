// @ts-nocheck
'use client';

import React, { ReactNode, useEffect, useState } from 'react';
import { pwa } from '@/lib/pwa/pwa-utils';

interface PWAContextType {
  isOnline: boolean;
  isInstallable: boolean;
  isRunningAsApp: boolean;
  updateAvailable: boolean;
  promptInstall: () => Promise<boolean>;
  requestNotifications: () => Promise<boolean>;
  sendNotification: (title: string, options?: NotificationOptions) => Promise<void>;
  applyUpdate: () => Promise<void>;
}

export const PWAContext = React.createContext<PWAContextType | undefined>(undefined);

interface PWAProviderProps {
  children: ReactNode;
}

export default function PWAProvider({ children }: PWAProviderProps) {
  const [isOnline, setIsOnline] = useState(true);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isRunningAsApp, setIsRunningAsApp] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    // Check initial state
    setIsOnline(pwa.isOnline());
    setIsInstallable(pwa.isInstallPromptAvailable());
    setIsRunningAsApp(pwa.isRunningAsApp());

    // Listen for network changes
    const handleNetworkStatus = (e: CustomEvent) => {
      setIsOnline(e.detail.isOnline);
    };

    // Listen for install prompt availability
    const handleInstallPrompt = () => {
      setIsInstallable(pwa.isInstallPromptAvailable());
    };

    // Listen for updates
    const handleUpdate = () => {
      setUpdateAvailable(true);
    };

    window.addEventListener('pwa-network-status', handleNetworkStatus as EventListener);
    window.addEventListener('pwa-install-prompt-available', handleInstallPrompt);
    window.addEventListener('pwa-update-available', handleUpdate);

    // Detect a waiting service worker (new build deployed while this tab is open)
    let registration: ServiceWorkerRegistration | undefined;
    let disposed = false;

    const trackInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          setUpdateAvailable(true);
        }
      });
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (disposed || !reg) return;
          registration = reg;
          if (reg.waiting) {
            setUpdateAvailable(true);
          }
          reg.addEventListener('updatefound', () => {
            trackInstalling(reg.installing);
          });
        })
        .catch(() => {
          // Service worker registration unavailable; update prompt simply won't show.
        });

      const handleControllerChange = () => {
        setUpdateAvailable(true);
      };
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

      return () => {
        disposed = true;
        window.removeEventListener('pwa-network-status', handleNetworkStatus as EventListener);
        window.removeEventListener('pwa-install-prompt-available', handleInstallPrompt);
        window.removeEventListener('pwa-update-available', handleUpdate);
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      };
    }

    return () => {
      disposed = true;
      window.removeEventListener('pwa-network-status', handleNetworkStatus as EventListener);
      window.removeEventListener('pwa-install-prompt-available', handleInstallPrompt);
      window.removeEventListener('pwa-update-available', handleUpdate);
    };
  }, []);

  const applyUpdate = async () => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const waiting = reg?.waiting;
        if (waiting) {
          waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      } catch {
        // Fall through to reload regardless.
      }
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  const contextValue: PWAContextType = {
    isOnline,
    isInstallable,
    isRunningAsApp,
    updateAvailable,
    promptInstall: () => pwa.promptInstall(),
    requestNotifications: () => pwa.requestNotificationPermission(),
    sendNotification: (title, options) => pwa.sendNotification(title, options),
    applyUpdate,
  };

  return (
    <PWAContext.Provider value={contextValue}>
      {children}
    </PWAContext.Provider>
  );
}

/**
 * Hook to use PWA context
 */
export function usePWA(): PWAContextType {
  const context = React.useContext(PWAContext);
  if (context === undefined) {
    throw new Error('usePWA must be used within a PWAProvider');
  }
  return context;
}
