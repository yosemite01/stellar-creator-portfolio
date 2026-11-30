'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  src?: string;
  alt: string;
  /** Shown in the fallback when the image is missing or fails to load. */
  label: string;
  className?: string;
  imgClassName?: string;
  /** Eager-load above-the-fold covers. */
  priority?: boolean;
}

const GRADIENTS = [
  'from-indigo-500/80 to-fuchsia-500/70',
  'from-sky-500/80 to-emerald-500/70',
  'from-amber-500/80 to-rose-500/70',
  'from-violet-500/80 to-cyan-500/70',
  'from-emerald-500/80 to-lime-500/70',
];

/** Stable gradient per label so a project keeps its colour between renders. */
export function gradientFor(label: string): string {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

/**
 * Project cover image with a branded fallback. Seeded and user-uploaded
 * images can be missing; a broken-image icon is worse than a clean tile.
 */
export function ProjectCover({ src, alt, label, className, imgClassName, priority }: Props) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return (
    <div className={cn('relative overflow-hidden bg-muted', className)}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- arbitrary user/IPFS hosts
        <img
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className={cn('h-full w-full object-cover', imgClassName)}
        />
      ) : (
        <div
          role="img"
          aria-label={alt}
          className={cn('flex h-full w-full items-center justify-center bg-gradient-to-br', gradientFor(label))}
        >
          <span aria-hidden="true" className="text-4xl font-bold text-white/90 drop-shadow-sm">
            {label.trim().charAt(0).toUpperCase() || '•'}
          </span>
        </div>
      )}
    </div>
  );
}
