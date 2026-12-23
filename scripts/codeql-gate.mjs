#!/usr/bin/env node
/**
 * Block PRs that carry open high/critical CodeQL alerts.
 *
 * CodeQL uploads PR results against the merge ref (`refs/pull/<n>/merge`), so
 * querying that ref scopes the gate to findings on the PR rather than the
 * repository's existing backlog. Severity is read from
 * `rule.security_severity_level` (low|medium|high|critical); `rule.severity`
 * is the SARIF level (note|warning|error) and is only used as a fallback so
 * explicit high/critical values are not missed.
 */
import { pathToFileURL } from 'node:url';

const BLOCKING_SEVERITIES = new Set(['high', 'critical']);

export function alertSeverity(alert) {
  const level = alert?.rule?.security_severity_level ?? alert?.rule?.severity ?? '';
  return String(level).toLowerCase();
}

export function filterBlockingAlerts(alerts) {
  return (Array.isArray(alerts) ? alerts : []).filter(
    (alert) =>
      alert?.state !== 'dismissed' && BLOCKING_SEVERITIES.has(alertSeverity(alert)),
  );
}

export function prAlertsRef(prNumber) {
  return `refs/pull/${prNumber}/merge`;
}

export function formatSummary({ blocking, ref }) {
  if (blocking.length === 0) {
    return `### CodeQL gate\n\nNo high or critical CodeQL alerts on \`${ref}\`.\n`;
  }
  const rows = blocking.map((alert) => {
    const rule = alert.rule?.id ?? 'unknown-rule';
    const location = alert.most_recent_instance?.location?.path ?? 'unknown';
    const line = alert.most_recent_instance?.location?.start_line;
    const where = line ? `${location}:${line}` : location;
    return `| ${alertSeverity(alert)} | \`${rule}\` | \`${where}\` |`;
  });
  return [
    '### CodeQL gate',
    '',
    `❌ ${blocking.length} high/critical CodeQL alert(s) block this PR on \`${ref}\`:`,
    '',
    '| Severity | Rule | Location |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

async function listOpenAlerts({ apiUrl, repo, ref, token }) {
  const alerts = [];
  for (let page = 1; ; page += 1) {
    const url = `${apiUrl}/repos/${repo}/code-scanning/alerts?state=open&ref=${encodeURIComponent(ref)}&per_page=100&page=${page}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Code Scanning API ${res.status}: ${body.slice(0, 300)}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) break;
    alerts.push(...batch);
    if (batch.length < 100) break;
  }
  return alerts;
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  const prNumber = process.env.PR_NUMBER;
  if (!token || !repo || !prNumber) {
    throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER are required');
  }
  const apiUrl = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
  const ref = prAlertsRef(prNumber);
  const alerts = await listOpenAlerts({ apiUrl, repo, ref, token });
  const blocking = filterBlockingAlerts(alerts);
  const summary = formatSummary({ blocking, ref });

  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFile } = await import('node:fs/promises');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  }

  if (blocking.length > 0) {
    process.stderr.write(`${summary}\n`);
    const findings = blocking.map((alert) => {
      const rule = alert.rule?.id ?? 'unknown-rule';
      const location = alert.most_recent_instance?.location?.path ?? 'unknown';
      return `${alertSeverity(alert)} ${rule} at ${location}`;
    });
    console.error(
      `::error::${blocking.length} high/critical CodeQL finding(s) block this PR: ${findings.join('; ')}`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(summary.trim());
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error(`::error::CodeQL gate failed: ${err.message}`);
    process.exitCode = 1;
  });
}
