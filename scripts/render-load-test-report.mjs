#!/usr/bin/env node
/**
 * Render a Markdown SLO report from a k6 --summary-export file.
 *
 * Used by the load-tests workflow to publish a per-run report to the job
 * summary/artifact. With --fail-on-breach it exits non-zero when any k6
 * threshold failed, so a breached SLO still fails the job even if the runner
 * changes how k6's own exit code is handled.
 */
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function observedFor(expression, values) {
  if (!values) return null;
  const match = /^\s*([^<>=!]+?)\s*(?:<=|>=|==|!=|<|>)/.exec(expression);
  const key = match?.[1]?.trim();
  if (!key || !(key in values)) return null;
  return { key, value: values[key] };
}

function formatObserved(observed, metric) {
  if (!observed || typeof observed.value !== 'number') return '—';
  if (observed.key === 'rate') return `${(observed.value * 100).toFixed(2)}%`;
  if (metric.includes('duration')) return `${observed.value.toFixed(1)}ms`;
  return String(observed.value);
}

export function readThresholds(summary) {
  const metrics = summary?.metrics ?? {};
  const rows = [];
  for (const [metric, data] of Object.entries(metrics)) {
    const thresholds = data?.thresholds ?? {};
    for (const [expression, raw] of Object.entries(thresholds)) {
      const passed = typeof raw === 'boolean' ? raw : Boolean(raw?.ok);
      rows.push({
        metric,
        expression,
        passed,
        observed: observedFor(expression, data?.values),
      });
    }
  }
  return rows;
}

export function hasBreach(rows) {
  return rows.some((row) => !row.passed);
}

export function renderMarkdown({ title, rows, generatedAt }) {
  const lines = [
    `## ${title}`,
    '',
    `Generated: ${generatedAt}`,
    '',
    '| Metric | Threshold | Observed | Result |',
    '|---|---|---|---|',
  ];

  for (const row of rows) {
    lines.push(
      `| \`${row.metric}\` | \`${row.expression}\` | ${formatObserved(row.observed, row.metric)} | ${row.passed ? 'PASS' : 'BREACH'} |`,
    );
  }
  if (rows.length === 0) {
    lines.push('| — | — | — | No thresholds reported |');
  }

  const breaches = rows.filter((row) => !row.passed).length;
  lines.push('');
  lines.push(
    breaches === 0
      ? 'All SLO thresholds passed.'
      : `**${breaches} threshold(s) breached.**`,
  );
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { failOnBreach: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fail-on-breach') args.failOnBreach = true;
    else if (arg === '--summary') args.summary = argv[++i];
    else if (arg === '--out') args.out = argv[++i];
    else if (arg === '--title') args.title = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.summary) throw new Error('--summary <path> is required');

  const summary = JSON.parse(await readFile(args.summary, 'utf8'));
  const rows = readThresholds(summary);
  const markdown = renderMarkdown({
    title: args.title || 'Load test SLO report',
    rows,
    generatedAt: new Date().toISOString(),
  });

  if (args.out) await writeFile(args.out, markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
  }
  process.stdout.write(markdown);

  if (args.failOnBreach && hasBreach(rows)) {
    const breached = rows
      .filter((row) => !row.passed)
      .map((row) => `${row.metric} ${row.expression}`);
    console.error(`::error::SLO threshold breach: ${breached.join('; ')}`);
    process.exitCode = 1;
  }
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error(`::error::Failed to render load-test report: ${err.message}`);
    process.exitCode = 1;
  });
}
