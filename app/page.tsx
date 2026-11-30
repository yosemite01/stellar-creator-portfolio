'use client';

import { useRouter } from 'next/navigation';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { CreatorCard } from '@/components/cards/creator-card';
import { Button } from '@/components/ui/button';
import { ArrowRight, Sparkles, Users, Target } from 'lucide-react';
import { trpc } from '@/lib/trpc-client';
import { TestimonialsSection } from '@/components/marketing/testimonials';
import { FeaturedBounties } from '@/components/bounties/featured-bounties';
import { AnimatedCounter } from '@/components/marketing/animated-counter';
import { CardSkeletonGrid } from '@/components/skeletons/card-skeleton';

export default function Home() {
  const router = useRouter();
  const featuredQuery = trpc.creators.featured.useQuery({ limit: 3 });
  const statsQuery = trpc.creators.stats.useQuery();

  const creatorCount = statsQuery.data?.creatorCount ?? 0;
  const projectCount = statsQuery.data?.projectCount ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />

      <main id="main-content" tabIndex={-1} className="flex-grow">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-border/40">
          {/* Minimal Background - Professional Look */}
          <div className="absolute inset-0 bg-gradient-to-b from-primary/5 via-transparent to-transparent" />

          <div className="relative page-container py-16 sm:py-24 md:py-32 animate-fade-in">
            <div className="text-center max-w-4xl mx-auto">
              {/* Subtitle Badge */}
              <p className="text-sm font-semibold text-primary mb-4 uppercase tracking-wide">
                Creator Marketplace & Bounty Platform
              </p>

              {/* Main Heading */}
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold text-foreground mb-6 text-balance leading-tight">
                Connect with World-Class Creative Talent
              </h1>

              {/* Subheading */}
              <p className="text-base sm:text-lg text-muted-foreground mb-8 max-w-3xl mx-auto text-balance leading-relaxed">
                Discover, hire, and collaborate with exceptional creators across design, writing, marketing, product management, and 10+ more disciplines. Post bounties, find freelancers, and build amazing projects.
              </p>

              {/* CTA Buttons */}
              <div className="flex flex-col sm:flex-row gap-4 justify-center items-center sm:items-stretch mb-8">
                <Button
                  size="lg"
                  className="w-full sm:w-auto shadow-lg shadow-primary/30 hover:shadow-xl hover:shadow-primary/40 hover:-translate-y-1 transition-all duration-200"
                  onClick={() => router.push('/creators')}
                >
                  Browse Creators
                  <ArrowRight size={18} className="ml-2 group-hover:translate-x-1 transition-transform" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="w-full sm:w-auto hover:bg-accent/10 hover:border-accent/60 hover:-translate-y-1 transition-all duration-200"
                  onClick={() => router.push('/bounties')}
                >
                  Post a Bounty
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* Stats Section */}
        <section className="py-12 sm:py-16 border-b border-border bg-muted/30">
          <div className="page-container">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
              <AnimatedCounter value={creatorCount} label="Tamgora Creators" suffix="+" />
              <AnimatedCounter value={projectCount} label="Incredible Projects" suffix="+" />
              <AnimatedCounter value={15} label="Non-Tech Disciplines" suffix="+" />
            </div>
          </div>
        </section>

        {/* Featured Bounties Section */}
        <FeaturedBounties />

        {/* Featured Creators Section */}
        <section className="py-16 sm:py-24">
          <div className="page-container">
            {/* Section Header */}
            <div className="text-center mb-12 sm:mb-16">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-foreground mb-3 sm:mb-4">
                Featured Creators
              </h2>
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
                Discover exceptional talent across 15+ disciplines. From UX design to community management.
              </p>
            </div>

            {/* Creators Grid */}
            {featuredQuery.isLoading ? (
              <CardSkeletonGrid count={3} />
            ) : featuredQuery.isError ? (
              <div className="text-center py-12 mb-12">
                <p className="text-muted-foreground">
                  Unable to load creators right now. Please try again later.
                </p>
              </div>
            ) : (featuredQuery.data ?? []).length === 0 ? (
              <div className="text-center py-12 mb-12">
                <p className="text-muted-foreground">
                  No creators yet. Be the first to join the marketplace.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
                {(featuredQuery.data ?? []).map((creator) => (
                  <CreatorCard key={creator.id} creator={creator as any} />
                ))}
              </div>
            )}

            {/* View All CTA */}
            <div className="text-center mt-12">
              <Button size="lg" variant="outline" className="group" onClick={() => router.push('/creators')}>
                View All Creators
                <ArrowRight size={18} className="ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </div>
          </div>
        </section>

        {/* Testimonials Section */}
        <TestimonialsSection />

        {/* Features Section */}
        <section className="py-16 sm:py-24 bg-muted/30 border-b border-border">
          <div className="page-container">
            <div className="text-center mb-12 sm:mb-16">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-foreground mb-3">
                Why Choose Tamgora?
              </h2>
              <p className="text-muted-foreground max-w-2xl mx-auto">
                The platform built for non-technical talent in tech
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
              {/* Feature 1 */}
              <div className="bg-card border border-border rounded-lg p-6 sm:p-8 hover:shadow-lg transition-all duration-300">
                <div className="w-10 h-10 bg-primary/15 rounded-lg flex items-center justify-center mb-4">
                  <Users size={20} className="text-primary" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-foreground mb-3">
                  Connect & Collaborate
                </h3>
                <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                  Network with industry leaders and find perfect collaborators for your next project.
                </p>
              </div>

              {/* Feature 2 */}
              <div className="bg-card border border-border rounded-lg p-6 sm:p-8 hover:shadow-lg transition-all duration-300">
                <div className="w-10 h-10 bg-accent/15 rounded-lg flex items-center justify-center mb-4">
                  <Target size={20} className="text-accent" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-foreground mb-3">
                  Bounty Opportunities
                </h3>
                <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                  Participate in exclusive bounties and showcase your expertise to potential clients.
                </p>
              </div>

              {/* Feature 3 */}
              <div className="bg-card border border-border rounded-lg p-6 sm:p-8 hover:shadow-lg transition-all duration-300">
                <div className="w-10 h-10 bg-secondary/15 rounded-lg flex items-center justify-center mb-4">
                  <Sparkles size={20} className="text-secondary" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-foreground mb-3">
                  Showcase Your Work
                </h3>
                <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                  Build a portfolio that highlights your unique skills and attracts top opportunities.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
