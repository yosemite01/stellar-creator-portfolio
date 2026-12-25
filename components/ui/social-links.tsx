'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { useLinkVerification } from '@/hooks/use-link-verification';
import { LinkVerificationBadge } from '@/components/ui/link-verification-badge';
import type { ProfileLinkKind } from '@/lib/profile-links';
import { cn } from '@/lib/utils';

type Props = {
    githubUrl?: string;
    figmaUrl?: string;
    websiteUrl?: string;
    className?: string;
};

const LINKS: { key: string; kind: ProfileLinkKind; label: string; prop: 'githubUrl' | 'figmaUrl' | 'websiteUrl' }[] = [
    { key: 'github', kind: 'github', label: 'GitHub', prop: 'githubUrl' },
    { key: 'figma', kind: 'figma', label: 'Figma', prop: 'figmaUrl' },
    { key: 'website', kind: 'website', label: 'Website', prop: 'websiteUrl' },
];

function SocialLinkPill({ kind, label, url }: { kind: ProfileLinkKind; label: string; url?: string }) {
    const verification = useLinkVerification(kind, url);
    const href = verification.status === 'idle' || verification.status === 'invalid' ? undefined : verification.url;
    const classes = cn(
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-md border bg-card/50 text-sm',
        !href && 'opacity-60',
    );
    const content = (
        <>
            <span className="inline-flex transition-transform duration-200 motion-safe:group-hover:rotate-12" aria-hidden="true">
                <ExternalLink size={14} />
            </span>
            <span>{label}</span>
            <LinkVerificationBadge verification={verification} />
        </>
    );

    if (!href) {
        return <span className={classes} aria-disabled="true">{content}</span>;
    }

    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(classes, 'group transition-transform duration-200 hover:border-primary/60 hover:shadow-sm motion-safe:hover:-translate-y-0.5 motion-safe:hover:scale-105 motion-safe:active:scale-[0.98]')}
        >
            {content}
        </a>
    );
}

export function SocialLinks({ githubUrl, figmaUrl, websiteUrl, className }: Props) {
    const urls = { githubUrl, figmaUrl, websiteUrl };
    return (
        <div className={cn('flex flex-wrap gap-3', className)}>
            {LINKS.map((l) => (
                <SocialLinkPill key={l.key} kind={l.kind} label={l.label} url={urls[l.prop]} />
            ))}
        </div>
    );
}

export default SocialLinks;
