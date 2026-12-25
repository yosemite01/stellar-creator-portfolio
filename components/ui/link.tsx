'use client';

import NextLink from 'next/link';
import { useState, type ComponentProps } from 'react';

type LinkProps = ComponentProps<typeof NextLink>;

/**
 * next/link with intent-based prefetching.
 *
 * By default Next prefetches every link that scrolls into view. On the list
 * pages (dozens of creator and bounty cards, plus header and footer nav) that
 * downloads the JS for most other routes during the initial load. This wrapper
 * keeps prefetching off until the visitor shows intent (hover, focus or touch),
 * then hands control back to Next's default prefetch, so navigation stays fast
 * without the up-front cost. Pass `prefetch` explicitly to opt out.
 */
export default function Link({ prefetch, onMouseEnter, onFocus, onTouchStart, ...props }: LinkProps) {
  const [intent, setIntent] = useState(false);
  const managed = prefetch === undefined;

  return (
    <NextLink
      prefetch={managed ? (intent ? undefined : false) : prefetch}
      onMouseEnter={(e) => {
        if (managed) setIntent(true);
        onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        if (managed) setIntent(true);
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        if (managed) setIntent(true);
        onTouchStart?.(e);
      }}
      {...props}
    />
  );
}
