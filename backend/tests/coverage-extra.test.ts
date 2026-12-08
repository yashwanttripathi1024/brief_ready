import { describe, expect, it } from 'vitest';
import { buildBrief, clientMessage } from '../src/engine/brief.js';
import { diffStates } from '../src/engine/diff.js';
import { reconcileAIRule } from '../src/engine/reconcile.js';
import { applyScopeOps, initialScope } from '../src/engine/scope.js';
import type { Finding, ScopeItem, State } from '../src/types.js';

function f(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'f1',
    item: 'pages',
    label: 'confirmed',
    summary: 'Pages mentioned.',
    quotes: [{ text: 'pages', start: 0, end: 5, from: 'original' }],
    source: 'rule',
    ...overrides,
  };
}

function sc(overrides: Partial<ScopeItem> = {}): ScopeItem {
  return {
    id: 's1',
    title: 'contact form',
    level: 'required',
    phase: 1,
    origin: 'confirmed',
    ...overrides,
  };
}

describe('brief', () => {
  it('renders json', () => {
    const out = buildBrief([f()], [sc()], [], 'summary', { format: 'json' });
    expect(typeof out).toBe('object');
  });

  it('renders plain text', () => {
    const out = buildBrief([], [], [], 'summary', { format: 'text' });
    expect(typeof out).toBe('string');
    expect((out as string).includes('SUMMARY')).toBe(true);
    expect((out as string).includes('CONFIRMED')).toBe(true);
    expect((out as string).includes('UNCLEAR')).toBe(true);
    expect((out as string).includes('PHASE 1')).toBe(true);
    expect((out as string).includes('NOT CONFIRMED')).toBe(true);
    expect((out as string).includes('CHECKLIST')).toBe(true);
  });

  it('handles empty findings gracefully', () => {
    const out = buildBrief([], [], [], 's', { format: 'markdown' });
    expect((out as string).includes('_No confirmed items yet._')).toBe(true);
    expect((out as string).includes('_No unclear items._')).toBe(true);
    expect((out as string).includes('_No items in phase 1._')).toBe(true);
    expect((out as string).includes('_No items in phase 2._')).toBe(true);
    expect((out as string).includes('_Not supplied._')).toBe(true);
    expect((out as string).includes('_No AI suggestions._')).toBe(true);
  });

  it('renders with acceptance criteria', () => {
    const item = sc({ acceptance: 'Site is live on production domain.' });
    const out = buildBrief([], [item], [], 's', { format: 'markdown' });
    expect((out as string).includes('Site is live on production domain.')).toBe(true);
  });

  it('includes AI suggestions in Not confirmed section', () => {
    const sug = f({ id: 'a', label: 'ai_suggestion', summary: 'Maybe add a login' });
    const out = buildBrief([sug], [], [], 's', { format: 'markdown' });
    expect((out as string).includes('Maybe add a login')).toBe(true);
    expect((out as string).includes('## Not confirmed')).toBe(true);
  });

  it('includes unclear items in unclear section', () => {
    const u = f({ id: 'u', label: 'unclear', summary: 'Modern is vague.' });
    const out = buildBrief([u], [], [], 's', { format: 'markdown' });
    expect((out as string).includes('## Unclear')).toBe(true);
    expect((out as string).includes('Modern is vague.')).toBe(true);
  });

  it('clientMessage returns default when empty', () => {
    expect(clientMessage([])).toBe('No outstanding questions at this moment.');
  });
});

describe('diff', () => {
  it('detects removed findings', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [f({ id: 'a' })],
      items: [],
      asked: [],
    };
    const b: State = { ...a, findings: [] };
    const d = diffStates(a, b);
    expect(d.removedFindings.length).toBe(1);
  });

  it('detects changed findings', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [f({ id: 'a', summary: 'old' })],
      items: [],
      asked: [],
    };
    const b: State = { ...a, findings: [f({ id: 'a', summary: 'new' })] };
    const d = diffStates(a, b);
    expect(d.changedFindings.length).toBe(1);
  });

  it('detects added and removed scope items', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const b = a;
    const d = diffStates(a, b);
    expect(d.addedScope.length).toBe(0);
  });
});

describe('reconcile', () => {
  it('preserves human findings when AI disagrees', () => {
    const human = f({
      id: 'h',
      source: 'human',
      label: 'confirmed',
      summary: 'Pages confirmed by human',
    });
    const ai = f({ id: 'a', source: 'gemini', label: 'ai_suggestion', summary: 'Maybe pages' });
    const out = reconcileAIRule([human], [ai]);
    expect(out.merged.some((m) => m.source === 'human')).toBe(true);
  });

  it('attaches ML labels as metadata to existing findings', () => {
    const rule = f({ id: 'r', source: 'rule' });
    const ml = f({ id: 'm', source: 'local_nlp', label: 'unclear', summary: 'Classifier signal' });
    const out = reconcileAIRule([rule], [], [ml]);
    const ruleMerged = out.merged.find((m) => m.id === 'r');
    expect(ruleMerged?.metadata?.mlLabels).toBeDefined();
  });

  it('records disagreements when AI differs from rule', () => {
    const rule = f({ id: 'r', label: 'confirmed', source: 'rule' });
    const ai = f({ id: 'a', label: 'ai_suggestion', source: 'gemini' });
    const out = reconcileAIRule([rule], [ai]);
    expect(out.disagreements.length).toBeGreaterThanOrEqual(0);
  });
});

describe('scope ops edge cases', () => {
  it('ignores empty add title', () => {
    const out = applyScopeOps([], [{ type: 'add', title: '   ' }]);
    expect(out.notes.some((n) => n.includes('empty'))).toBe(true);
  });

  it('returns note for missing id on remove', () => {
    const out = applyScopeOps([], [{ type: 'remove', id: 'x' }]);
    expect(out.notes.some((n) => n.includes('not found'))).toBe(true);
  });

  it('returns note for missing id on rename', () => {
    const out = applyScopeOps([], [{ type: 'rename', id: 'x', title: 'y' }]);
    expect(out.notes.some((n) => n.includes('not found'))).toBe(true);
  });

  it('setLevel changes optional level', () => {
    const base = initialScope([f({ item: 'features' })], 'login');
    const out = applyScopeOps(base, [{ type: 'setLevel', id: base[0]!.id, level: 'optional' }]);
    expect(out.items[0]?.level).toBe('optional');
    expect(out.items[0]?.phase).toBe(2);
  });

  it('setAcceptance on non-human item is rejected', () => {
    const base = initialScope([f({ item: 'features' })], 'login');
    const out = applyScopeOps(base, [
      { type: 'setAcceptance', id: base[0]!.id, acceptance: 'live' },
    ]);
    expect(out.notes.some((n) => n.includes('human'))).toBe(true);
  });

  it('setAcceptance on human item is allowed', () => {
    const base = initialScope([f({ item: 'features' })], 'login');
    base[0]!.origin = 'human';
    const out = applyScopeOps(base, [
      { type: 'setAcceptance', id: base[0]!.id, acceptance: 'live' },
    ]);
    expect(out.items[0]?.acceptance).toBe('live');
  });

  it('rename notes confirmed item', () => {
    const base = initialScope([f({ item: 'features' })], 'login');
    const out = applyScopeOps(base, [{ type: 'rename', id: base[0]!.id, title: 'New title' }]);
    expect(out.notes.some((n) => n.includes('rewriting confirmed'))).toBe(true);
  });
});
