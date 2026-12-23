/**
 * Load test — Bounty search API (SLO-gated, #2012)
 * Covers: POST /api/search/hybrid with type=bounty (unfiltered + filtered).
 *
 * Bounty search requires an authenticated session, so setup logs in with
 * TEST_EMAIL / TEST_PASSWORD and passes the session cookie to every VU.
 * Requests are tagged `endpoint:bounty-search`; thresholds in
 * config/slo.js are evaluated on that tag alone.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { BASE_URL, averageLoadOptions } from '../config/options.js';
import { SLO_BUDGETS, SLO_ENDPOINTS, buildSloThresholds } from '../config/slo.js';
import { authHeaders, getSessionCookie } from '../helpers/auth.js';

const endpoint = SLO_ENDPOINTS.bountySearch;

export const options = {
  ...averageLoadOptions,
  thresholds: {
    ...buildSloThresholds(endpoint, SLO_BUDGETS[endpoint]),
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.95'],
  },
};

const searchLatency = new Trend('bounty_search_duration');
const SEARCH_TERMS = ['design', 'react', 'soroban', 'brand', 'video', 'writing'];

export function setup() {
  return { cookie: getSessionCookie() };
}

export default function (data) {
  const query = SEARCH_TERMS[__ITER % SEARCH_TERMS.length];

  const res = http.post(
    `${BASE_URL}/api/search/hybrid`,
    JSON.stringify({ query, type: 'bounty', limit: 10, status: 'OPEN' }),
    {
      headers: authHeaders(data.cookie),
      tags: { endpoint },
    },
  );
  searchLatency.add(res.timings.duration);
  check(res, {
    'bounty search: status 200': (r) => r.status === 200,
    'bounty search: results array': (r) => Array.isArray(r.json('results')),
  });

  sleep(0.5);

  const filteredRes = http.post(
    `${BASE_URL}/api/search/hybrid`,
    JSON.stringify({
      query,
      type: 'bounty',
      limit: 20,
      status: 'OPEN',
      minBudget: 100,
      maxBudget: 5000,
      tags: ['load-test'],
    }),
    {
      headers: authHeaders(data.cookie),
      tags: { endpoint },
    },
  );
  searchLatency.add(filteredRes.timings.duration);
  check(filteredRes, {
    'bounty search filtered: status 200': (r) => r.status === 200,
  });

  sleep(0.5);
}
