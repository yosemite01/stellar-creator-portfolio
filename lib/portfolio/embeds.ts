/**
 * Safe media embeds for portfolio case studies.
 *
 * Only a fixed allowlist of providers is embeddable, and the iframe `src` is
 * always rebuilt from a parsed id, never taken from user input, so a crafted
 * link cannot smuggle in another origin, `javascript:` or extra parameters.
 * The CSP `frame-src` in proxy.ts is generated from EMBED_FRAME_ORIGINS.
 */

export type EmbedProvider = 'youtube' | 'vimeo' | 'loom' | 'figma' | 'codepen';

export interface Embed {
  provider: EmbedProvider;
  /** Fully built iframe src on an allowlisted origin. */
  src: string;
  /** Accessible iframe title. */
  title: string;
  /** Width / height, for the aspect-ratio box. */
  aspect: number;
}

/** Origins an embed iframe may load from. Keep in sync with toEmbed(). */
export const EMBED_FRAME_ORIGINS = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://www.loom.com',
  'https://www.figma.com',
  'https://codepen.io',
] as const;

const PROVIDER_LABEL: Record<EmbedProvider, string> = {
  youtube: 'YouTube video',
  vimeo: 'Vimeo video',
  loom: 'Loom recording',
  figma: 'Figma file',
  codepen: 'CodePen demo',
};

function parseUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

const host = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

/** Parse a public link into a safe embed, or null when it isn't an allowlisted provider. */
export function toEmbed(raw: string | undefined | null, label?: string): Embed | null {
  if (!raw) return null;
  const url = parseUrl(raw);
  if (!url) return null;
  const h = host(url);
  const title = (provider: EmbedProvider) => (label ? `${label} — ${PROVIDER_LABEL[provider]}` : PROVIDER_LABEL[provider]);

  // YouTube: watch?v=ID, youtu.be/ID, /embed/ID, /shorts/ID. 11-char ids only.
  if (h === 'youtube.com' || h === 'youtu.be' || h === 'youtube-nocookie.com') {
    let id: string | null = null;
    if (h === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
    else if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/);
      id = m?.[1] ?? null;
    }
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}`, title: title('youtube'), aspect: 16 / 9 };
  }

  // Vimeo: vimeo.com/123456 or player.vimeo.com/video/123456
  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    const m = url.pathname.match(/^\/(?:video\/)?(\d{5,12})(?:\/|$)/);
    if (!m) return null;
    return { provider: 'vimeo', src: `https://player.vimeo.com/video/${m[1]}?dnt=1`, title: title('vimeo'), aspect: 16 / 9 };
  }

  // Loom: loom.com/share/HEX or /embed/HEX
  if (h === 'loom.com') {
    const m = url.pathname.match(/^\/(?:share|embed)\/([a-f0-9]{32})(?:\/|$)/i);
    if (!m) return null;
    return { provider: 'loom', src: `https://www.loom.com/embed/${m[1]}`, title: title('loom'), aspect: 16 / 10 };
  }

  // Figma: figma.com/(file|design|proto)/KEY/... → official embed wrapper.
  if (h === 'figma.com') {
    const m = url.pathname.match(/^\/(file|design|proto)\/([A-Za-z0-9]{10,64})(?:\/|$)/);
    if (!m) return null;
    const canonical = `https://www.figma.com/${m[1]}/${m[2]}`;
    return {
      provider: 'figma',
      src: `https://www.figma.com/embed?embed_host=tamgora&url=${encodeURIComponent(canonical)}`,
      title: title('figma'),
      aspect: 16 / 10,
    };
  }

  // CodePen: codepen.io/USER/pen/ID
  if (h === 'codepen.io') {
    const m = url.pathname.match(/^\/([A-Za-z0-9_-]{1,40})\/(?:pen|full|details)\/([A-Za-z0-9]{4,12})(?:\/|$)/);
    if (!m) return null;
    return {
      provider: 'codepen',
      src: `https://codepen.io/${m[1]}/embed/${m[2]}?default-tab=result`,
      title: title('codepen'),
      aspect: 16 / 10,
    };
  }

  return null;
}

/**
 * Pull measurable outcomes out of a case-study narrative: sentences that
 * contain a percentage, a multiplier, a "from X to Y" change or a large count.
 * Used for the "Highlights" strip; returns at most `max` items, in order.
 */
export function extractHighlights(text: string | undefined, max = 3): string[] {
  if (!text) return [];
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;])\s+(?=[A-Z0-9“"])/)
    .map((s) => s.trim().replace(/[.;]$/, ''))
    .filter(Boolean);
  const metric = /(\d+(?:\.\d+)?\s?%|\b\d+(?:\.\d+)?x\b|\bfrom \d[\d.,]*%? to \d[\d.,]*%?|\b\d+(?:\.\d+)?\s?[MK]\b|\b\d{2,}\+)/i;
  return sentences.filter((s) => metric.test(s)).slice(0, max);
}
