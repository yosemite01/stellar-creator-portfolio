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
const navigatorPath = path.join(__dirname, '..', 'navigation', 'AppNavigator.tsx');
const screensIndexPath = path.join(screensDir, 'index.ts');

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

  it('registers one navigator route per consolidated screen', () => {
    const navigatorSource = fs.readFileSync(navigatorPath, 'utf8');

    for (const routeName of ['CreatorProfile', 'FreelancerDirectory', 'FreelancerProfile', 'Messaging']) {
      const registrations = navigatorSource.match(new RegExp(`name="${routeName}"`, 'g')) ?? [];
      expect(registrations).toHaveLength(1);
    }

    for (const retiredName of retiredScreens.map((file) => file.replace(/\.tsx$/, ''))) {
      expect(navigatorSource).not.toContain(retiredName);
    }
  });

  it('does not re-export retired screens from the screens barrel', () => {
    const indexSource = fs.readFileSync(screensIndexPath, 'utf8');

    for (const retiredName of retiredScreens.map((file) => file.replace(/\.tsx$/, ''))) {
      expect(indexSource).not.toContain(retiredName);
    }
  });
});
