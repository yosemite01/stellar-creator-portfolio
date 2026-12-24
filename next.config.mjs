import { execSync } from 'child_process'

function getGitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return process.env.NEXT_PUBLIC_BUILD_ID ?? 'unknown'
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  images: {
    // Negotiated per request by the optimizer; AVIF first, WebP as fallback.
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: '*.amazonaws.com' },
      { protocol: 'https', hostname: 'ipfs.io' },
      { protocol: 'https', hostname: '*.supabase.co' },
      // GitHub avatars (creator profile images).
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
    ],
  },
  // Use the git SHA as the Next.js build ID so every deployment is traceable
  // and two builds from the same commit produce identical BUILD_ID files.
  generateBuildId: async () => getGitSha(),
  env: {
    NEXT_PUBLIC_GIT_SHA: getGitSha(),
    NEXT_PUBLIC_BUILD_TIMESTAMP: new Date().toISOString(),
  },
  // Never ship readable source maps to browsers (anti-copying / recon).
  productionBrowserSourceMaps: false,
  // Do not advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  // Legacy / alias routes. /freelancers was a static-data duplicate of the
  // creator directory; sign-up lives on the login page.
  redirects: async () => [
    { source: '/freelancers', destination: '/creators', permanent: true },
    { source: '/auth/register', destination: '/auth/login?mode=register', permanent: false },
  ],
  // Security headers - applied to all routes
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        {
          key: 'X-Content-Type-Options',
          value: 'nosniff',
        },
        {
          key: 'X-Frame-Options',
          value: 'DENY',
        },
        {
          // OWASP: the legacy XSS auditor is gone from browsers and could be
          // abused for cross-site leaks; "0" disables it. CSP covers XSS.
          key: 'X-XSS-Protection',
          value: '0',
        },
        {
          key: 'Referrer-Policy',
          value: 'strict-origin-when-cross-origin',
        },
        {
          // Set statically: behind a TLS-terminating proxy the request URL seen
          // by the proxy middleware is http://, so it never added HSTS.
          // Browsers ignore HSTS on plain-HTTP responses (e.g. localhost).
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
        },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
      ],
    },
  ],
}

export default nextConfig
