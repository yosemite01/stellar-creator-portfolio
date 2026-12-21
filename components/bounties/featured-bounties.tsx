'use client';

import Link from 'next/link';
import { bounties } from '@/lib/services/creators-data';
import { Button } from '@/components/ui/button';
import { ArrowRight, Clock, DollarSign } from 'lucide-react';

export function FeaturedBounties() {
  const featured = bounties.slice(0, 3);

  return (
    <section className="py-16 sm:py-24 border-b border-border" aria-labelledby="featured-bounties-heading">
      <div className="page-container">
        {/* Section Header */}
        <div className="flex items-start justify-between mb-12 sm:mb-16">
          <div>
            <h2
              id="featured-bounties-heading"
              className="text-3xl sm:text-4xl md:text-5xl font-bold text-foreground mb-3"
            >
              Hot Bounties
            </h2>
            <p className="text-muted-foreground max-w-2xl">
              Explore the latest opportunities from leading brands
            </p>
          </div>
          <Button
            variant="outline"
            asChild
            className="hidden sm:inline-flex gap-2"
          >
            <Link href="/bounties" aria-label="View all bounties">
              View All
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </Button>
        </div>

        {/* Bounties Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {featured.map((bounty) => (
            <article
              key={bounty.id}
              aria-labelledby={`featured-bounty-${bounty.id}`}
              className="group relative flex flex-col bg-card border border-border rounded-lg p-6 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex-1">
                  <h3
                    id={`featured-bounty-${bounty.id}`}
                    className="text-lg font-bold text-foreground mb-2 line-clamp-2 group-hover:text-primary transition-colors"
                  >
                    <Link
                      href={`/bounties/${bounty.id}`}
                      className="focus:outline-none after:absolute after:inset-0"
                    >
                      {bounty.title}
                    </Link>
                  </h3>
                  <span className="inline-block text-xs font-semibold px-2 py-1 bg-primary/15 text-primary rounded-full">
                    {bounty.difficulty}
                  </span>
                </div>
              </div>

              {/* Description */}
              <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                {bounty.description}
              </p>

              {/* Meta Information */}
              <div className="space-y-2 mb-4 py-4 border-y border-border/50">
                <div className="flex items-center gap-2">
                  <DollarSign size={16} className="text-accent" aria-hidden="true" />
                  <span className="text-sm font-semibold text-foreground">
                    ${bounty.budget.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-accent" aria-hidden="true" />
                  <span className="text-sm text-muted-foreground">
                    {Math.ceil(
                      (bounty.deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                    )}{' '}
                    days left
                  </span>
                </div>
              </div>

              {/* Tags */}
              <div className="flex flex-wrap gap-2 mb-4">
                {bounty.tags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="text-xs px-2 py-1 bg-secondary/50 text-secondary-foreground rounded"
                  >
                    {tag}
                  </span>
                ))}
                {bounty.tags.length > 2 && (
                  <span className="text-xs px-2 py-1 text-muted-foreground">
                    +{bounty.tags.length - 2} more
                  </span>
                )}
              </div>

              {/* Visual CTA indicator; card link handles interaction without nested interactive controls */}
              <span
                aria-hidden="true"
                className="mt-auto inline-flex w-full items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-primary group-hover:bg-primary/10 transition-colors"
              >
                View Details
                <ArrowRight size={16} className="ml-2" aria-hidden="true" />
              </span>
            </article>
          ))}
        </div>

        {/* Mobile View All Button */}
        <div className="sm:hidden">
          <Button className="w-full" asChild>
            <Link href="/bounties" aria-label="View all bounties">
              View All Bounties
              <ArrowRight size={16} className="ml-2" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
