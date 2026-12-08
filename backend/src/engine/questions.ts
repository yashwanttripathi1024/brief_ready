import type { ChecklistEntry, Finding, Question } from '../types.js';
import type { DomainPack } from '../domains/index.js';

const STATUS_MULT: Record<ChecklistEntry['status'], number> = {
  settled: 0,
  unclear: 0.7,
  missing: 1.0,
  deferred: 0.4,
};

const RISK_BONUS: Record<NonNullable<Finding['risk']>, number> = {
  schedule: 0.3,
  rework: 0.3,
  budget: 0.3,
  style: 0.0,
  reach: 0.0,
};

export interface QuestionOptions {
  asked: ReadonlyArray<string>;
  max?: number;
  topN?: number;
}

export function buildQuestions(
  pack: DomainPack,
  entries: ChecklistEntry[],
  findings: Finding[],
  options: QuestionOptions,
): Question[] {
  const askedSet = new Set(options.asked);
  const findingByItem = new Map<string, Finding[]>();
  for (const f of findings) {
    const arr = findingByItem.get(f.item);
    if (arr) arr.push(f);
    else findingByItem.set(f.item, [f]);
  }

  const out: Question[] = [];
  for (const e of entries) {
    if (e.status === 'settled' || e.status === 'deferred') continue;
    const def = pack.checklist.find((c) => c.key === e.key);
    if (!def) continue;
    const itemFindings = findingByItem.get(e.key) ?? [];
    const riskBonus = itemFindings.reduce((acc, f) => {
      if (!f.risk) return acc;
      return acc + (RISK_BONUS[f.risk] ?? 0);
    }, 0);

    const score = def.weight * STATUS_MULT[e.status] + riskBonus;
    out.push({
      id: `q-${e.key}`,
      item: e.key,
      text: def.question.text,
      choices: def.question.choices,
      impact: score,
      followUp: e.status === 'unclear' || askedSet.has(e.key) || askedSet.has(`q-${e.key}`),
      reason:
        e.status === 'missing'
          ? 'No information supplied for this item.'
          : 'Information supplied is unclear or partial.',
    });
  }

  out.sort((a, b) => b.impact - a.impact);
  return out.slice(0, options.max ?? 50);
}

export function topQuestions(questions: Question[], n = 3): Question[] {
  return [...questions].sort((a, b) => b.impact - a.impact).slice(0, n);
}

/**
 * Generate one narrower follow-up question for a partial reply.
 */
export function followUpFor(pack: DomainPack, entry: ChecklistEntry): Question | null {
  if (entry.status === 'settled') return null;
  if (entry.status === 'deferred') return null;
  const def = pack.checklist.find((c) => c.key === entry.key);
  if (!def) return null;
  return {
    id: `q-${entry.key}-fu`,
    item: entry.key,
    text: def.question.followUp,
    choices: def.question.choices,
    impact: 0.5 * STATUS_MULT[entry.status],
    followUp: true,
    reason: 'Partial reply; one follow-up is allowed.',
  };
}
