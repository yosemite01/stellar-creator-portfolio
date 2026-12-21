# End-to-End (E2E) Testing Guide

This directory contains Playwright end-to-end specifications for Tamgora.

## Available Test Suites

- `e2e/messaging.spec.ts`: Multi-context messaging test verifying message exchange, read receipts, and delivery between two isolated browser sessions (Client and Creator).
- `e2e/auth.spec.ts`: Stellar/Albedo wallet authentication flows.
- `e2e/pwa.spec.ts`: Progressive Web App installation, service worker caching, and offline access.
- `e2e/a11y.spec.ts`: Accessibility audits with axe-core.
- `e2e/upload.spec.ts`: Media upload validation.
- `e2e/hydration.spec.ts`: Hydration gate — fails on React hydration warnings/errors (see below).

## Hydration Gate

Hydration mismatches cause flicker and broken interactivity, so the E2E suite
treats them as hard failures.

The helper in `e2e/fixtures/hydration.ts` exports an extended Playwright `test`
that automatically:

1. Captures every `console` message and `pageerror` emitted by the page.
2. Fails the test if any message matches a React hydration warning/error
   (e.g. `Hydration failed`, `Text content does not match`, `did not match`,
   `There was an error while hydrating`, `Minified React error #418/#423/#425`).
3. Attaches the collected hydration diagnostics to the test report on failure.

### Using the fixture

Import `test` and `expect` from the fixture instead of `@playwright/test`:

```ts
import { test, expect } from './fixtures/hydration';

test('page hydrates cleanly', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading')).toBeVisible();
  // Any hydration warning emitted during the test fails it automatically.
});
```

### Regression coverage

`e2e/hydration.spec.ts` includes a regression test that deliberately renders a
known server/client mismatch and asserts the gate fails, proving the check is
actually wired up and not silently passing.

### Running the hydration gate

```bash
# Run only the hydration suite
pnpm exec playwright test e2e/hydration.spec.ts

# Run the full E2E suite (hydration gate applies to every spec using the fixture)
pnpm run test:e2e
```

## Running Tests Locally

### 1. Run all E2E tests:
```bash
pnpm run test:e2e
```

### 2. Run specifically the multi-context messaging suite:
```bash
pnpm exec playwright test e2e/messaging.spec.ts
```

### 3. Run with UI Mode (interactive debugger):
```bash
pnpm run test:e2e:ui
```

### 4. Run in headed browser mode:
```bash
pnpm exec playwright test e2e/messaging.spec.ts --headed