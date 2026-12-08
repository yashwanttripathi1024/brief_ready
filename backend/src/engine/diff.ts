import type { Finding, ScopeItem, State } from '../types.js';

export interface DiffResult {
  addedFindings: Finding[];
  removedFindings: Finding[];
  changedFindings: Array<{ before: Finding; after: Finding }>;
  addedScope: ScopeItem[];
  removedScope: ScopeItem[];
  changedScope: Array<{ before: ScopeItem; after: ScopeItem }>;
}

function findingKey(f: Finding): string {
  return `${f.item}|${f.label}`;
}

function scopeKey(s: ScopeItem): string {
  return s.id;
}

/**
 * Compare two states and return added, removed, and changed findings
 * and scope items.
 */
export function diffStates(prev: State, next: State): DiffResult {
  const prevFindings = new Map(prev.findings.map((f) => [findingKey(f), f]));
  const nextFindings = new Map(next.findings.map((f) => [findingKey(f), f]));

  const addedFindings: Finding[] = [];
  const removedFindings: Finding[] = [];
  const changedFindings: Array<{ before: Finding; after: Finding }> = [];

  for (const [k, f] of nextFindings) {
    if (!prevFindings.has(k)) {
      addedFindings.push(f);
    } else {
      const before = prevFindings.get(k);
      if (before && JSON.stringify(before) !== JSON.stringify(f)) {
        changedFindings.push({ before, after: f });
      }
    }
  }
  for (const [k, f] of prevFindings) {
    if (!nextFindings.has(k)) removedFindings.push(f);
  }

  const prevScope = new Map(
    (prev as unknown as { scope?: ScopeItem[] }).scope?.map((s) => [scopeKey(s), s]) ?? [],
  );
  const nextScope = new Map(
    (next as unknown as { scope?: ScopeItem[] }).scope?.map((s) => [scopeKey(s), s]) ?? [],
  );

  const addedScope: ScopeItem[] = [];
  const removedScope: ScopeItem[] = [];
  const changedScope: Array<{ before: ScopeItem; after: ScopeItem }> = [];

  for (const [k, s] of nextScope) {
    if (!prevScope.has(k)) addedScope.push(s);
    else {
      const before = prevScope.get(k);
      if (before && JSON.stringify(before) !== JSON.stringify(s)) {
        changedScope.push({ before, after: s });
      }
    }
  }
  for (const [k, s] of prevScope) {
    if (!nextScope.has(k)) removedScope.push(s);
  }

  return {
    addedFindings,
    removedFindings,
    changedFindings,
    addedScope,
    removedScope,
    changedScope,
  };
}
