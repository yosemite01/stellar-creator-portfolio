/**
 * Global Jest setup.
 *
 * - Wires up the gesture-handler test shims so components wrapped in
 *   <GestureHandlerRootView> render under react-test-renderer.
 * - Provides an in-memory AsyncStorage mock for store/persistence tests.
 */
require('react-native-gesture-handler/jestSetup');

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// SafeAreaProvider renders nothing until native insets arrive; use the
// library's static mock so trees under it render in tests.
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);
