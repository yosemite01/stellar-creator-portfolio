import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { MAIN_CONTENT_ID, SkipLink } from './skip-link';

describe('SkipLink', () => {
  it('links to the main content landmark', () => {
    render(<SkipLink />);
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', `#${MAIN_CONTENT_ID}`);
  });

  it('every page that renders <main> gives it the skip target id', () => {
    const appDir = path.resolve(__dirname, '../../app');
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name !== 'api') walk(full);
        } else if (name === 'page.tsx') pages.push(full);
      }
    };
    walk(appDir);
    const missing = pages.filter((p) => {
      const src = readFileSync(p, 'utf8');
      return src.includes('<main') && !src.includes(`id="${MAIN_CONTENT_ID}"`);
    });
    expect(missing.map((p) => path.relative(appDir, p))).toEqual([]);
  });
});
