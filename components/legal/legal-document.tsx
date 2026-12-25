import type { ReactNode } from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';

export interface LegalSection {
  id: string;
  heading: string;
  body: ReactNode;
}

interface LegalDocumentProps {
  title: string;
  sections: LegalSection[];
}

/**
 * Shared shell for the legal pages (/privacy, /terms).
 *
 * The copy rendered here is a generic DRAFT TEMPLATE. It has not been
 * reviewed by a lawyer and must be replaced or approved by legal counsel
 * before the platform relies on it.
 */
export function LegalDocument({ title, sections }: LegalDocumentProps) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />

      <main id="main-content" tabIndex={-1} className="flex-grow">
        <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <h1 className="text-3xl sm:text-4xl font-bold text-foreground mb-6">{title}</h1>

          <div
            role="note"
            className="mb-10 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground"
          >
            <p className="font-semibold">Draft template: pending legal review</p>
            <p className="mt-1 text-muted-foreground">
              This page is a generic placeholder and is not legal advice. It has not been reviewed by
              a lawyer and does not yet describe binding terms. It will be replaced with a reviewed
              version before launch.
            </p>
          </div>

          <nav aria-label="On this page" className="mb-10">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3">
              On this page
            </h2>
            <ol className="list-decimal pl-5 space-y-1 text-sm">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-primary hover:underline">
                    {s.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="space-y-10">
            {sections.map((s) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-heading`} className="scroll-mt-24">
                <h2 id={`${s.id}-heading`} className="text-xl font-semibold text-foreground mb-3">
                  {s.heading}
                </h2>
                <div className="space-y-3 text-muted-foreground leading-relaxed">{s.body}</div>
              </section>
            ))}
          </div>
        </article>
      </main>

      <Footer />
    </div>
  );
}
