import nextConfig from 'eslint-config-next';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import i18nPlugin from './eslint-plugin-i18n.js';
import kmsPlugin from './eslint-plugin-kms.js';

/** @type {import('eslint').Linter.Config[]} */
const eslintConfig = [
  {
    // Sub-projects with their own toolchains (and, for mobile, their own
    // React Native lint rules), plus generated and vendored output.
    ignores: [
      'mobile/**',
      'lib/generated/**',
      'backend/**',
      'contracts/**',
      'load-tests/**',
      'infrastructure/**',
      'helm/**',
      'public/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
    ],
  },
  ...nextConfig,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      kms: kmsPlugin,
    },
    rules: {
      // Warn until existing direct process.env secret reads are migrated to
      // getSecretValue(); promote to 'error' once the count reaches zero.
      'kms/no-direct-env-read': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'prefer-const': 'warn',
      'quotes': ['error', 'single', { avoidEscape: true }],
      'react/no-unescaped-entities': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    // Playwright fixtures call `use()`, which is not a React hook.
    files: ['e2e/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
    },
  }
];

export default eslintConfig;
