import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@/components/providers/i18n-provider';
import AdminBountiesPage from '@/app/admin/bounties/page';
import AdminReportsPage from '@/app/admin/reports/page';

function createFetchMock() {
  const localesDir = join(process.cwd(), 'public/locales');
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    const localeMatch = url.match(/\/locales\/(en|es|fr|de|ar)\.json/);
    if (localeMatch) {
      const body = readFileSync(join(localesDir, `${localeMatch[1]}.json`), 'utf8');
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.startsWith('/api/admin/bounties')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'b-1',
              title: 'Localized Bounty',
              category: 'Design',
              postedAt: '2026-12-01',
              postedBy: 'Alice',
              budget: 1500,
              status: 'flagged',
              applicants: 4,
              flagReason: 'Needs review',
            },
          ],
          total: 1,
          flaggedCount: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/admin/moderation')) {
      return new Response(
        JSON.stringify({ items: [], total: 0 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
}

describe('Localized admin pages (#2003)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    document.cookie = 'NEXT_LOCALE=; path=/; max-age=0';
    globalThis.fetch = createFetchMock();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders AdminBountiesPage in Spanish when locale is es', async () => {
    localStorage.setItem('stellar_locale', 'es');
    render(
      <I18nProvider>
        <AdminBountiesPage />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Moderación de recompensas' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Buscar recompensas')).toBeInTheDocument();
    expect(screen.getByLabelText('Filtrar por estado')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('1 recompensa marcada requiere revisión')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Aprobar/i })).toBeInTheDocument();
    });
  });

  it('renders AdminReportsPage in French when locale is fr', async () => {
    localStorage.setItem('stellar_locale', 'fr');
    render(
      <I18nProvider>
        <AdminReportsPage />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'File de modération de contenu' })).toBeInTheDocument();
    });
    expect(screen.getByText('Exporter les rapports')).toBeInTheDocument();
    expect(screen.getByLabelText('Date de début')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Aucun signalement dans cette catégorie')).toBeInTheDocument();
    });
  });

  it('renders AdminReportsPage with RTL document dir when locale is ar', async () => {
    localStorage.setItem('stellar_locale', 'ar');
    render(
      <I18nProvider>
        <AdminReportsPage />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'قائمة الإشراف على المحتوى' })).toBeInTheDocument();
    });
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(document.documentElement.getAttribute('lang')).toBe('ar');
  });
});
