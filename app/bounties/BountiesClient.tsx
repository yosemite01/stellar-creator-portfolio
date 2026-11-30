'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Bookmark, BookmarkPlus, SlidersHorizontal, Sparkles, Search, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { trpc } from '@/lib/trpc-client';
import { isValidStellarAddress } from '@/lib/utils/stellar-address';
import type { Bounty } from '@/lib/services/creators-data';
import { BountyBoardCard } from '@/components/bounties/board/bounty-board-card';
import { BoardFiltersPanel } from '@/components/bounties/board/board-filters';
import { BountyRecommendations } from '@/components/bounties/board/bounty-recommendations';
import {
  applyBoardFilters,
  collectCategories,
  collectSkills,
  countActiveFilters,
  countMatches,
  deleteSavedSearch,
  describeFilters,
  EMPTY_FILTERS,
  filtersFromParams,
  filtersToParams,
  normalizeBounty,
  readSavedSearches,
  saveSearch,
  SORT_LABELS,
  SORTS,
  type BoardFilters,
  type BoardSort,
  type RawBounty,
  type SavedSearch,
} from '@/lib/bounties/board';

/** Fields the apply modal needs. */
type BountyListItem = { id: string; title: string; budget: number };

interface ApplyModalProps {
  bounty: BountyListItem;
  onClose: () => void;
}

function ApplyModal({ bounty, onClose }: ApplyModalProps) {
  const [walletAddress, setWalletAddress] = useState('');
  const [budget, setBudget] = useState(bounty.budget);
  const [timeline, setTimeline] = useState(14);
  const [proposal, setProposal] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  
  // Use tRPC mutation for escrow creation
  const createEscrowMutation = trpc.escrow.create.useMutation({
    onSuccess: (data: any) => {
      setSuccess({ txHash: data.txHash, escrowId: data.escrowId });
    },
    onError: (error: any) => {
      setError(error.message);
    },
  });

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ txHash: string; escrowId: string } | null>(null);

  useEffect(() => {
    previousActiveElement.current = document.activeElement as HTMLElement;
    if (modalRef.current) {
      modalRef.current.focus();
    }
    return () => {
      previousActiveElement.current?.focus();
    };
  }, []);

  const handleKeyDown = (e: any) => {
    if (e.key === 'Escape') {
      onClose();
    }
    if (e.key === 'Tab') {
      const focusableElements = modalRef.current?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusableElements) {
        const firstElement = focusableElements[0] as HTMLElement;
        const lastElement = focusableElements[focusableElements.length - 1] as HTMLElement;
        if (e.shiftKey && document.activeElement === firstElement) {
          e.preventDefault();
          lastElement.focus();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    }
  };

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    setError(null);
    if (!proposal.trim()) { setError('Proposal is required.'); return; }
    if (budget <= 0) { setError('Budget must be positive.'); return; }
    if (!isValidStellarAddress(walletAddress)) {
      setError('Enter a valid Stellar wallet address (G...).');
      return;
    }
    
    createEscrowMutation.mutate({
      bountyId: bounty.id,
      payerAddress: walletAddress.trim(),
      payeeAddress: 'PAYEE_ADDRESS_PLACEHOLDER', // Replace with actual payee
      amount: budget,
      token: 'USDC', // Default token
    });
  };

  const submitting = createEscrowMutation.isPending;

  const inputCls = 'w-full px-3 py-2 text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-primary';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Apply to ${bounty.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="bg-card border border-border rounded-xl p-6 w-full max-w-lg mx-4 space-y-4 focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">Apply: {bounty.title}</h2>
          <button 
            aria-label="Close modal" 
            onClick={onClose} 
            className="text-muted-foreground hover:text-foreground p-2 rounded hover:bg-secondary/50 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            ✕
          </button>
        </div>

        <div className="text-xs bg-muted/50 border border-border rounded-md px-3 py-2 text-muted-foreground">
          🔒 Escrow-protected payment — funds are held securely until delivery is confirmed.
        </div>

        {success ? (
          <div data-testid="apply-success" className="space-y-2 text-sm text-foreground">
            <p className="font-semibold text-green-600">Application submitted!</p>
            <p>Your escrow transaction has been recorded.</p>
            <p className="text-xs text-muted-foreground">Escrow ID: {success.escrowId} · TX: {success.txHash}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* noValidate: handleSubmit validates so errors reach the role="alert" region */}
            <div>
              <label htmlFor="wallet-address" className="block text-sm font-medium text-foreground mb-1">Stellar Wallet Address</label>
              <input 
                id="wallet-address" 
                type="text" 
                value={walletAddress} 
                onChange={e => setWalletAddress(e.target.value)} 
                className={inputCls} 
                placeholder="G..." 
                aria-required="true"
                aria-invalid={!!error && !isValidStellarAddress(walletAddress)}
              />
            </div>
            <div>
              <label htmlFor="proposed-budget" className="block text-sm font-medium text-foreground mb-1">Proposed Budget (USD)</label>
              <input 
                id="proposed-budget" 
                type="number" 
                value={budget} 
                onChange={e => setBudget(Number(e.target.value))} 
                min={1} 
                className={inputCls}
                aria-required="true"
                aria-invalid={!!error && budget <= 0}
              />
            </div>
            <div>
              <label htmlFor="delivery-timeline" className="block text-sm font-medium text-foreground mb-1">Delivery Timeline (days)</label>
              <input 
                id="delivery-timeline" 
                type="number" 
                value={timeline} 
                onChange={e => setTimeline(Number(e.target.value))} 
                min={1} 
                className={inputCls}
                aria-required="true"
              />
            </div>
            <div>
              <label htmlFor="proposal-text" className="block text-sm font-medium text-foreground mb-1">Proposal</label>
              <textarea 
                id="proposal-text" 
                value={proposal} 
                onChange={e => setProposal(e.target.value)} 
                rows={4} 
                className={inputCls} 
                placeholder="Describe your approach..."
                aria-required="true"
                aria-invalid={!!error && !proposal.trim()}
              />
            </div>
            {error && <p role="alert" aria-live="assertive" className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-3 justify-end">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
              <Button type="submit" disabled={submitting} aria-busy={submitting}>
                {submitting ? 'Submitting...' : 'Submit'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function BountiesClient({ bounties }: { bounties: Bounty[] }) {
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_FILTERS);
  const [activeBounty, setActiveBounty] = useState<BountyListItem | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Use tRPC query for bounties
  const bountiesQuery = trpc.bounties.list.useQuery({ take: 50 });

  // Fall back to the server-provided list until (or unless) the query resolves
  // with rows. An empty database should not blank out the seed board.
  const remote = bountiesQuery.data?.bounties as RawBounty[] | undefined;
  const allBounties = useMemo(
    () => (remote && remote.length > 0 ? remote : (bounties as RawBounty[])).map(normalizeBounty),
    [remote, bounties],
  );

  // Restore filters from the URL and saved searches from storage after mount
  // (reading them during render would mismatch the server HTML).
  useEffect(() => {
    setFilters(filtersFromParams(new URLSearchParams(window.location.search)));
    setSaved(readSavedSearches(window.localStorage));
    setHydrated(true);
  }, []);

  // Mirror filters into the URL so searches are shareable and survive reloads.
  useEffect(() => {
    if (!hydrated) return;
    const qs = filtersToParams(filters).toString();
    const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [filters, hydrated]);

  const categories = useMemo(() => collectCategories(allBounties), [allBounties]);
  const skills = useMemo(() => collectSkills(allBounties), [allBounties]);
  const filtered = useMemo(() => applyBoardFilters(allBounties, filters), [allBounties, filters]);
  const activeCount = countActiveFilters(filters);

  const resetFilters = useCallback(() => setFilters((f) => ({ ...EMPTY_FILTERS, sort: f.sort })), []);

  const handleSave = () => {
    const name = window.prompt('Name this search', describeFilters(filters));
    if (name === null) return;
    setSaved(saveSearch(window.localStorage, name, filters));
  };

  const currentQuery = filtersToParams(filters).toString();
  const isCurrentSaved = saved.some((s) => s.query === currentQuery);

  return (
    <>
      {activeBounty && <ApplyModal bounty={activeBounty} onClose={() => setActiveBounty(null)} />}

      {/* Hero */}
      <section className="border-b border-border bg-muted/30 py-12 sm:py-16">
        <div className="page-container">
          <h1 className="text-4xl sm:text-5xl font-bold text-foreground mb-3">Bounty Marketplace</h1>
          <p className="text-lg text-muted-foreground max-w-2xl">
            Discover short-term, high-impact projects. Apply with your proposal and get paid via escrow.
          </p>
        </div>
      </section>

      {/* Toolbar */}
      <section
        aria-label="Search and sort bounties"
        className="border-b border-border py-4 sticky top-16 bg-background/80 backdrop-blur-md z-40"
      >
        <div className="page-container flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="bounty-search" className="sr-only">Search bounties</label>
            <Input
              id="bounty-search"
              type="search"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              placeholder="Search by title, skill or keyword…"
              className="pl-9"
            />
          </div>
          <label htmlFor="bounty-sort" className="sr-only">Sort bounties</label>
          <select
            id="bounty-sort"
            value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value as BoardSort })}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>{SORT_LABELS[s]}</option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-controls="bounty-filters"
          >
            <SlidersHorizontal className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Filters{activeCount > 0 ? ` (${activeCount})` : ''}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSave}
            disabled={activeCount === 0 || isCurrentSaved}
          >
            {isCurrentSaved ? (
              <Bookmark className="mr-1.5 h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <BookmarkPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            )}
            {isCurrentSaved ? 'Saved' : 'Save search'}
          </Button>
        </div>

        {saved.length > 0 && (
          <div className="page-container mt-3">
            <ul aria-label="Saved searches" className="flex gap-2 overflow-x-auto pb-1">
              {saved.map((s) => {
                const active = s.query === currentQuery;
                return (
                  <li key={s.id} className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => setFilters(filtersFromParams(new URLSearchParams(s.query)))}
                      aria-pressed={active}
                      className={`rounded-l-full border px-3 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring ${active ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-muted'}`}
                    >
                      {s.name}
                      <span className="ml-1.5 text-muted-foreground">{countMatches(allBounties, s)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSaved(deleteSavedSearch(window.localStorage, s.id))}
                      aria-label={`Delete saved search ${s.name}`}
                      className="rounded-r-full border border-l-0 border-border px-2 py-1 text-muted-foreground hover:text-destructive focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <section className="py-10">
        <div className="page-container grid gap-8 lg:grid-cols-[260px_1fr]">
          <aside
            id="bounty-filters"
            aria-label="Bounty filters"
            className={`${showFilters ? 'block' : 'hidden'} lg:block lg:sticky lg:top-40 lg:self-start`}
          >
            <BoardFiltersPanel
              filters={filters}
              onChange={setFilters}
              categories={categories}
              skills={skills}
            />
            {activeCount > 0 && (
              <Button size="sm" variant="ghost" onClick={resetFilters} aria-label="Reset all filters" className="mt-4">
                <X className="mr-1 h-4 w-4" aria-hidden="true" />
                Reset Filters
              </Button>
            )}
          </aside>

          <div className="min-w-0 space-y-8">
            <BountyRecommendations
              bounties={allBounties}
              skills={skills}
              onApply={setActiveBounty}
              icon={<Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />}
            />

            <div>
              <p className="text-sm text-muted-foreground mb-6" aria-live="polite">
                {filtered.length > 0
                  ? `Showing ${filtered.length} bounties`
                  : 'No bounties match the selected filters.'}
              </p>

              {filtered.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 lg:gap-6">
                  {filtered.map((bounty) => (
                    <BountyBoardCard key={bounty.id} bounty={bounty} onApply={setActiveBounty} highlightSkills={filters.skills} />
                  ))}
                </div>
              ) : (
                <div className="text-center py-16 rounded-xl border border-dashed border-border">
                  <p className="text-muted-foreground mb-4">Try removing a filter or broadening your search.</p>
                  <Button variant="outline" onClick={resetFilters}>Reset Filters</Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
