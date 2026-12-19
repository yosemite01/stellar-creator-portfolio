# Stellar Creator Portfolio

A Next.js + Rust workspace for creator portfolios, admin tooling, and canonical contract integrations.

## Getting started

```bash
git clone https://github.com/yosemite01/stellar-creator-portfolio.git
cd stellar-creator-portfolio
pnpm install                  # also runs prisma generate
cp .env.example .env.local    # fill DATABASE_URL etc.
pnpm dev                      # Next.js on http://localhost:3000
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e                 # Playwright
# Rust API + canonical contracts
cd backend && cargo test --workspace
```

`make check-all` runs the same checks as CI.

## Admin security

### Admin user role changes

Role changes in `app/admin/users` are privileged operations and follow these rules:

- **Step-up authentication is required.** Before a role change is applied, the admin must re-verify their identity through the step-up flow. Requests without a valid step-up verification are rejected.
- **Every role change is audited.** Each state transition (previous role → new role, actor, target user, timestamp) emits an audit log entry so privilege changes can be reviewed and traced.
- **Self-promotion is blocked.** An admin cannot change their own role (including promoting themselves to a higher-privilege role). Attempts are rejected server-side.

Role-change validation happens at the request boundary, and the business logic lives in `lib/auth/admin-roles.ts` rather than in the page component.

## Payments

### Slippage tolerance

The slippage tolerance control in `components/payments/slippage-tolerance-control.tsx` bounds user input to a safe range and rejects values above the maximum. Values above 3% display a warning so users do not accidentally submit high-slippage payments.
