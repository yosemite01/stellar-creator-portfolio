/**
 * Load test — Escrow APIs (SLO-gated, #2012)
 * Covers: GET /api/escrows and, when the test user has escrows,
 *         GET /api/escrows/:id/milestones.
 *
 * Both endpoints require an authenticated session (setup logs in with
 * TEST_EMAIL / TEST_PASSWORD). Requests are tagged `endpoint:escrow`; the
 * thresholds in config/slo.js are evaluated on that tag alone.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { BASE_URL, averageLoadOptions } from '../config/options.js';
import { SLO_BUDGETS, SLO_ENDPOINTS, buildSloThresholds } from '../config/slo.js';
import { authHeaders, getSessionCookie } from '../helpers/auth.js';

const endpoint = SLO_ENDPOINTS.escrow;

export const options = {
  ...averageLoadOptions,
  thresholds: {
    ...buildSloThresholds(endpoint, SLO_BUDGETS[endpoint]),
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.95'],
  },
};

const listLatency = new Trend('escrow_list_duration');
const milestonesLatency = new Trend('escrow_milestones_duration');

export function setup() {
  return { cookie: getSessionCookie() };
}

export default function (data) {
  const listRes = http.get(`${BASE_URL}/api/escrows?limit=50`, {
    headers: authHeaders(data.cookie),
    tags: { endpoint },
  });
  listLatency.add(listRes.timings.duration);
  check(listRes, {
    'escrow list: status 200': (r) => r.status === 200,
    'escrow list: escrows array': (r) => Array.isArray(r.json('escrows')),
  });

  const escrows = listRes.status === 200 ? listRes.json('escrows') : null;
  if (Array.isArray(escrows) && escrows.length > 0) {
    const id = encodeURIComponent(escrows[__ITER % escrows.length].id);
    const milestonesRes = http.get(`${BASE_URL}/api/escrows/${id}/milestones`, {
      headers: authHeaders(data.cookie),
      tags: { endpoint },
    });
    milestonesLatency.add(milestonesRes.timings.duration);
    check(milestonesRes, {
      'escrow milestones: status 200': (r) => r.status === 200,
    });
  }

  sleep(0.5);
}
