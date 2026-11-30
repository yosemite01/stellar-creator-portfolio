import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Project } from '@/lib/services/creators-data';
import { ProjectGallery } from './project-gallery';
import { buildSlides } from './case-study-dialog';
import { ProjectCover, gradientFor } from './project-cover';

const projects: Project[] = [
  {
    id: 'p1',
    title: 'Design System',
    description: 'Tokens and components.',
    category: 'Design',
    image: '/missing.jpg',
    tags: ['Figma'],
    year: 2024,
    status: 'completed',
    duration: '5 months',
    techStack: ['Figma', 'Storybook'],
    caseStudy: {
      challenge: 'Five products drifted apart.',
      approach: 'Shared tokens.',
      outcome: 'Cut handoff time by 35%.',
    },
    media: [
      { type: 'image', src: '/a.jpg', alt: 'Board', caption: 'Overview board' },
      { type: 'embed', url: 'https://vimeo.com/76979871', caption: 'Walkthrough' },
      { type: 'embed', url: 'https://evil.example/video' },
    ],
  },
  {
    id: 'p2',
    title: 'Mobile App',
    description: 'Banking refresh.',
    category: 'Product',
    image: '',
    tags: ['Mobile'],
    year: 2023,
    status: 'in-progress',
    detail: 'Task success improved from 71% to 89%. Dark mode in beta.',
  },
  {
    id: 'p3',
    title: 'Docs Site',
    description: 'API docs.',
    category: 'Design',
    image: '',
    tags: [],
    year: 2022,
  },
];

beforeEach(() => {
  window.history.replaceState(null, '', '/creators/alex');
});

describe('buildSlides', () => {
  it('puts the cover first, keeps allowlisted embeds and drops the rest', () => {
    const slides = buildSlides(projects[0]);
    expect(slides.map((s) => s.kind)).toEqual(['image', 'image', 'embed']);
  });

  it('turns an embeddable project link into a slide', () => {
    const slides = buildSlides({ ...projects[2], link: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(slides.at(-1)).toMatchObject({ kind: 'embed' });
  });
});

describe('ProjectGallery', () => {
  it('filters by category tab', () => {
    render(<ProjectGallery projects={projects} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Product' }));
    expect(screen.getAllByRole('button', { name: /open case study/i })).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(screen.getAllByRole('button', { name: /open case study/i })).toHaveLength(3);
  });

  it('opens a case study with narrative, highlights and a deep link', async () => {
    render(<ProjectGallery projects={projects} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open case study: Design System' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Design System' })).toBeInTheDocument();
    expect(within(dialog).getByText('Five products drifted apart.')).toBeInTheDocument();
    expect(within(dialog).getByText('Highlights')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Cut handoff time by 35%').length).toBeGreaterThan(0);
    expect(window.location.search).toBe('?project=p1');
  });

  it('shows embeds in a sandboxed iframe from the gallery', async () => {
    render(<ProjectGallery projects={projects} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open case study: Design System' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('tab', { name: /Media 3 of 3: Walkthrough/ }));
    const frame = dialog.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe('https://player.vimeo.com/video/76979871?dnt=1');
    expect(frame.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frame).toHaveAttribute('title', 'Walkthrough — Vimeo video');
  });

  it('moves between projects with buttons and arrow keys', async () => {
    render(<ProjectGallery projects={projects} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open case study: Design System' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /previous project/i })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: /next project/i }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Mobile App' })).toBeInTheDocument();
    // No caseStudy: falls back to the detail text.
    expect(within(dialog).getAllByText(/from 71% to 89%/).length).toBeGreaterThan(0);

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Docs Site' })).toBeInTheDocument());
    expect(window.location.search).toBe('?project=p3');
  });

  it('opens the project named in the URL', async () => {
    window.history.replaceState(null, '', '/creators/alex?project=p2');
    render(<ProjectGallery projects={projects} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Mobile App' })).toBeInTheDocument();
  });

  it('clears the deep link when closed', async () => {
    render(<ProjectGallery projects={projects} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open case study: Docs Site' }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(window.location.search).toBe('');
  });
});

describe('ProjectCover', () => {
  it('falls back to a labelled tile when the image fails', () => {
    render(<ProjectCover src="/broken.jpg" alt="Cover" label="Design" />);
    fireEvent.error(screen.getByRole('img', { name: 'Cover' }));
    const tile = screen.getByRole('img', { name: 'Cover' });
    expect(tile.tagName).toBe('DIV');
    expect(tile).toHaveTextContent('D');
  });

  it('uses a stable gradient per label', () => {
    expect(gradientFor('Design')).toBe(gradientFor('Design'));
  });
});
