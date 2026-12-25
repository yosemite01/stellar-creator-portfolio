/**
 * Static tests for the typed route constants.
 *
 * Verifies the shape and values of `ROUTES`, and that every declared route has
 * a matching Expo Router file under `app/`, so a renamed or deleted screen
 * cannot leave a dangling navigation target behind.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ROUTES, type AppRoute } from '../constants/routes';

const allRoutes: AppRoute[] = [...Object.values(ROUTES.AUTH), ...Object.values(ROUTES.APP)];
const appDir = path.join(__dirname, '..', '..', 'app');

describe('ROUTES', () => {
  it('exposes the expected route groups', () => {
    expect(Object.keys(ROUTES).sort()).toEqual(['APP', 'AUTH']);
  });

  it('declares the expected auth routes', () => {
    expect(Object.keys(ROUTES.AUTH).sort()).toEqual(['LOGIN', 'REGISTER']);
    expect(ROUTES.AUTH.LOGIN).toBe('/(auth)/login');
    expect(ROUTES.AUTH.REGISTER).toBe('/(auth)/register');
  });

  it('declares the expected app routes', () => {
    expect(Object.keys(ROUTES.APP).sort()).toEqual([
      'ACTIVITY', 'AUDIO', 'BIOMETRIC', 'BOUNTIES', 'BOUNTY', 'CREATOR', 'CREATORS', 'EXPLORE',
      'HOME', 'MESSAGES', 'MULTISIG', 'P2P', 'PREFERENCES', 'PROFILE',
    ]);
    expect(ROUTES.APP.HOME).toBe('/(app)/home');
    expect(ROUTES.APP.BIOMETRIC).toBe('/(app)/biometric-auth');
    expect(ROUTES.APP.ACTIVITY).toBe('/(app)/activity');
    expect(ROUTES.APP.PROFILE).toBe('/(app)/profile');
    expect(ROUTES.APP.BOUNTY).toBe('/(app)/bounty');
  });

  it('uses absolute, route-group-prefixed paths for every route', () => {
    for (const route of allRoutes) {
      expect(route).toMatch(/^\/\((auth|app)\)\//);
    }
  });

  it('does not contain duplicate route strings', () => {
    expect(new Set(allRoutes).size).toBe(allRoutes.length);
  });

  it.each(allRoutes)('has an app/ route file for %s', (route) => {
    expect(fs.existsSync(path.join(appDir, `${route.slice(1)}.tsx`))).toBe(true);
  });
});
