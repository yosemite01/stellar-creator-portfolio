/**
 * Per-endpoint SLO budgets and k6 threshold builders (#2012).
 *
 * Deadlines are enforced on metrics tagged with `endpoint:<name>` rather than
 * the aggregate `http_req_duration`, so a slow bounty-search or escrow request
 * is evaluated on its own samples and cannot hide behind fast traffic.
 */

function envNumber(name, fallback) {
  const raw =
    typeof __ENV !== 'undefined' ? __ENV[name] : globalThis.process?.env?.[name];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const SLO_ENDPOINTS = {
  bountySearch: 'bounty-search',
  escrow: 'escrow',
};

/** Starting SLO targets, overridable from the environment for tuning. */
export const SLO_BUDGETS = {
  [SLO_ENDPOINTS.bountySearch]: {
    p95Ms: envNumber('SLO_BOUNTY_SEARCH_P95_MS', 400),
    p99Ms: envNumber('SLO_BOUNTY_SEARCH_P99_MS', 1000),
    errorRate: envNumber('SLO_BOUNTY_SEARCH_ERROR_RATE', 0.01),
  },
  [SLO_ENDPOINTS.escrow]: {
    p95Ms: envNumber('SLO_ESCROW_P95_MS', 400),
    p99Ms: envNumber('SLO_ESCROW_P99_MS', 1000),
    errorRate: envNumber('SLO_ESCROW_ERROR_RATE', 0.01),
  },
};

export function buildSloThresholds(endpoint, budget) {
  const selector = `endpoint:${endpoint}`;
  return {
    [`http_req_duration{${selector}}`]: [
      `p(95)<${budget.p95Ms}`,
      `p(99)<${budget.p99Ms}`,
    ],
    [`http_req_failed{${selector}}`]: [`rate<${budget.errorRate}`],
  };
}
