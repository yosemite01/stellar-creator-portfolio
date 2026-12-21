import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = 'Stellar Creator Portfolio comparison';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function parseIds(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 4);
}

export default function Image({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const raw = searchParams.ids ?? searchParams.id ?? searchParams.compare;
  const value = Array.isArray(raw) ? raw.join(',') : raw ?? null;
  const ids = parseIds(value);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 64,
          background: 'linear-gradient(135deg, #0b1020 0%, #1b2a4a 100%)',
          color: '#ffffff',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ fontSize: 28, opacity: 0.75 }}>Stellar Creator Portfolio</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ fontSize: 64, fontWeight: 700 }}>Creator Comparison</div>
          {ids.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
              {ids.map((id) => (
                <div
                  key={id}
                  style={{
                    padding: '12px 24px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.12)',
                    fontSize: 28,
                  }}
                >
                  {id}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 32, opacity: 0.8 }}>Compare creators side by side</div>
          )}
        </div>
        <div style={{ fontSize: 24, opacity: 0.6 }}>stellar-creator-portfolio</div>
      </div>
    ),
    size
  );
}
