import type { ChecklistEntry, Finding, ItemStatus, State } from '../types.js';
import type { DomainPack } from '../domains/index.js';

/**
 * Recompute the checklist from current findings. An item is settled when
 * it has a confirmed finding. It is unclear when there is at least one
 * evidence-backed unclear finding but no confirmed one. Unconfirmed AI
 * suggestions are intentionally excluded from checklist/readiness. It is
 * missing otherwise. Deferred comes from the state.asked list.
 */
export function computeChecklist(
  pack: DomainPack,
  findings: Finding[],
  state: Pick<State, 'asked'>,
): ChecklistEntry[] {
  const byItem = new Map<string, Finding[]>();
  for (const f of findings) {
    if (f.label === 'ai_suggestion') continue;
    const arr = byItem.get(f.item);
    if (arr) arr.push(f);
    else byItem.set(f.item, [f]);
  }

  const askedSet = new Set(state.asked);

  return pack.checklist.map<ChecklistEntry>((c) => {
    const itemFindings = byItem.get(c.key) ?? [];
    const findingIds = itemFindings.map((f) => f.id);
    const wasAsked =
      askedSet.has(c.key) || askedSet.has(`q-${c.key}`) || askedSet.has(`q-${c.key}-fu`);
    let status: ItemStatus;
    if (wasAsked && !itemFindings.some((f) => f.label === 'confirmed')) {
      status = 'deferred';
    } else if (itemFindings.some((f) => f.label === 'confirmed')) {
      status = 'settled';
    } else if (itemFindings.length > 0) {
      status = 'unclear';
    } else {
      status = 'missing';
    }
    return {
      key: c.key,
      label: c.label,
      status,
      findingIds,
      asked: wasAsked,
    };
  });
}

export function computeReadiness(entries: ChecklistEntry[]): {
  settled: number;
  total: number;
  openHighImpact: number;
} {
  let settled = 0;
  let openHighImpact = 0;
  for (const e of entries) {
    if (e.status === 'settled') settled++;
    // A deferred item is still unresolved; asking a question must not inflate readiness.
    if (e.status !== 'settled') openHighImpact++;
  }
  return { settled, total: entries.length, openHighImpact };
}
