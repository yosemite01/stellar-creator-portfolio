/**
 * Layout for the `(app)` route group (authenticated screens).
 *
 * Registers the shared {@link GlobalHeader} as the stack header so every
 * authenticated screen gets a consistent, platform-aware header. Screens set
 * their header title via the `title` navigation option.
 *
 * Also initializes WatermelonDB sync scheduler and displays sync status
 * indicator in the header.
 */
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { useAuthStore } from '../../src/store/authStore';
import { GlobalHeader, SyncStatusIndicator } from '../../src/components';
import { useSyncScheduler } from '../../utils/SyncScheduler';
import { MiniPlayer } from '../../src/components/MiniPlayer';

/**
 * Stack navigator for authenticated routes, using the global header with sync indicator.
 *
 * @returns A {@link Stack} whose header renders {@link GlobalHeader} with sync status.
 */
export default function AppLayout(): React.JSX.Element {
  const token = useAuthStore((state) => state.token);

  // Initialize sync scheduler
  const syncStatus = useSyncScheduler({
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000',
    accessToken: token ?? '',
    syncIntervalMs: 30000, // 30 seconds
  });

  return (
    <View style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          header: ({ options, navigation, back }) => (
            <GlobalHeader
              title={options.title ?? ''}
              showBackButton={back !== undefined}
              onBackPress={navigation.goBack}
              rightAction={<SyncStatusIndicator status={syncStatus} />}
            />
          ),
        }}
      />
      {/* Persistent audio controls; renders nothing until a track is loaded. */}
      <MiniPlayer />
    </View>
  );
}
