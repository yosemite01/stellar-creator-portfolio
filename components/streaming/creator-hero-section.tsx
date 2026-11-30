import { fetchCreatorCore, fetchCreatorSocial } from '@/lib/streaming/chunk-data';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import { HireMeDialog } from '@/components/creators/hire-me-dialog';
import { SocialShare } from '@/components/common/social-share';
import { ReputationBadges } from '@/components/reputation/reputation-badges';
import { formatAvailability, type Creator } from '@/lib/services/creators-data';

/** Public reputation fields only; keeps the client payload small. */
export function pickReputation(c: Creator) {
  return {
    verification: c.verification,
    rating: c.rating,
    reviewCount: c.reviewCount,
    responseTime: c.responseTime,
    stats: c.stats,
  };
}

const AVAILABILITY_DOT: Record<string, string> = {
  available: 'bg-emerald-500',
  limited: 'bg-amber-500',
  unavailable: 'bg-muted-foreground',
};

function CreatorStats({ creator }: { creator: Creator }) {
  const items: { label: string; value: string }[] = [];
  if (creator.rating) {
    items.push({ label: 'Rating', value: `${creator.rating.toFixed(1)} ★${creator.reviewCount ? ` (${creator.reviewCount})` : ''}` });
  }
  if (creator.stats) {
    items.push({ label: 'Projects', value: String(creator.stats.projects) });
    items.push({ label: 'Clients', value: String(creator.stats.clients) });
    items.push({ label: 'Experience', value: `${creator.stats.experience} yrs` });
  }
  if (creator.hourlyRate) items.push({ label: 'Rate', value: `$${creator.hourlyRate}/hr` });
  if (creator.responseTime) items.push({ label: 'Responds in', value: creator.responseTime });
  if (items.length === 0) return null;
  return (
    <dl className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
      {items.map((i) => (
        <div key={i.label} className="bg-card px-4 py-3">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="text-lg font-semibold tabular-nums text-foreground">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function CreatorHeroSection({ id }: { id: string }) {
  const [creator, social] = await Promise.all([fetchCreatorCore(id), fetchCreatorSocial(id)]);
  if (!creator || !social) notFound();

  return (
    <>
      <div className="relative h-48 sm:h-64 w-full bg-muted overflow-hidden">
        <Image
          src={creator.coverImage}
          alt={`${creator.name} cover image`}
          fill
          sizes="100vw"
          className="object-cover"
          priority
          loading="eager"
        />
      </div>

      <div className="page-container">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4 -mt-12 mb-8">
          <div className="relative w-24 h-24 rounded-full overflow-hidden border-4 border-background bg-muted shrink-0">
            <Image src={creator.avatar} alt={creator.name} fill className="object-cover" />
          </div>
          <div className="pb-1">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">{social.name}</h1>
            <p className="text-muted-foreground">{social.title} · {social.discipline}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {creator.availability && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${AVAILABILITY_DOT[creator.availability]}`} />
                  {formatAvailability(creator.availability)}
                </span>
              )}
              <ReputationBadges creator={pickReputation(creator)} max={4} />
            </div>
          </div>
          <div className="sm:ml-auto flex flex-wrap items-center gap-3 pb-1">
            <a href={social.linkedIn} target="_blank" rel="noopener noreferrer"
              className="text-sm px-4 py-2 rounded-md border border-border hover:bg-muted transition-colors">
              LinkedIn
            </a>
            <a href={social.twitter} target="_blank" rel="noopener noreferrer"
              className="text-sm px-4 py-2 rounded-md border border-border hover:bg-muted transition-colors">
              Twitter
            </a>
            <HireMeDialog creatorId={id} creatorName={social.name} skills={creator.skills} />
            <SocialShare
              title={`Check out ${social.name} on Tamgora Creators`}
              description={social.title}
              url={`/creators/${id}`}
              hashtags={['TamgoraCreators', 'Web3', 'Portfolio']}
            />
          </div>
        </div>
        <CreatorStats creator={creator} />
      </div>
    </>
  );
}

export async function CreatorCtaSection({ id }: { id: string }) {
  const social = await fetchCreatorSocial(id);
  if (!social) return null;

  return (
    <div className="mt-16 text-center border border-border rounded-xl p-10 bg-muted/30">
      <h3 className="text-2xl font-bold text-foreground mb-3">Work with {social.name}</h3>
      <p className="text-muted-foreground mb-6">Reach out directly to discuss your project.</p>
      <a href={social.linkedIn} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center justify-center px-6 py-3 bg-primary text-primary-foreground rounded-lg font-semibold hover:bg-primary/90 transition-colors">
        Get In Touch
      </a>
    </div>
  );
}
