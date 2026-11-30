'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Calendar, Layers, TrendingUp, PlayCircle } from 'lucide-react';
import type { Project } from '@/lib/services/creators-data';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProjectCover } from '@/components/portfolio/project-cover';
import { getProjectDetail, getProjectStatus, getProjectTechStack } from '@/lib/utils/project-helpers';
import { extractHighlights, toEmbed, type Embed } from '@/lib/portfolio/embeds';
import { richTextToPlainText } from '@/lib/rich-text/sanitize';
import { cn } from '@/lib/utils';

type Slide =
  | { kind: 'image'; src?: string; alt: string; caption?: string }
  | { kind: 'embed'; embed: Embed; caption?: string };

/** Cover first, then gallery media. Embeds that aren't allowlisted are dropped. */
export function buildSlides(project: Project): Slide[] {
  const slides: Slide[] = [{ kind: 'image', src: project.image, alt: project.title }];
  for (const m of project.media ?? []) {
    if (m.type === 'image') slides.push({ kind: 'image', src: m.src, alt: m.alt, caption: m.caption });
    else {
      const embed = toEmbed(m.url, m.caption ?? project.title);
      if (embed) slides.push({ kind: 'embed', embed, caption: m.caption });
    }
  }
  // A project link to a video/prototype doubles as an embed.
  const linkEmbed = toEmbed(project.link, project.title);
  if (linkEmbed && !slides.some((s) => s.kind === 'embed' && s.embed.src === linkEmbed.src)) {
    slides.push({ kind: 'embed', embed: linkEmbed });
  }
  return slides;
}

const statusStyles: Record<string, string> = {
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  'in-progress': 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  archived: 'bg-muted text-muted-foreground border-border',
};

const plain = (s: string) => (s.startsWith('<') ? richTextToPlainText(s) : s);

interface Props {
  projects: Project[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
}

/**
 * Full case-study view for a portfolio project: media gallery (images and
 * safe embeds), challenge / approach / outcome narrative, measurable
 * highlights, stack and timeline. Arrow keys move between projects; the
 * gallery has its own prev/next. Callers key it by project so the
 * gallery position resets when the project changes.
 */
export function CaseStudyDialog({ projects, index, onIndexChange }: Props) {
  const project = index !== null ? projects[index] : null;
  const [slide, setSlide] = useState(0);

  const slides = useMemo(() => (project ? buildSlides(project) : []), [project]);
  if (!project || index === null) return null;

  const status = getProjectStatus(project);
  const tech = getProjectTechStack(project);
  const cs = project.caseStudy;
  const narrative = cs && (cs.challenge || cs.approach || cs.outcome);
  const highlights = extractHighlights(
    [cs?.outcome, getProjectDetail(project)].filter(Boolean).map((s) => plain(s!)).join(' '),
  );
  const current = slides[Math.min(slide, slides.length - 1)];
  const hasPrev = index > 0;
  const hasNext = index < projects.length - 1;

  const onKeyDown = (e: KeyboardEvent) => {
    // Leave arrows alone inside form fields or the embed.
    if ((e.target as HTMLElement).closest('input, textarea, iframe')) return;
    if (e.key === 'ArrowRight' && hasNext) onIndexChange(index + 1);
    if (e.key === 'ArrowLeft' && hasPrev) onIndexChange(index - 1);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent
        onKeyDown={onKeyDown}
        className="max-h-[min(94vh,960px)] gap-0 overflow-y-auto p-0 sm:max-w-3xl"
      >
        {/* Gallery */}
        <div className="relative bg-black">
          {current.kind === 'image' ? (
            <ProjectCover
              src={current.src}
              alt={current.alt}
              label={project.category}
              className="aspect-video w-full"
            />
          ) : (
            <div className="relative w-full" style={{ aspectRatio: String(current.embed.aspect) }}>
              <iframe
                key={current.embed.src}
                src={current.embed.src}
                title={current.embed.title}
                loading="lazy"
                allow="fullscreen; picture-in-picture; encrypted-media"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                className="absolute inset-0 h-full w-full border-0"
              />
            </div>
          )}
          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setSlide((s) => (s - 1 + slides.length) % slides.length)}
                aria-label="Previous media"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setSlide((s) => (s + 1) % slides.length)}
                aria-label="Next media"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        {slides.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto border-b border-border px-4 py-2" role="tablist" aria-label="Project media">
            {slides.map((s, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === slide}
                aria-label={`Media ${i + 1} of ${slides.length}${s.caption ? `: ${s.caption}` : ''}`}
                onClick={() => setSlide(i)}
                className={cn(
                  'relative h-12 w-20 shrink-0 overflow-hidden rounded-md border-2 focus:outline-none focus:ring-2 focus:ring-ring',
                  i === slide ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100',
                )}
              >
                {s.kind === 'image' ? (
                  <ProjectCover src={s.src} alt="" label={project.category} className="h-full w-full" imgClassName="h-full w-full" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-muted">
                    <PlayCircle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  </span>
                )}
              </button>
            ))}
            {current.caption && <p className="ml-2 shrink-0 text-xs text-muted-foreground">{current.caption}</p>}
          </div>
        )}

        <div className="space-y-6 p-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-normal">{project.category}</Badge>
              <Badge variant="outline" className={cn('border capitalize', statusStyles[status])}>
                {status.replace(/-/g, ' ')}
              </Badge>
              <span className="text-sm text-muted-foreground">{project.year}</span>
            </div>
            <DialogTitle className="pr-8 text-2xl">{project.title}</DialogTitle>
            <DialogDescription className="text-base text-muted-foreground">
              {plain(project.description)}
            </DialogDescription>
          </div>

          {highlights.length > 0 && (
            <section aria-labelledby="cs-highlights" className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <h3 id="cs-highlights" className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
                Highlights
              </h3>
              <ul className="space-y-1 text-sm">
                {highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </section>
          )}

          {narrative ? (
            <div className="grid gap-5 md:grid-cols-3">
              {(['challenge', 'approach', 'outcome'] as const).map((k) =>
                cs![k] ? (
                  <section key={k} aria-label={k}>
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{k}</h3>
                    <p className="text-sm leading-relaxed">{cs![k]}</p>
                  </section>
                ) : null,
              )}
            </div>
          ) : (
            <p className="whitespace-pre-wrap leading-relaxed">{plain(getProjectDetail(project))}</p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {project.duration && (
              <div className="flex items-start gap-2 text-sm">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div>
                  <span className="font-medium">Timeline</span>
                  <p className="text-muted-foreground">{project.duration}</p>
                </div>
              </div>
            )}
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Layers className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                Stack
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tech.map((t) => (
                  <Badge key={t} variant="secondary" className="font-normal">{t}</Badge>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!hasPrev} onClick={() => onIndexChange(index - 1)}>
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                Previous project
              </Button>
              <Button variant="outline" size="sm" disabled={!hasNext} onClick={() => onIndexChange(index + 1)}>
                Next project
                <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {project.link && (
              <Button size="sm" asChild>
                <a href={project.link} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                  Visit project
                </a>
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
