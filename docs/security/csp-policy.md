# Content Security Policy (CSP)

## Overview

Our CSP is built by `buildCsp()` in `proxy.ts` and uses nonces, trusted types, and reporting. `next.config.mjs` does not set a CSP; it only sets the static security headers (`X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection: 0`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`).

The CSP is applied to every page route matched by the proxy matcher. It is not applied to `/api/*` responses, and it is skipped for Next.js prefetch requests.

## Policy Structure

The policy is generated per request. `{nonce}` is a fresh base64-encoded UUID. `frame-src` origins come from `EMBED_FRAME_ORIGINS` in `lib/portfolio/embeds.ts`.

```typescript
default-src 'self';
script-src 'self' 'nonce-{nonce}' 'strict-dynamic' 'trusted-types';
style-src 'self' 'unsafe-inline';  // Required for SSR hydration
img-src 'self' data: blob: https:;
font-src 'self' data:;
connect-src 'self' https: wss: https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com;
frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.loom.com https://www.figma.com https://codepen.io;
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none';
report-uri /api/csp-report;  // Only when CSP_ENFORCE is not 'true'
```

## Security Features

### Nonce-based Script Execution

- Every request gets a unique nonce via `crypto.randomUUID()`
- Only scripts with matching `nonce="{nonce}"` attributes are allowed
- Prevents inline scripts from executing

### Trusted Types Integration

- `'trusted-types'` directive enables Trusted Types policy
- Must be used with a Trusted Types policy for script creation
- Prevents DOM XSS by validating script creation

### Strict-Dynamic

- `'strict-dynamic'` allows scripts with nonces to load child scripts
- Enables modern module loaders while maintaining security
- Older browsers that don't support strict-dynamic will ignore it

### Report-Only Mode

- Report-only sends the `Content-Security-Policy-Report-Only` header, with `report-uri /api/csp-report`.
- Enforce sends the `Content-Security-Policy` header instead and omits `report-uri`, so browsers stop sending violation reports to `/api/csp-report` in this mode.

### Staged rollout

`proxy.ts` (`resolveCspEnforce`) picks the mode for each deployment:

| Deployment | `CSP_ENFORCE` | Mode |
|------------|---------------|------|
| Vercel preview (`VERCEL_ENV=preview`) or staging (`APP_ENV=staging`) | unset | **enforce** |
| Production, local dev, and anything else | unset | report-only |
| Any | `true` | enforce |
| Any | `false` | report-only (the kill switch, e.g. to turn preview enforcement off) |

Breakage therefore shows up on preview and staging deployments first, while
production keeps collecting reports without blocking anything.

**Turning on enforcement in production** (a deliberate step, not done yet):

1. Check that preview and staging have run in enforce mode with no broken
   pages, and that `GET /api/csp-report?action=stats` shows no unexplained
   production violations for at least a week.
2. In Vercel, go to Project → Settings → Environment Variables and add
   `CSP_ENFORCE=true` for the **Production** environment only. For the Helm
   chart, set it under `env` in `helm/charts/next-app/values.yaml`.
3. Redeploy production. `proxy.ts` reads the value when it starts.
4. To roll back, set `CSP_ENFORCE=false` (or delete the variable) and redeploy.

## Report Aggregation

The `/api/csp-report` endpoint:

1. **Rate Limits**: 30 reports per minute per IP
2. **Aggregates**: Groups violations by directive + blocked URI
3. **Logs**: Writes a `[csp-report]` console warning with directive, sanitized blocked and document URIs (query strings and fragments stripped), and the user ID if the reporter has a session. No query strings or fragments are logged.
4. **Stores**: Writes a `CSPViolation` row per report only when `CSP_ENFORCE=true`. Note that enforcement mode omits `report-uri` (see above), so no reports reach this path today.

### Statistics Endpoint

```
GET /api/csp-report?action=stats
```

Admin only (401 without a session, 403 for non-admins). Returns:
- `totalViolations` - sum of counts across aggregates
- `uniquePatterns` - number of directive + blocked-URI aggregates
- `reports` - aggregates sorted by count, each with first/last seen times and up to 5 samples

The aggregates are in-memory and per server instance.

### Admin Management

- `GET /api/csp-report` (no `action`) - Returns `{ status, reportsInMemory, timestamp }` only; no aggregate data
- `DELETE /api/csp-report` - Clears in-memory aggregations (admin only)

## Migration Plan

### Phase 1: Report-Only (Current)
- Collect violations without blocking
- Identify and fix violations
- Monitor report volume

### Phase 2: Fix Violations
- Audit all inline scripts and add nonces
- Replace `eval()` with safe alternatives
- Update third-party scripts with CSP-compliant versions

### Phase 3: Strict CSP
- Remove `'unsafe-inline'` from script-src
- Add `require-trusted-types-for 'script'`
- Enforce full CSP

### Phase 4: Enhanced Security
- Enable Trusted Types policies
- Add subresource integrity (SRI)
- Implement CSP 3.0 features

## Testing

No automated test currently asserts the CSP header on responses; the snippet below is a sketch of a crawl-based check, not a repo test.

### Playwright Test (sketch)

```typescript
import { test, expect } from '@playwright/test';

test('CSP violations should be zero on page crawl', async ({ page }) => {
  await page.goto('/');
  
  // Navigate all links
  const links = await page.locator('a[href]').all();
  for (const link of links) {
    const href = await link.getAttribute('href');
    if (href && !href.startsWith('mailto:') && !href.startsWith('#')) {
      await page.goto(new URL(href, page.url()).href);
    }
  }
  
  // Check for CSP violations in console
  const violations = [];
  page.on('console', msg => {
    if (msg.type() === 'error' && msg.text().includes('CSP')) {
      violations.push(msg.text());
    }
  });
  
  await page.waitForTimeout(1000);
  expect(violations.length).toBe(0);
});
```

### Manual Testing

1. Open browser DevTools
2. Go to any page
3. Check Console for CSP errors
4. Check Network tab for `/api/csp-report` calls
5. As an admin, run `GET /api/csp-report?action=stats` to see violations

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `CSP_ENFORCE` | `true` enforces and `false` forces report-only. When unset, preview and staging enforce and production stays report-only (see "Staged rollout") | unset |
| `NEXTAUTH_SECRET` | Used by `proxy.ts` to read the auth token (`getToken`), not for the CSP nonce | Required |

## Features

- Nonce-based script execution (nonce from `crypto.randomUUID()`, new per request)
- Trusted Types directive (`'trusted-types'`; no `require-trusted-types-for` yet)
- Report-only monitoring by default
- In-memory violation aggregation at `/api/csp-report`

## References

- [OWASP CSP Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
- [Google CSP Intro](https://developers.google.com/web/fundamentals/security/csp/)
- [Trusted Types](https://web.dev/trusted-types/)
- [MDN CSP Guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
