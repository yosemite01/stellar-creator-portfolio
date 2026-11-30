'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PlayCircle, Images } from 'lucide-react';
import type { Project } from '@/lib/services/creators-data';
import { ProjectCover } from '@/components/portfolio/project-cover';
import { CaseStudyDialog } from '@/components/portfolio/case-study-dialog';
import { filterProjectsByCategory, getProjectStatus, projectCategoryOptions } from '@/lib/utils/project-helpers';
import { toEmbed } from '@/lib/portfolio/embeds';
import { richTextToPlainText } from '@/lib/rich-text/sanitize';
import { cn } from '@/lib/utils';

const PROJECT_PARAM = 'project';

function hasVideo(p: Project) {
  return Boolean(toEmbed(p.link)) || (p.media ?? []).some((m) => m.type === 'embed' && toEmbed(m.url));
}

/**
 * Creator portfolio grid: category tabs, a featured first tile, and a
 * case-study dialog. The open project is mirrored to `?project=<id>` so a
 * specific case study can be linked to directly.
 */
export function ProjectGallery({ projects }: { projects: Project[] }) {
  const [category, setCategory] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);

  const categories = useMemo(() => projectCategoryOptions(projects), [projects]);
  const visible = useMemo(() => filterProjectsByCategory(projects, category), [projects, category]);

  // Deep link: open the project named in the URL on first load.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get(PROJECT_PARAM);
    if (id && projects.some((p) => p.id === id)) setOpenId(id);
  }, [projects]);

  const setOpen = useCallback((id: string | null) => {
    setOpenId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set(PROJECT_PARAM, id);
    else url.searchParams.delete(PROJECT_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
  }, []);

  const openIndex = openId ? visible.findIndex((p) => p.id === openId) : -1;

  return (
    <div>
      {categories.length > 2 && (
        <div role="tablist" aria-label="Filter projects by category" className="mb-6 flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
                category === c
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((project, i) => {
          const featured = i === 0 && visible.length > 2;
          const status = getProjectStatus(project);
          const mediaCount = 1 + (project.media?.length ?? 0);
          return (
            <li key={project.id} className={cn(featured && 'sm:col-span-2 lg:row-span-2')}>
              <button
                type="button"
                onClick={() => setOpen(project.id)}
                aria-label={`Open case study: ${project.title}`}
                className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-all hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
              >
                <div className="relative">
                  <ProjectCover
                    src={project.image}
                    alt={project.title}
                    label={project.category}
                    priority={i < 3}
                    className={cn('w-full', featured ? 'aspect-[16/10]' : 'aspect-video')}
                    imgClassName="transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                  />
                  <div className="absolute right-2 top-2 flex gap-1.5">
                    {hasVideo(project) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
                        <PlayCircle className="h-3 w-3" aria-hidden="true" /> Video
                      </span>
                    )}
                    {mediaCount > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
                        <Images className="h-3 w-3" aria-hidden="true" /> {mediaCount}
                      </span>
                    )}
                  </div>
                  {status === 'in-progress' && (
                    <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-medium text-white">
                      In progress
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-primary">{project.category}</span>
                  <h3 className={cn('font-bold text-foreground', featured ? 'text-xl' : 'text-base')}>{project.title}</h3>
                  <p className={cn('text-sm text-muted-foreground', featured ? 'line-clamp-4' : 'line-clamp-2')}>
                    {project.description.startsWith('<') ? richTextToPlainText(project.description) : project.description}
                  </p>
                  <div className="mt-auto flex items-center justify-between pt-2 text-xs text-muted-foreground">
                    <span>{project.year}{project.duration ? ` · ${project.duration}` : ''}</span>
                    <span className="font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
                      View case study →
                    </span>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      <CaseStudyDialog
        key={openId ?? 'closed'}
        projects={visible}
        index={openIndex >= 0 ? openIndex : null}
        onIndexChange={(i) => setOpen(i === null ? null : visible[i]?.id ?? null)}
      />
    </div>
  );
}
