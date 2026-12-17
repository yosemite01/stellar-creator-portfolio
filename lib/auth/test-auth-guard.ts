/**
 * Guard for the E2E-only `/api/test/*` endpoints (issue #1912).
 *
 * The test sign-in route can mint sessions for any role, including ADMIN, so
 * it must never be reachable on a real deployment. NODE_ENV alone is not
 * enough: preview/staging deploys are sometimes run with
 * NODE_ENV=development. The endpoint is therefore only enabled when BOTH:
 *   - NODE_ENV is `test` or `development`, and
 *   - the explicit opt-in flag `E2E_TEST_AUTH=1` is set.
 */
export function isTestAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = env.NODE_ENV;
  if (nodeEnv !== 'test' && nodeEnv !== 'development') return false;
  return env.E2E_TEST_AUTH === '1';
}

export const TEST_API_PREFIX = '/api/test';

export function isTestApiPath(pathname: string): boolean {
  return pathname === TEST_API_PREFIX || pathname.startsWith(`${TEST_API_PREFIX}/`);
}
