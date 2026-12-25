// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SLO_BUDGETS,
  SLO_ENDPOINTS,
  buildSloThresholds,
} from '../load-tests/config/slo.js';
import {
  hasBreach,
  readThresholds,
  renderMarkdown,
} from '../scripts/render-load-test-report.mjs';

const root = path.resolve(__dirname, '..');
const reportScript = path.join(root, 'scripts/render-load-test-report.mjs');

function sampleSummary(p95 = 120.4, p95Passed = true) {
  return {
    metrics: {
      'http_req_duration{endpoint:bounty-search}': {
        values: { 'p(95)': p95, 'p(99)': 240.1 },
        thresholds: { 'p(95)<400': p95Passed, 'p(99)<1000': true },
      },
      'http_req_failed{endpoint:bounty-search}': {
        values: { rate: 0 },
        thresholds: { 'rate<0.01': true },
      },
      checks: {
        values: { rate: 0.98 },
        thresholds: { 'rate>0.95': true },
      },
    },
  };
}

function runReport(
  summary: unknown,
  extraArgs: string[] = ['--fail-on-breach'],
  env: NodeJS.ProcessEnv = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'load-report-'));
  const summaryPath = path.join(dir, 'summary.json');
  const outPath = path.join(dir, 'report.md');
  fs.writeFileSync(summaryPath, JSON.stringify(summary));
  const result = spawnSync(
    process.execPath,
    [reportScript, '--summary', summaryPath, '--out', outPath, '--title', 'SLO test', ...extraArgs],
    { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env } },
  );
  const report = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
  return { result, report, dir, outPath };
}

describe('SLO budgets and thresholds', () => {
  it('uses endpoint-specific budgets', () => {
    expect(SLO_ENDPOINTS.bountySearch).not.toBe(SLO_ENDPOINTS.escrow);
    expect(SLO_BUDGETS[SLO_ENDPOINTS.bountySearch]).toMatchObject({
      p95Ms: 400,
      p99Ms: 1000,
      errorRate: 0.01,
    });
    expect(SLO_BUDGETS[SLO_ENDPOINTS.escrow]).toMatchObject({
      p95Ms: 400,
      p99Ms: 1000,
      errorRate: 0.01,
    });
  });

  it('scopes latency and error thresholds to the endpoint tag', () => {
    const thresholds = buildSloThresholds('bounty-search', {
      p95Ms: 250,
      p99Ms: 500,
      errorRate: 0.001,
    });

    expect(thresholds).toEqual({
      'http_req_duration{endpoint:bounty-search}': ['p(95)<250', 'p(99)<500'],
      'http_req_failed{endpoint:bounty-search}': ['rate<0.001'],
    });
  });

  it('keeps bounty search and escrow thresholds independent', () => {
    const bounty = buildSloThresholds(
      SLO_ENDPOINTS.bountySearch,
      SLO_BUDGETS[SLO_ENDPOINTS.bountySearch],
    );
    const escrow = buildSloThresholds(
      SLO_ENDPOINTS.escrow,
      SLO_BUDGETS[SLO_ENDPOINTS.escrow],
    );

    expect(Object.keys(bounty).every((key) => key.includes('endpoint:bounty-search'))).toBe(true);
    expect(Object.keys(escrow).every((key) => key.includes('endpoint:escrow'))).toBe(true);
    expect(Object.keys(bounty)).not.toEqual(Object.keys(escrow));
  });
});

describe('load test SLO scenarios', () => {
  it('bounty search scenario tags requests and applies its SLO thresholds', () => {
    const src = fs.readFileSync(
      path.join(root, 'load-tests/scenarios/bounty-search.test.js'),
      'utf8',
    );
    expect(src).toContain('SLO_ENDPOINTS.bountySearch');
    expect(src).toContain('buildSloThresholds(endpoint, SLO_BUDGETS[endpoint])');
    expect(src).toContain('tags: { endpoint }');
    expect(src).toContain('/api/search/hybrid');
    expect(src).toContain("type: 'bounty'");
    expect(src).toContain('getSessionCookie()');
  });

  it('escrow scenario tags requests and applies its SLO thresholds', () => {
    const src = fs.readFileSync(
      path.join(root, 'load-tests/scenarios/escrow.test.js'),
      'utf8',
    );
    expect(src).toContain('SLO_ENDPOINTS.escrow');
    expect(src).toContain('buildSloThresholds(endpoint, SLO_BUDGETS[endpoint])');
    expect(src).toContain('tags: { endpoint }');
    expect(src).toContain('/api/escrows?limit=50');
    expect(src).toContain('/milestones');
    expect(src).toContain('getSessionCookie()');
  });

  it('nightly workflow runs both SLO scenarios and publishes a gating report', () => {
    const workflow = fs.readFileSync(
      path.join(root, '.github/workflows/load-tests.yml'),
      'utf8',
    );
    expect(workflow).toContain("cron: '0 2 * * *'");
    expect(workflow).toContain("['smoke', 'scenarios/bounty-search', 'scenarios/escrow']");
    expect(workflow).toContain('--summary-export=load-test-summary.json');
    expect(workflow).toContain('scripts/render-load-test-report.mjs');
    expect(workflow).toContain('--fail-on-breach');
    expect(workflow).toMatch(/actions\/upload-artifact@[0-9a-f]{40} # v7/);
  });
});

describe('render-load-test-report', () => {
  it('extracts observed values and passes when all thresholds pass', () => {
    const rows = readThresholds(sampleSummary());
    expect(hasBreach(rows)).toBe(false);
    const markdown = renderMarkdown({
      title: 'SLO report',
      rows,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(markdown).toContain('`http_req_duration{endpoint:bounty-search}`');
    expect(markdown).toContain('`p(95)<400`');
    expect(markdown).toContain('120.4ms');
    expect(markdown).toContain('0.00%');
    expect(markdown).toContain('PASS');
    expect(markdown).toContain('All SLO thresholds passed.');
  });

  it('marks a threshold breach', () => {
    const rows = readThresholds(sampleSummary(512.3, false));
    expect(hasBreach(rows)).toBe(true);
    const markdown = renderMarkdown({
      title: 'SLO report',
      rows,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(markdown).toContain('512.3ms');
    expect(markdown).toContain('BREACH');
    expect(markdown).toContain('1 threshold(s) breached');
  });

  it('fails the CLI when a threshold is breached', () => {
    const { result, report, dir } = runReport(sampleSummary(512.3, false));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('SLO threshold breach');
    expect(report).toContain('BREACH');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('exits 0 when all thresholds pass and appends to the job summary', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'load-report-summary-'));
    const stepSummary = path.join(dir, 'step-summary.md');
    fs.writeFileSync(stepSummary, '');
    const { result, report, dir: outDir } = runReport(sampleSummary(), ['--fail-on-breach'], {
      GITHUB_STEP_SUMMARY: stepSummary,
    });

    expect(result.status).toBe(0);
    expect(report).toContain('PASS');
    expect(fs.readFileSync(stepSummary, 'utf8')).toContain('All SLO thresholds passed.');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  });
});
