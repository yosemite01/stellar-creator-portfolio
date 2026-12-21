'use client';

import { useId, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DEADLINE_WINDOWS,
  DIFFICULTIES,
  type BoardFilters,
  type Difficulty,
} from '@/lib/bounties/board';

interface Props {
  filters: BoardFilters;
  onChange: (next: BoardFilters) => void;
  categories: string[];
  skills: string[];
}

const SKILL_PREVIEW = 14;

function toBudget(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/** Filter controls for the bounty board. Fully controlled; state lives in the board. */
export function BoardFiltersPanel({ filters, onChange, categories, skills }: Props) {
  const ids = useId();
  const [skillQuery, setSkillQuery] = useState('');

  const set = <K extends keyof BoardFilters>(key: K, value: BoardFilters[K]) =>
    onChange({ ...filters, [key]: value });

  const toggleDifficulty = (d: Difficulty) =>
    set(
      'difficulties',
      filters.difficulties.includes(d)
        ? filters.difficulties.filter((x) => x !== d)
        : [...filters.difficulties, d],
    );

  const toggleSkill = (s: string) =>
    set(
      'skills',
      filters.skills.includes(s) ? filters.skills.filter((x) => x !== s) : [...filters.skills, s],
    );

  const visibleSkills = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const pool = skills.filter((s) => !filters.skills.includes(s));
    return (q ? pool.filter((s) => s.toLowerCase().includes(q)) : pool).slice(0, SKILL_PREVIEW);
  }, [skills, skillQuery, filters.skills]);

  const budgetInvalid =
    filters.minBudget !== null && filters.maxBudget !== null && filters.minBudget > filters.maxBudget;

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Difficulty
        </legend>
        <div className="flex flex-wrap gap-2">
          {DIFFICULTIES.map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={filters.difficulties.includes(d) ? 'default' : 'outline'}
              onClick={() => toggleDifficulty(d)}
              aria-pressed={filters.difficulties.includes(d)}
              className="capitalize"
            >
              {d}
            </Button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Category
        </legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <Button
              key={c}
              type="button"
              size="sm"
              variant={filters.category === c ? 'default' : 'outline'}
              onClick={() => set('category', filters.category === c ? null : c)}
              aria-pressed={filters.category === c}
            >
              {c}
            </Button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Skills
        </legend>
        {filters.skills.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2" aria-label="Selected skills">
            {filters.skills.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => toggleSkill(s)}
                  aria-label={`Remove skill ${s}`}
                  className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {s}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor={`${ids}-skill`} className="sr-only">
          Find a skill
        </label>
        <Input
          id={`${ids}-skill`}
          value={skillQuery}
          onChange={(e) => setSkillQuery(e.target.value)}
          placeholder="Find a skill…"
          className="mb-2 h-8 text-sm"
        />
        <div className="flex flex-wrap gap-1.5">
          {visibleSkills.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => toggleSkill(s)}
              aria-label={`Filter by skill ${s}`}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {s}
            </button>
          ))}
          {visibleSkills.length === 0 && (
            <p className="text-xs text-muted-foreground">No more skills match.</p>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Budget (USD)
        </legend>
        <div className="flex items-center gap-2">
          <label htmlFor={`${ids}-min`} className="sr-only">
            Minimum budget
          </label>
          <Input
            id={`${ids}-min`}
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="Min"
            value={filters.minBudget ?? ''}
            onChange={(e) => set('minBudget', toBudget(e.target.value))}
            aria-invalid={budgetInvalid}
            aria-describedby={budgetInvalid ? `${ids}-budget-error` : undefined}
            className="h-8 text-sm"
          />
          <span aria-hidden="true" className="text-muted-foreground">–</span>
          <label htmlFor={`${ids}-max`} className="sr-only">
            Maximum budget
          </label>
          <Input
            id={`${ids}-max`}
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="Max"
            value={filters.maxBudget ?? ''}
            onChange={(e) => set('maxBudget', toBudget(e.target.value))}
            aria-invalid={budgetInvalid}
            aria-describedby={budgetInvalid ? `${ids}-budget-error` : undefined}
            className="h-8 text-sm"
          />
        </div>
        {budgetInvalid && (
          <p id={`${ids}-budget-error`} role="alert" className="mt-1 text-xs text-destructive">
            Minimum is higher than maximum.
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Deadline
        </legend>
        <div className="flex flex-wrap gap-2">
          {DEADLINE_WINDOWS.map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={filters.dueWithinDays === d ? 'default' : 'outline'}
              onClick={() => set('dueWithinDays', filters.dueWithinDays === d ? null : d)}
              aria-pressed={filters.dueWithinDays === d}
            >
              ≤ {d} days
            </Button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
