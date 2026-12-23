// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  alertSeverity,
  filterBlockingAlerts,
  formatSummary,
  prAlertsRef,
} from '../scripts/codeql-gate.mjs';

const root = path.resolve(__dirname, '..');
const gateScript = path.join(root, 'scripts/codeql-gate.mjs');

function alert(overrides: {
  state?: string;
  securitySeverity?: string;
  severity?: string;
  ruleId?: string;
  file?: string;
}) {
  return {
    state: overrides.state ?? 'open',
    rule: {
      id: overrides.ruleId ?? 'js/sql-injection',
      severity: overrides.severity ?? 'error',
      security_severity_level: overrides.securitySeverity,
    },
    most_recent_instance: {
      location: { path: overrides.file ?? 'app/api/example/route.ts', start_line: 12 },
    },
  };
}

type GateResult = {
  status: number | null;
  stdout: string;
  stderr: string;
  requests: string[];
};

function runGate(
  respond: (page: number) => unknown[] | { status: number; body: unknown },
): Promise<GateResult> {
  return new Promise((resolve, reject) => {
    const requests: string[] = [];
    const server = http.createServer((req, res) => {
      const url = req.url ?? '';
      requests.push(url);
      const page = Number(new URL(url, 'http://127.0.0.1').searchParams.get('page') ?? '1');
      const result = respond(page);
      if (Array.isArray(result)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } else {
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.body));
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to bind test server'));
        return;
      }
      const child = spawn(process.execPath, [gateScript], {
        env: {
          ...process.env,
          GITHUB_TOKEN: 'test-token',
          GITHUB_REPOSITORY: 'yosemite01/stellar-creator-portfolio',
          PR_NUMBER: '42',
          GITHUB_API_URL: `http://127.0.0.1:${address.port}`,
          GITHUB_STEP_SUMMARY: '',
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.on('error', (err) => {
        server.close();
        reject(err);
      });
      child.on('close', (status) => {
        server.close();
        resolve({ status, stdout, stderr, requests });
      });
    });
  });
}

describe('codeql-gate alert filtering', () => {
  it('reads security_severity_level before the SARIF severity level', () => {
    expect(alertSeverity(alert({ securitySeverity: 'critical' }))).toBe('critical');
    expect(alertSeverity(alert({ severity: 'error' }))).toBe('error');
  });

  it('blocks only open high and critical alerts', () => {
    const alerts = [
      alert({ securitySeverity: 'high', ruleId: 'high-rule' }),
      alert({ securitySeverity: 'critical', ruleId: 'critical-rule' }),
      alert({ securitySeverity: 'medium', ruleId: 'medium-rule' }),
      alert({ securitySeverity: 'low', ruleId: 'low-rule' }),
      alert({ securitySeverity: 'high', state: 'dismissed', ruleId: 'dismissed-rule' }),
      alert({ severity: 'error', ruleId: 'sarif-error-only' }),
    ];
    expect(filterBlockingAlerts(alerts).map((a) => a.rule.id)).toEqual([
      'high-rule',
      'critical-rule',
    ]);
  });

  it('queries the PR merge ref', () => {
    expect(prAlertsRef(42)).toBe('refs/pull/42/merge');
  });

  it('renders a breach summary with rule and location', () => {
    const summary = formatSummary({
      blocking: [alert({ securitySeverity: 'high', ruleId: 'js/unsafe-eval' })],
      ref: 'refs/pull/42/merge',
    });
    expect(summary).toContain('js/unsafe-eval');
    expect(summary).toContain('app/api/example/route.ts:12');
    expect(summary).toContain('block this PR');
  });
});

describe('codeql-gate CLI', () => {
  it('fails the check when the PR has a new high severity finding', async () => {
    const result = await runGate(() => [alert({ securitySeverity: 'high', ruleId: 'js/xss' })]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('js/xss');
    expect(result.requests[0]).toContain(
      'ref=refs%2Fpull%2F42%2Fmerge',
    );
  });

  it('fails on critical findings as well', async () => {
    const result = await runGate(() => [alert({ securitySeverity: 'critical' })]);
    expect(result.status).toBe(1);
  });

  it('passes when only medium/low findings are present', async () => {
    const result = await runGate(() => [
      alert({ securitySeverity: 'medium' }),
      alert({ securitySeverity: 'low' }),
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No high or critical CodeQL alerts');
  });

  it('paginates to find findings beyond the first 100 alerts', async () => {
    const firstPage = Array.from({ length: 100 }, () => alert({ securitySeverity: 'low' }));
    const result = await runGate((page) =>
      page === 1 ? firstPage : [alert({ securitySeverity: 'high', ruleId: 'page-2-high' })],
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('page-2-high');
    expect(result.requests.some((url) => url.includes('page=2'))).toBe(true);
  });

  it('fails closed when the Code Scanning API rejects the request', async () => {
    const result = await runGate(() => ({ status: 403, body: { message: 'Forbidden' } }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Code Scanning API 403');
  });
});

describe('scanner workflow gating', () => {
  const snyk = readFileSync(path.join(root, '.github/workflows/snyk.yml'), 'utf8');
  const codeql = readFileSync(path.join(root, '.github/workflows/codeql.yml'), 'utf8');

  it('does not swallow Snyk failures', () => {
    expect(snyk).not.toMatch(/continue-on-error\s*:\s*true/);
  });

  it('runs every Snyk scan with the high severity threshold', () => {
    expect(snyk).toContain('--all-projects --severity-threshold=high');
    expect(snyk).toContain('snyk test --file=backend/Cargo.lock --severity-threshold=high');
    expect(snyk).toContain('snyk code test --severity-threshold=high');
  });

  it('wires the CodeQL check job to the PR alert gate', () => {
    expect(codeql).toContain('node scripts/codeql-gate.mjs');
    expect(codeql).toContain('PR_NUMBER: ${{ github.event.pull_request.number }}');
    expect(codeql).toContain('security-events: read');
  });
});
