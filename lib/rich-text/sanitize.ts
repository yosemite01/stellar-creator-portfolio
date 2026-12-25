import DOMPurify from 'isomorphic-dompurify';
import { isAllowedEmbedSrc, providerFromEmbedSrc } from './video-embed';

/**
 * Strict allowlist for rich text content.
 * Deny-by-default: anything not listed here is stripped.
 */
const ALLOWED_TAGS = [
  'p',
  'a',
  'strong',
  'em',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'h2',
  'h3',
  'h4',
  // Video embeds from the editor's VideoEmbed node; see embedHook.
  'div',
  'iframe',
];

const ALLOWED_ATTR = [
  'href',
  'target',
  'rel',
  'src',
  'title',
  'allowfullscreen',
  'frameborder',
  'loading',
  'data-video-embed',
];

/**
 * Keeps only the iframes the editor produces (YouTube / Loom embed URLs, see
 * isAllowedEmbedSrc) and pins their attributes; `src` and the embed marker
 * are stripped from every other element.
 */
function embedHook(node: Element) {
  if (node.nodeName === 'IFRAME') {
    const src = node.getAttribute('src');
    if (!isAllowedEmbedSrc(src)) {
      node.parentNode?.removeChild(node);
      return;
    }
    node.setAttribute('loading', 'lazy');
    node.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    node.setAttribute('class', 'w-full aspect-video rounded-md border border-input');
    node.setAttribute('title', `${providerFromEmbedSrc(src as string) === 'loom' ? 'Loom' : 'YouTube'} video`);
    return;
  }
  node.removeAttribute('src');
  node.removeAttribute('allowfullscreen');
  node.removeAttribute('frameborder');
  node.removeAttribute('loading');
  if (node.nodeName === 'DIV') {
    const provider = node.getAttribute('data-video-embed');
    if (provider === 'youtube' || provider === 'loom') {
      node.setAttribute('class', 'video-embed my-4');
    } else {
      node.removeAttribute('data-video-embed');
    }
  } else {
    node.removeAttribute('data-video-embed');
  }
}

/**
 * Sanitize untrusted rich text HTML.
 *
 * - Strips scripts, event handlers, and unknown tags/attributes.
 * - Blocks `javascript:` and `data:` URLs.
 * - Forces `rel="noopener noreferrer"` and `target="_blank"` on links.
 *
 * Safe to call on both the server (write path) and the client (render path).
 */
export function sanitizeRichText(html: string | null | undefined): string {
  if (!html) return '';

  DOMPurify.addHook('afterSanitizeAttributes', embedHook);
  let clean: string;
  try {
    clean = DOMPurify.sanitize(html, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: ['script', 'style', 'object', 'embed', 'svg', 'math'],
      FORBID_ATTR: ['style', 'srcset', 'formaction'],
    });
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes', embedHook);
  }

  // Harden links: force safe rel/target and drop unsafe protocols.
  return clean.replace(/<a\b([^>]*)>/gi, (_match, attrs: string) => {
    const hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const href = hrefMatch
      ? (hrefMatch[2] ?? hrefMatch[3] ?? hrefMatch[4] ?? '').trim()
      : '';

    const lower = href.toLowerCase().replace(/\s+/g, '');
    const isUnsafe =
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      lower.startsWith('vbscript:');

    if (!href || isUnsafe) {
      // Drop the href entirely; keep the anchor text.
      return '<a>';
    }

    return `<a href="${href}" target="_blank" rel="noopener noreferrer">`;
  });
}

/** Plain text of a rich-text HTML string (tags stripped, content kept). */
export function richTextToPlainText(html: string): string {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [],
    KEEP_CONTENT: true,
    RETURN_DOM_FRAGMENT: true,
  });
  return (fragment?.textContent ?? '').trim();
}

/** True when the HTML has visible text or an embedded video. */
export function hasRichTextContent(html: string): boolean {
  return richTextToPlainText(html).length > 0 || html.includes('data-video-embed');
}
