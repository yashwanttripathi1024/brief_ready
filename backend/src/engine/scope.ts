import { randomUUID } from 'node:crypto';
import type { Finding, Quote, ScopeItem, ScopeLevel, ScopePhase } from '../types.js';

const OPTIONAL_HINTS =
  /\b(?:maybe|optional|nice to have|if budget allows|if possible|ideally|or not)\b/i;

/**
 * Initial scope items come from confirmed features and pages. Optional
 * language ("maybe", "nice to have") marks an item optional; otherwise
 * it is required. Default phase is 1 for required, 2 for optional.
 */
export function initialScope(findings: Finding[], text: string): ScopeItem[] {
  const out: ScopeItem[] = [];
  for (const f of findings) {
    if (f.label !== 'confirmed') continue;
    if (f.item !== 'features' && f.item !== 'pages') continue;
    const quote: Quote | undefined = f.quotes[0];
    const title = (quote?.text ?? f.summary).slice(0, 120);
    const optional = OPTIONAL_HINTS.test(text) || OPTIONAL_HINTS.test(f.summary);
    const level: ScopeLevel = optional ? 'optional' : 'required';
    const phase: ScopePhase = optional ? 2 : 1;
    out.push({
      id: `scope-${f.id}`,
      title,
      level,
      phase,
      origin: 'confirmed',
      ...(quote ? { quoteRef: quote } : {}),
    });
  }
  return out;
}

export type ScopeOp =
  | { type: 'add'; title: string; level?: ScopeLevel }
  | { type: 'remove'; id: string }
  | { type: 'rename'; id: string; title: string }
  | { type: 'setLevel'; id: string; level: ScopeLevel }
  | { type: 'setPhase'; id: string; phase: ScopePhase }
  | { type: 'setAcceptance'; id: string; acceptance: string };

export interface ScopeApplyResult {
  items: ScopeItem[];
  phase1: ScopeItem[];
  phase2: ScopeItem[];
  diff: string[];
  notes: string[];
}

export function applyScopeOps(items: ScopeItem[], ops: ScopeOp[]): ScopeApplyResult {
  const next = items.map((i) => ({ ...i }));
  const diff: string[] = [];
  const notes: string[] = [];

  for (const op of ops) {
    switch (op.type) {
      case 'add': {
        if (!op.title || op.title.trim().length === 0) {
          notes.push('add: empty title ignored');
          break;
        }
        if (next.length >= 100) {
          notes.push('add: scope limit of 100 items reached');
          break;
        }
        next.push({
          id: `scope-human-${randomUUID()}`,
          title: op.title,
          level: op.level ?? 'required',
          phase: op.level === 'optional' ? 2 : 1,
          origin: 'human',
        });
        diff.push(`+ ${op.title}`);
        break;
      }
      case 'remove': {
        const idx = next.findIndex((i) => i.id === op.id);
        if (idx === -1) {
          notes.push(`remove: id ${op.id} not found`);
          break;
        }
        const removed = next[idx];
        if (removed?.level === 'required' && removed?.phase === 1) {
          notes.push(`remove: required item ${op.id} removed anyway`);
        }
        diff.push(`- ${removed?.title ?? op.id}`);
        next.splice(idx, 1);
        break;
      }
      case 'rename': {
        const item = next.find((i) => i.id === op.id);
        if (!item) {
          notes.push(`rename: id ${op.id} not found`);
          break;
        }
        if (item.origin !== 'human') {
          // Renaming a confirmed item is allowed but flagged.
          notes.push(`rename: rewriting confirmed item ${op.id}`);
        }
        diff.push(`~ ${item.title} -> ${op.title}`);
        item.title = op.title;
        break;
      }
      case 'setLevel': {
        const item = next.find((i) => i.id === op.id);
        if (!item) {
          notes.push(`setLevel: id ${op.id} not found`);
          break;
        }
        if (item.level === op.level) break;
        diff.push(`level ${item.title}: ${item.level} -> ${op.level}`);
        item.level = op.level;
        if (op.level === 'optional') item.phase = 2;
        break;
      }
      case 'setPhase': {
        const item = next.find((i) => i.id === op.id);
        if (!item) {
          notes.push(`setPhase: id ${op.id} not found`);
          break;
        }
        if (item.level === 'required' && op.phase === 2) {
          notes.push(`setPhase: required item ${op.id} cannot move to phase 2`);
          break;
        }
        diff.push(`phase ${item.title}: ${item.phase} -> ${op.phase}`);
        item.phase = op.phase;
        break;
      }
      case 'setAcceptance': {
        const item = next.find((i) => i.id === op.id);
        if (!item) {
          notes.push(`setAcceptance: id ${op.id} not found`);
          break;
        }
        if (item.origin !== 'human') {
          notes.push(`setAcceptance: only human-originated items accept acceptance text`);
          break;
        }
        diff.push(`acceptance ${item.title}`);
        item.acceptance = op.acceptance;
        break;
      }
    }
  }

  return {
    items: next,
    phase1: next.filter((i) => i.phase === 1),
    phase2: next.filter((i) => i.phase === 2),
    diff,
    notes,
  };
}
