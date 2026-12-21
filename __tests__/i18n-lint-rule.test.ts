// @vitest-environment node
import { describe, expect, it } from 'vitest';
import i18nPlugin from '@/eslint-plugin-i18n.js';

interface ReportedError {
  messageId: string;
  data?: Record<string, string>;
}

function runRuleVisitors(nodes: {
  jsxText?: string[];
  jsxAttrs?: Array<{ name: string; value: string; expression?: boolean }>;
}): ReportedError[] {
  const reports: ReportedError[] = [];
  const rule = i18nPlugin.rules['no-literal-string'];
  const visitors = rule.create({
    report(info: ReportedError) {
      reports.push({ messageId: info.messageId, data: info.data });
    },
  } as unknown as Parameters<typeof rule.create>[0]);

  for (const text of nodes.jsxText ?? []) {
    visitors.JSXText?.({ type: 'JSXText', value: text } as never);
  }
  for (const attr of nodes.jsxAttrs ?? []) {
    const valueNode = attr.expression
      ? { type: 'JSXExpressionContainer', expression: { type: 'Literal', value: attr.value } }
      : { type: 'Literal', value: attr.value };
    visitors.JSXAttribute?.({
      type: 'JSXAttribute',
      name: { type: 'JSXIdentifier', name: attr.name },
      value: valueNode,
    } as never);
  }
  return reports;
}

describe('i18n/no-literal-string ESLint rule (#2003)', () => {
  it('flags hardcoded JSX text', () => {
    const reports = runRuleVisitors({ jsxText: ['Bounty Moderation'] });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toEqual({
      messageId: 'noLiteralText',
      data: { text: 'Bounty Moderation' },
    });
  });

  it('flags hardcoded translatable JSX attributes (literal and expression literal)', () => {
    const reports = runRuleVisitors({
      jsxAttrs: [
        { name: 'aria-label', value: 'Search reports' },
        { name: 'placeholder', value: 'Type here', expression: true },
        { name: 'title', value: 'Tooltip' },
        { name: 'alt', value: 'Logo image' },
      ],
    });
    expect(reports).toHaveLength(4);
    expect(reports.map((r) => r.messageId)).toEqual([
      'noLiteralAttr',
      'noLiteralAttr',
      'noLiteralAttr',
      'noLiteralAttr',
    ]);
    expect(reports.map((r) => r.data?.attr)).toEqual([
      'aria-label',
      'placeholder',
      'title',
      'alt',
    ]);
  });

  it('allows punctuation/numbers-only JSX text and non-translatable attributes', () => {
    const reports = runRuleVisitors({
      jsxText: ['', '   ', ' · ', '(123)', '—'],
      jsxAttrs: [
        { name: 'className', value: 'text-sm font-medium' },
        { name: 'data-testid', value: 'bounty-row' },
      ],
    });
    expect(reports).toHaveLength(0);
  });
});
