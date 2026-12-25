# Security Policy

## Supported Versions

Only the latest commit on `main` receives security patches. Older releases are
not supported.

## Reporting a Vulnerability

**Do not open a public issue.** Instead, use one of the following channels:

- **GitHub private vulnerability reporting** (preferred):
  Repository → Security → Report a vulnerability
- **Email**: security@tamgora.io (PGP key fingerprint published on keybase)

We will acknowledge your report within **48 hours** and provide a status update
within **5 business days**. We follow coordinated disclosure and ask that you
give us at least **90 days** before public disclosure.

---

## Dependency Vulnerability Triage (Snyk & Renovate)

### Ownership

| Role             | Team / Person              | Responsibility                                    |
|------------------|----------------------------|---------------------------------------------------|
| Security lead    | @yosemite01                | Final triage decisions, escalations               |
| On-call engineer | rotating (see CODEOWNERS)  | First responder for new alerts, Monday 09:00 UTC  |

### Triage Cadence

| Trigger                         | Action                                                                     |
|---------------------------------|----------------------------------------------------------------------------|
| New Snyk alert on `main`        | On-call reviews within **1 business day**                                  |
| New Renovate PR                 | On-call reviews/merges within **3 business days**                          |
| Weekly Snyk schedule (Mon 08:30)| On-call reviews summary, files issues for unresolved findings              |

### SLA by Severity

| Severity    | Fix or accepted-risk decision within |
|-------------|--------------------------------------|
| Critical    | **3 calendar days**                  |
| High        | **7 calendar days**                  |
| Medium      | **30 calendar days**                 |
| Low         | Next sprint / best-effort            |

"Accepted risk" means a GitHub Security Advisory is marked *dismissed* with an
explicit reason (e.g. not reachable in our deployment) and a linked issue for
future review.

### Snyk Workflow

The `.github/workflows/snyk.yml` workflow runs on every push to `main`, on
every PR targeting `main`, and on a weekly schedule. It scans:

- npm/pnpm dependencies (`--severity-threshold=high`)
- Cargo (Rust) dependencies (`--severity-threshold=high`)
- Static code (SAST) with `snyk code test --severity-threshold=high`

Results are uploaded to the **GitHub Security tab** as SARIF. Findings at
`high` or `critical` severity **fail the workflow step**, blocking the merge
when `Snyk — npm + Cargo` is configured as a required status check. Fork PRs
do not receive `SNYK_TOKEN`; Snyk steps are skipped with a warning and CodeQL
still runs — maintainers re-run Snyk after merge to `main`.

### CodeQL Gate

The `.github/workflows/codeql.yml` workflow analyses TypeScript/JavaScript and
Rust on PRs. Its `CodeQL Results Check` job queries open alerts on the PR merge
ref (`refs/pull/<n>/merge`) and fails if any alert is `high` or `critical`
severity (read from `rule.security_severity_level`). Register
`CodeQL Results Check` as a required status check so high/critical findings
block merges.

Existing alerts in the Security tab are triaged by the on-call engineer under
the SLA above; new high/critical findings are blocked by CI before merge.

### Renovate Grouping

Renovate is the only dependency bot (configured in `renovate.json`). It opens
grouped PRs on Monday before 06:00 (Africa/Lagos) so the PR queue stays
manageable. Groups:

| Group                  | Ecosystems              | Automerge                    |
|------------------------|-------------------------|------------------------------|
| `npm dependencies`     | npm / pnpm              | patch, once CI is green      |
| `Cargo dependencies`   | cargo (`/backend`)      | patch, once CI is green      |
| `GitHub Actions`       | github-actions          | patch, once CI is green      |
| Stellar, Radix, Expo, OpenTelemetry, TypeScript ESLint, Testing | per-package-family | patch, once CI is green |

Minor and major updates are not automerged. Major updates require manual review.

### Runbook

1. Check the **Security tab** (GitHub → Security → Code scanning alerts) every
   Monday after the scheduled Snyk run.
2. For each new alert, read the finding, check if the vulnerable code path is
   reachable in production.
3. If reachable: open a fix PR linked to the alert; set the SLA deadline as a
   GitHub milestone.
4. If not reachable: dismiss the alert with reason "Vulnerable code is not
   reachable" and add a comment explaining the reasoning.
5. Renovate PRs: check CI, review the changelog, merge if green. If a major
   version bump is required, open a tracking issue.
6. Update this document if the process changes.

### Never Log or Commit

- Stellar secret seeds (strings starting with `S...`)
- Database connection strings / `DATABASE_URL`
- JWT signing secrets
- Stripe / AWS secret keys
- Full PII (email, phone, address) in log lines

### Threat Model Summary

The primary assets are user funds (Stellar XLM/USDC held in escrow contracts)
and creator PII. The most likely attackers are:

- **Supply-chain attacker** injecting malicious code via a compromised npm or
  Cargo dependency → mitigated by Snyk + Renovate with the SLAs above.
- **Authenticated insider** abusing tRPC procedures → mitigated by Zod input
  validation and row-level Prisma policies.
- **Unauthenticated web attacker** exploiting a public API endpoint → mitigated
  by deny-by-default input validation (Zod schemas reject unknown fields) and
  rate limiting.

## Security Controls (2026 baseline)

Mapped to OWASP Top 10:2025, OWASP ASVS 5.0 and OWASP API Security Top 10.

| Area | Control | Where |
|------|---------|-------|
| Supply chain (A03) | CodeQL (TypeScript, Rust), Snyk, PR malware guard | `.github/workflows/codeql.yml`, `snyk.yml`, `pr-malware-guard.yml` |
| Supply chain (A03) | Dependency review on PRs (blocks high-severity / malware advisories) | `.github/workflows/dependency-review.yml` |
| Supply chain (A03) | OpenSSF Scorecard (weekly) | `.github/workflows/scorecard.yml` |
| Misconfiguration (A02) | Nonce-based CSP with `strict-dynamic` (enforced on preview/staging, report-only in production until `CSP_ENFORCE=true`; see docs/security/csp-policy.md) | `proxy.ts` |
| Misconfiguration (A02) | HSTS, `X-Frame-Options: DENY`, nosniff, Permissions-Policy, COOP, no `X-Powered-By`, no public source maps | `next.config.mjs` |
| Misconfiguration (A02) | API secure headers (nosniff, DENY framing, HSTS, `default-src 'none'` CSP) | `backend/services/api/src/main.rs` (`security_headers`) |
| Resource abuse (API4) | Redis-backed per-IP rate limit on the API (`RATE_LIMIT_MAX_REQUESTS` per `RATE_LIMIT_WINDOW_SECS`, default 300/60s; keyed on the proxy-appended `X-Forwarded-For` entry so clients cannot spoof it) | `backend/services/api/src/custom_middleware/rate_limit.rs` |
| Access control (A01) | NextAuth JWT route protection, JWT middleware on API scopes, strict CORS allow-list | `proxy.ts`, `backend/services/api/src/auth.rs` |
| Contracts | `require_auth` on privileged calls, two-step admin transfer, time-locked upgrades, `overflow-checks = true` | `backend/contracts/*`, `backend/contracts/upgradeable` |
| Copying | Proprietary licence, all rights reserved | `LICENSE` |
