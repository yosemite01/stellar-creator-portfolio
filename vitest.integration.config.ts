import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
  test: {
    environment: 'node',
    globals: true,
    globalSetup: ['./__tests__/integration/setup/global-setup.ts'],
    setupFiles: ['./vitest.setup.ts'],
    include: ['__tests__/integration/**/*.integration.test.ts'],
    testTimeout: 30000,
    // Suites share one database (and some truncate every table), so run
    // files one at a time.
    fileParallelism: false,
  },
});
