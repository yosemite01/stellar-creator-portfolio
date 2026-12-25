'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from '@/components/ui/link';
import { Pencil, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatBudget } from '@/lib/services/creators-data';
import {
  readMySkills,
  recommendBounties,
  writeMySkills,
  type BoardBounty,
} from '@/lib/bounties/board';
import {
  fetchServerRecommendations,
  sendRecommendationFeedback,
  type ServerRecommendation,
} from '@/lib/bounties/recommended-client';

type Applyable = { id: string; title: string; budget: number };

interface Props {
  bounties: BoardBounty[];
  /** Every skill on the board, offered as choices. */
  skills: string[];
  onApply: (bounty: Applyable) => void;
  icon?: ReactNode;
  limit?: number;
}

/**
 * "Recommended for you". Signed-in creators get server-ranked matches from
 * their profile (GET /api/bounties/recommended) with helpful / not-helpful
 * feedback. Everyone else picks skills once (stored locally) and the board
 * ranks open bounties by skill coverage, freshness and competition.
 */
export function BountyRecommendations({ bounties, skills, onApply, icon, limit = 3 }: Props) {
  const [mySkills, setMySkills] = useState<string[]>([]);
  // Server render and first paint show the first-visit skill picker, so the
  // panel already occupies its space before hydration (no layout shift).
  // Returning visitors switch to their matches once storage is read.
  const [editing, setEditing] = useState(true);
  const [server, setServer] = useState<ServerRecommendation[] | null>(null);
  const [feedback, setFeedback] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const stored = readMySkills(window.localStorage);
    setMySkills(stored);
    // First visit: keep the picker open until the viewer presses Done.
    setEditing(stored.length === 0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchServerRecommendations(limit).then((recs) => {
      if (!cancelled && recs && recs.length > 0) setServer(recs);
    });
    return () => {
      cancelled = true;
    };
  }, [limit]);

  const rate = (r: ServerRecommendation, helpful: boolean) => {
    setFeedback((f) => ({ ...f, [r.bounty.id]: helpful }));
    void sendRecommendationFeedback(r.bounty.id, helpful, r.score);
  };

  const recs = useMemo(() => recommendBounties(bounties, mySkills, limit), [bounties, mySkills, limit]);

  const toggle = (s: string) => {
    const next = mySkills.includes(s) ? mySkills.filter((x) => x !== s) : [...mySkills, s];
    setMySkills(writeMySkills(window.localStorage, next));
  };

  if (server) {
    const shown = server.filter((r) => feedback[r.bounty.id] !== false);
    return (
      <section
        aria-labelledby="recs-heading"
        className="rounded-xl border border-primary/20 bg-gradient-to-br from-primary/5 to-transparent p-5"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="recs-heading" className="flex items-center gap-2 font-semibold text-foreground">
            {icon}
            Recommended for you
          </h2>
          <span className="text-xs text-muted-foreground">Based on your creator profile</span>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Thanks. We&apos;ll tune your matches; check back soon.</p>
        ) : (
          <ol aria-label="Recommended bounties" className="grid gap-3 md:grid-cols-3">
            {shown.map((r) => (
              <li key={r.bounty.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/bounties/${r.bounty.id}`} className="text-sm font-medium leading-snug hover:text-primary">
                    {r.bounty.title}
                  </Link>
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary" title="Match score">
                    {Math.round(Math.min(r.score, 100))}%
                  </span>
                </div>
                <p className="text-sm font-semibold">{formatBudget(r.bounty.budget, 'USD')}</p>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {r.reasons.slice(0, 3).map((reason) => (
                    <li key={reason}>• {reason}</li>
                  ))}
                </ul>
                <div className="mt-auto flex items-center gap-2 pt-1">
                  <Button size="sm" variant="outline" className="flex-1" onClick={() => onApply(r.bounty)} aria-label={`Apply to ${r.bounty.title} (recommended)`}>
                    Apply
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label={`Good match: ${r.bounty.title}`}
                    aria-pressed={feedback[r.bounty.id] === true}
                    onClick={() => rate(r, true)}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label={`Not for me: ${r.bounty.title}`}
                    onClick={() => rate(r, false)}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  }

  const picker = (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Pick the skills you offer. We&apos;ll match you to open bounties that need them. Saved on this device only.
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Your skills">
        {skills.map((s) => {
          const on = mySkills.includes(s);
          return (
            <button
              key={s}
              type="button"
              onClick={() => toggle(s)}
              aria-pressed={on}
              aria-label={`My skill ${s}`}
              className={`rounded-full border px-2.5 py-1 text-xs transition-colors focus:outline-none focus:ring-2 focus:ring-ring ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:border-primary'}`}
            >
              {s}
            </button>
          );
        })}
      </div>
      {mySkills.length > 0 && (
        <Button size="sm" onClick={() => setEditing(false)}>
          Done
        </Button>
      )}
    </div>
  );

  return (
    <section
      aria-labelledby="recs-heading"
      className="rounded-xl border border-primary/20 bg-gradient-to-br from-primary/5 to-transparent p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="recs-heading" className="flex items-center gap-2 font-semibold text-foreground">
          {icon}
          Recommended for you
        </h2>
        {mySkills.length > 0 && !editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Edit skills ({mySkills.length})
          </Button>
        )}
      </div>

      {editing ? (
        picker
      ) : recs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No open bounties match your skills right now. Try adding more skills, or save a search to check back later.
        </p>
      ) : (
        <ol aria-label="Recommended bounties" className="grid gap-3 md:grid-cols-3">
          {recs.map(({ bounty, matched, reasons, score }) => (
            <li key={bounty.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/bounties/${bounty.id}`} className="text-sm font-medium leading-snug hover:text-primary">
                  {bounty.title}
                </Link>
                <span
                  className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
                  title="Match score"
                >
                  {Math.min(score, 100)}%
                </span>
              </div>
              <p className="text-sm font-semibold">{formatBudget(bounty.budget, bounty.currency)}</p>
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {reasons.map((r) => (
                  <li key={r}>• {r}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                <span className="sr-only">Matching skills: </span>
                {matched.join(', ')}
              </p>
              <Button size="sm" variant="outline" className="mt-auto" onClick={() => onApply(bounty)} aria-label={`Apply to ${bounty.title} (recommended)`}>
                Apply
              </Button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
