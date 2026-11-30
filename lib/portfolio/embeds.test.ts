import { describe, expect, it } from 'vitest';
import { EMBED_FRAME_ORIGINS, extractHighlights, toEmbed } from './embeds';

describe('toEmbed', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=10', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871?dnt=1'],
    ['https://player.vimeo.com/video/76979871', 'https://player.vimeo.com/video/76979871?dnt=1'],
    ['https://www.loom.com/share/0123456789abcdef0123456789abcdef', 'https://www.loom.com/embed/0123456789abcdef0123456789abcdef'],
    ['https://codepen.io/someone/pen/abcDEF1', 'https://codepen.io/someone/embed/abcDEF1?default-tab=result'],
  ])('embeds %s', (input, src) => {
    expect(toEmbed(input)?.src).toBe(src);
  });

  it('wraps Figma links in the official embed with an encoded canonical url', () => {
    const e = toEmbed('https://www.figma.com/design/AbCdEf123456/My-File?node-id=1-2');
    expect(e?.provider).toBe('figma');
    expect(e?.src).toBe(
      'https://www.figma.com/embed?embed_host=tamgora&url=' +
        encodeURIComponent('https://www.figma.com/design/AbCdEf123456'),
    );
  });

  it.each([
    undefined,
    '',
    'not a url',
    'javascript:alert(1)',
    'https://youtube.com/jordanmaxwell', // channel, not a video
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
    'https://evil.example/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://vimeo.com/channels/staffpicks',
    'https://www.figma.com/community/plugin/1',
    'ftp://vimeo.com/76979871',
  ])('rejects %s', (input) => {
    expect(toEmbed(input as string | undefined)).toBeNull();
  });

  it('only ever produces srcs on allowlisted origins', () => {
    const inputs = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://vimeo.com/76979871',
      'https://www.loom.com/share/0123456789abcdef0123456789abcdef',
      'https://www.figma.com/file/AbCdEf123456',
      'https://codepen.io/a/pen/abcd',
    ];
    for (const i of inputs) {
      const src = toEmbed(i)!.src;
      expect(EMBED_FRAME_ORIGINS.some((o) => src.startsWith(`${o}/`))).toBe(true);
    }
  });

  it('builds an accessible title', () => {
    expect(toEmbed('https://vimeo.com/76979871', 'Launch film')?.title).toBe('Launch film — Vimeo video');
  });
});

describe('extractHighlights', () => {
  it('keeps sentences with measurable outcomes', () => {
    const text =
      'Partnered with engineering to ship a token-first system. Cut handoff time by roughly 35% across teams. ' +
      'Improved task success from 71% to 89%. We also held workshops. Campaign exceeded 2.1M organic views.';
    expect(extractHighlights(text)).toEqual([
      'Cut handoff time by roughly 35% across teams',
      'Improved task success from 71% to 89%',
      'Campaign exceeded 2.1M organic views',
    ]);
  });

  it('caps the count and handles empty input', () => {
    expect(extractHighlights('A 10% gain. A 20% gain. A 30% gain.', 2)).toHaveLength(2);
    expect(extractHighlights(undefined)).toEqual([]);
    expect(extractHighlights('No numbers here at all.')).toEqual([]);
  });
});
