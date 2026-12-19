'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Button } from '@/components/ui/button';
import { ChevronLeft, Share2, Check } from 'lucide-react';
import { creators as allCreators, Creator } from '@/lib/services/creators-data';

function ComparePageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [comparedCreators, setComparedCreators] = useState<Creator[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ids = searchParams.get('ids');
    if (!ids) {
      router.push('/creators');
      return;
    }

    const idList = ids.split(',').filter(Boolean);
    const matched = allCreators.filter((c) => idList.includes(c.id));

    if (matched.length < 2) {
      router.push('/creators');
      return;
    }

    setComparedCreators(matched);
    setIsLoading(false);
  }, [searchParams, router]);

  // Keep the URL in sync with the current comparison so it stays shareable.
  useEffect(() => {
    if (isLoading || comparedCreators.length < 2) return;
    const currentIds = searchParams.get('ids');
    const nextIds = comparedCreators.map((c) => c.id).join(',');
    if (currentIds !== nextIds) {
      const params = new URLSearchParams(searchParams.toString());
      params.set('ids', nextIds);
      router.replace(`/compare?${params.toString()}`, { scroll: false });
    }
  }, [comparedCreators, isLoading, searchParams, router]);

  const handleShare = async () => {
    const ids = comparedCreators.map((c) => c.id).join(',');
    const shareUrl = `${window.location.origin}/compare?ids=${encodeURIComponent(ids)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Creator Comparison',
          text: `Compare ${comparedCreators.map((c) => c.name).join(' vs ')}`,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // User cancelled share or clipboard unavailable; no-op.
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Loading comparison...</p>
      </div>
    );
  }

  // Calculate skills overlap
  const allSkills = Array.from(
    new Set(comparedCreators.flatMap((c) => c.skills || []))
  );

  const getSkillOverlap = (skill: string) => {
    return comparedCreators.filter((c) => c.skills?.includes(skill)).length;
  };

  const getSharedSkills = () => {
    return allSkills.filter((skill) => getSkillOverlap(skill) === comparedCreators.length);
  };

  const sharedSkills = getSharedSkills();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />

      <main id="main-content" tabIndex={-1} className="flex-grow">
        {/* Header */}
        <section className="border-b border-border bg-muted/30 py-8">
          <div className="page-container">
            <div className="flex items-center justify-between gap-4 mb-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.back()}
                className="gap-2"
              >
                <ChevronLeft size={16} />
                Back
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleShare}
                className="gap-2"
                aria-label="Share comparison"
              >
                {copied ? <Check size={16} /> : <Share2 size={16} />}
                {copied ? 'Link copied' : 'Share'}
              </Button>
            </div>
            <h1 className="text-4xl font-bold text-foreground mb-2">
              Creator Comparison
            </h1>
            <p className="text-lg text-muted-foreground">
              Side-by-side comparison of {comparedCreators.length} creators
            </p>
          </div>
        </section>

        {/* Comparison Table */}
        <section className="py-12">
          <div className="page-container">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 lg:gap-6">
              {comparedCreators.map((creator) => (
                <div
                  key={creator.id}
                  className="bg-card border border-border rounded-lg overflow-hidden"
                >
                  {/* Creator Header */}
                  <div className="aspect-video bg-gradient-to-br from-primary/20 to-accent/20 overflow-hidden">
                    {creator.coverImage && (
                      <img
                        src={creator.coverImage}
                        alt={creator.name}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="p-6">
                    {/* Name & Title */}
                    <h3 className="text-xl font-bold text-foreground mb-1">
                      {creator.name}
                    </h3>
                    <p className="text-sm text-muted-foreground mb-4">
                      {creator.title}
                    </p>

                    {/* Stats */}
                    {creator.stats && (
                      <div className="grid grid-cols-3 gap-3 mb-6 py-4 border-y border-border">
                        <div className="text-center">
                          <div className="text-lg font-bold text-primary">
                            {creator.stats.projects}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Projects
                          </div>
                        </div>
                        <div className="text-center">
                          <div className="text-lg font-bold text-primary">
                            {creator.stats.clients}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Clients
                          </div>
                        </div>
                        <div className="text-center">
                          <div className="text-lg font-bold text-primary">
                            {creator.stats.experience}y
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Experience
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Rating */}
                    {creator.rating !== undefined && (
                      <div className="mb-4">
                        <p className="text-xs text-muted-foreground font-semibold uppercase mb-2">
                          Rating
                        </p>
                        <div className="flex items-center gap-2">
                          <span className="text-lg font-bold text-primary">
                            {creator.rating}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            ({creator.rating === 0 ? 'No' : creator.rating} reviews)
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Response Time */}
                    <div className="mb-4">
                      <p className="text-xs text-muted-foreground font-semibold uppercase mb-2">
                        Response Time
                      </p>
                      <p className="text-sm font-medium text-foreground">
                        Within 24 hours
                      </p>
                    </div>

                    {/* Price Range */}
                    {creator.hourlyRate && (
                      <div className="mb-4">
                        <p className="text-xs text-muted-foreground font-semibold uppercase mb-2">
                          Hourly Rate
                        </p>
                        <p className="text-sm font-medium text-foreground">
                          ${creator.hourlyRate}/hour
                        </p>
                      </div>
                    )}

                    {/* Availability */}
                    <div className="mb-6">
                      <p className="text-xs text-muted-foreground font-semibold uppercase mb-2">
                        Availability
                      </p>
                      <p className="text-sm font-medium text-green-600">
                        ✓ Available
                      </p>
                    </div>

                    {/* Skills */}
                    <div className="mb-6">
                      <p className="text-xs text-muted-foreground font-semibold uppercase mb-3">
                        Skills
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {creator.skills?.map((skill) => (
                          <span
                            key={skill}
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium transition-colors ${sharedSkills.includes(skill)
                              ? 'bg-primary/10 text-primary'
                              : 'bg-muted text-muted-foreground'}`}
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-muted-foreground">Loading comparison...</p>
        </div>
      }
    >
      <ComparePageInner />
    </Suspense>
  );
}
