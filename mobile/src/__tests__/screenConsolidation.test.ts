/**
 * Regression guard for the mobile screen consolidation.
 *
 * Several features had parallel "Enhanced"/"Connected" screen
 * implementations. Navigation now registers one canonical screen per route,
 * so these tests keep the retired files and exports from coming back.
 */
import * as fs from 'fs';
import * as path from 'path';

const screensDir = path.join(__dirname, '..', 'screens');
const appDir = path.join(__dirname, '..', '..', 'app');

function routeSources(dir: string): string {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return routeSources(full);
      return entry.name.endsWith('.tsx') ? fs.readFileSync(full, 'utf8') : '';
    })
    .join('\n');
}

const retiredScreens = [
  'MessagingScreenEnhanced.tsx',
  'FreelancerDirectoryEnhanced.tsx',
  'CreatorProfileScreenConnected.tsx',
];

const canonicalScreens = [
  'MessagingScreen.tsx',
  'FreelancerDirectoryScreen.tsx',
  'CreatorProfileScreen.tsx',
];

describe('consolidated mobile screens', () => {
  it.each(retiredScreens)('does not ship duplicate screen %s', (file) => {
    expect(fs.existsSync(path.join(screensDir, file))).toBe(false);
  });

  it.each(canonicalScreens)('keeps canonical screen %s', (file) => {
    expect(fs.existsSync(path.join(screensDir, file))).toBe(true);
  });

  it('mounts each canonical screen from an app/ route and never a retired one', () => {
    const routes = routeSources(appDir);

    for (const name of canonicalScreens.map((file) => file.replace(/\.tsx$/, ''))) {
      expect(routes).toContain(`screens/${name}'`);
    }

    for (const retiredName of retiredScreens.map((file) => file.replace(/\.tsx$/, ''))) {
      expect(routes).not.toContain(retiredName);
    }
  });

  it('has a single navigation system (no react-navigation AppNavigator)', () => {
    expect(fs.existsSync(path.join(__dirname, '..', 'navigation', 'AppNavigator.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(__dirname, '..', 'index.tsx'))).toBe(false);
  });
});
