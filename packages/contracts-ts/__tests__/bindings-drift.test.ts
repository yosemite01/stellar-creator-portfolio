import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as contracts from '../src/index';

const EXPECTED_CONTRACTS = [
  'bounty',
  'escrow',
  'freelancer',
  'governance',
  'identity',
  'oracle',
] as const;

describe('packages/contracts-ts generated bindings', () => {
  it('exports generated Client modules for all canonical contracts', () => {
    for (const name of EXPECTED_CONTRACTS) {
      const mod = contracts[name] as Record<string, unknown>;
      expect(mod).toBeDefined();
      expect(typeof mod.Client).toBe('function');
    }
  });

  it('keeps scripts/generate-contract-bindings.sh in sync with exported contracts', () => {
    const scriptPath = resolve(__dirname, '../../../scripts/generate-contract-bindings.sh');
    const script = readFileSync(scriptPath, 'utf8');

    for (const name of EXPECTED_CONTRACTS) {
      expect(script).toContain(`${name}:`);
    }
  });

  it('enforces bindings drift check in CI workflow', () => {
    const ciPath = resolve(__dirname, '../../../.github/workflows/ci.yml');
    const ci = readFileSync(ciPath, 'utf8');

    expect(ci).toContain('./scripts/generate-contract-bindings.sh');
    expect(ci).toContain('git status --porcelain -- packages/contracts-ts');
  });
});
