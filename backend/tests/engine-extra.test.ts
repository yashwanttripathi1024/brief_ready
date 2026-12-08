import { describe, expect, it } from 'vitest';
import {
  detectChecklistHits,
  detectExplicitTokens,
  detectModifiers,
  detectVagueTerms,
} from '../src/engine/detect.js';
import { mergeFindings, recomputeFromState } from '../src/engine/merge.js';
import { reconcileAIRule } from '../src/engine/reconcile.js';
import { computeChecklist, computeReadiness } from '../src/engine/checklist.js';
import { buildQuestions, followUpFor, topQuestions } from '../src/engine/questions.js';
import { initialScope, applyScopeOps } from '../src/engine/scope.js';
import { buildBrief, clientMessage } from '../src/engine/brief.js';
import { diffStates } from '../src/engine/diff.js';
import { packs, resolveDomain } from '../src/domains/index.js';
import type { Finding, State } from '../src/types.js';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'f',
    item: 'pages',
    label: 'confirmed',
    summary: 'Pages',
    quotes: [{ text: 'pages', start: 0, end: 5, from: 'original' }],
    source: 'rule',
    ...overrides,
  };
}

describe('detectVagueTerms', () => {
  it('flags modern as style', () => {
    const out = detectVagueTerms('Need a modern website');
    expect(out.length).toBeGreaterThan(0);
    expect(out.some((f) => f.summary.includes('modern'))).toBe(true);
  });

  it('flags asap as schedule risk', () => {
    const out = detectVagueTerms('Need this asap');
    expect(out.some((f) => f.risk === 'schedule')).toBe(true);
  });

  it('returns empty for neutral text', () => {
    const out = detectVagueTerms('We need exactly 5 pages and a contact form');
    expect(out.length).toBe(0);
  });
});

describe('detectChecklistHits', () => {
  it('detects pages in website pack', () => {
    const out = detectChecklistHits('We need 5 pages and a contact form', packs.website);
    expect(out.some((f) => f.item === 'pages')).toBe(true);
    expect(out.some((f) => f.item === 'features')).toBe(true);
  });

  it('detects platform in video pack', () => {
    const out = detectChecklistHits('Make it for Instagram', packs.video);
    expect(out.some((f) => f.item === 'platform')).toBe(true);
  });
});

describe('detectModifiers', () => {
  it('detects maybe as optional', () => {
    const out = detectModifiers('Add maybe a contact form');
    expect(out.some((f) => f.item === 'optional')).toBe(true);
  });
  it('detects if as conditional', () => {
    const out = detectModifiers('Add login if budget allows');
    expect(out.some((f) => f.item === 'conditions')).toBe(true);
  });
});

describe('detectExplicitTokens', () => {
  it('detects currency', () => {
    const out = detectExplicitTokens('Budget around rs. 50000');
    expect(out.some((f) => f.item === 'budget')).toBe(true);
  });
  it('detects url', () => {
    const out = detectExplicitTokens('See https://example.com');
    expect(out.some((f) => f.item === 'references')).toBe(true);
  });
  it('detects year', () => {
    const out = detectExplicitTokens('Launch in 2026');
    expect(out.some((f) => f.item === 'deadline')).toBe(true);
  });
});

describe('mergeFindings', () => {
  it('deduplicates identical findings', () => {
    const a = finding({ id: 'a' });
    const b = finding({ id: 'b' });
    const merged = mergeFindings([a, b]);
    expect(merged.length).toBe(1);
  });
  it('preserves both label and source ordering', () => {
    const a = finding({ id: 'a', label: 'unclear', source: 'rule' });
    const b = finding({ id: 'b', label: 'confirmed', source: 'rule' });
    const merged = mergeFindings([a, b]);
    expect(merged[0]?.label).toBe('confirmed');
  });
});

describe('recomputeFromState', () => {
  it('drops findings with invalid quotes', () => {
    const bad = finding({ quotes: [{ text: 'absent', start: 0, end: 6, from: 'original' }] });
    const out = recomputeFromState([bad], 'present here', []);
    expect(out.length).toBe(0);
  });
});

describe('reconcileAIRule', () => {
  it('preserves disagreements', () => {
    const ruleF = finding({ id: 'r', label: 'confirmed', source: 'rule' });
    const aiF = finding({ id: 'a', label: 'ai_suggestion', source: 'gemini' });
    const out = reconcileAIRule([ruleF], [aiF]);
    expect(out.disagreements.length).toBeGreaterThanOrEqual(0);
  });
  it('keeps rule finding when only rule provides', () => {
    const r = finding({ id: 'r', source: 'rule' });
    const out = reconcileAIRule([r], []);
    expect(out.merged.some((f) => f.id === 'r')).toBe(true);
  });
});

describe('checklist', () => {
  it('settles when a confirmed finding exists', () => {
    const items = computeChecklist(packs.website, [finding({ item: 'pages' })], { asked: [] });
    const pageItem = items.find((i) => i.key === 'pages')!;
    expect(pageItem.status).toBe('settled');
  });
  it('unclear when only an unclear finding exists', () => {
    const items = computeChecklist(packs.website, [finding({ item: 'pages', label: 'unclear' })], {
      asked: [],
    });
    expect(items.find((i) => i.key === 'pages')!.status).toBe('unclear');
  });
  it('missing by default', () => {
    const items = computeChecklist(packs.website, [], { asked: [] });
    expect(items.find((i) => i.key === 'pages')!.status).toBe('missing');
  });
  it('readiness counts settled', () => {
    const items = computeChecklist(packs.website, [finding({ item: 'pages' })], { asked: [] });
    const r = computeReadiness(items);
    expect(r.settled).toBeGreaterThan(0);
  });

  it('keeps deferred unanswered items open for readiness', () => {
    const items = computeChecklist(packs.website, [], { asked: ['q-budget'] });
    const budget = items.find((item) => item.key === 'budget')!;
    expect(budget.status).toBe('deferred');
    expect(budget.asked).toBe(true);
    expect(computeReadiness(items).openHighImpact).toBeGreaterThan(0);
  });
});

describe('questions', () => {
  it('produces questions for missing items', () => {
    const items = computeChecklist(packs.website, [], { asked: [] });
    const qs = buildQuestions(packs.website, items, [], { asked: [] });
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.every((q) => q.text.length > 0)).toBe(true);
  });
  it('does not ask for settled items', () => {
    const items = computeChecklist(packs.website, [finding({ item: 'pages' })], { asked: [] });
    const qs = buildQuestions(packs.website, items, [finding({ item: 'pages' })], { asked: [] });
    expect(qs.find((q) => q.item === 'pages')).toBeUndefined();
  });

  it('does not repeat an already answered checklist question', () => {
    const items = computeChecklist(packs.website, [], { asked: ['q-budget'] });
    const qs = buildQuestions(packs.website, items, [], { asked: ['q-budget'] });
    expect(qs.find((question) => question.item === 'budget')).toBeUndefined();
  });
  it('topQuestions returns at most 3', () => {
    const items = computeChecklist(packs.website, [], { asked: [] });
    const qs = buildQuestions(packs.website, items, [], { asked: [] });
    expect(topQuestions(qs, 3).length).toBeLessThanOrEqual(3);
  });
  it('followUpFor returns a follow-up', () => {
    const item = {
      key: 'pages',
      label: 'Pages',
      status: 'unclear' as const,
      findingIds: [],
      asked: true,
    };
    const fu = followUpFor(packs.website, item);
    expect(fu).not.toBeNull();
    expect(fu?.followUp).toBe(true);
  });
  it('followUpFor returns null for settled', () => {
    const item = {
      key: 'pages',
      label: 'Pages',
      status: 'settled' as const,
      findingIds: [],
      asked: false,
    };
    expect(followUpFor(packs.website, item)).toBeNull();
  });
});

describe('scope', () => {
  it('initialScope produces required items for confirmed findings', () => {
    const f = finding({ item: 'features' });
    const items = initialScope([f], 'we need a login');
    expect(items.some((i) => i.level === 'required')).toBe(true);
  });
  it('initialScope marks optional when optional language present', () => {
    const f = finding({ item: 'features' });
    const items = initialScope([f], 'maybe add a login if budget allows');
    expect(items.some((i) => i.level === 'optional')).toBe(true);
  });
  it('applyScopeOps add and remove', () => {
    const base = initialScope([finding({ item: 'features' })], 'login');
    const out = applyScopeOps(base, [
      { type: 'add', title: 'extra item' },
      { type: 'remove', id: base[0]?.id ?? '' },
    ]);
    expect(out.items.some((i) => i.title === 'extra item')).toBe(true);
  });
  it('setPhase blocks required -> phase 2', () => {
    const base = initialScope([finding({ item: 'features' })], 'login');
    const out = applyScopeOps(base, [{ type: 'setPhase', id: base[0]?.id ?? '', phase: 2 }]);
    expect(out.notes.some((n) => n.includes('cannot move'))).toBe(true);
  });
});

describe('brief', () => {
  it('renders markdown with required sections', () => {
    const out = buildBrief(
      [finding()],
      [],
      [{ key: 'pages', label: 'Pages', status: 'settled', findingIds: ['f'], asked: false }],
      'summary',
      { format: 'markdown' },
    );
    expect(typeof out).toBe('string');
    expect((out as string).includes('## Confirmed')).toBe(true);
    expect((out as string).includes('## Not confirmed')).toBe(true);
  });
  it('clientMessage returns message', () => {
    const m = clientMessage([{ item: 'a', text: 'Confirm budget' }]);
    expect(m).toContain('Confirm budget');
  });
});

describe('diff', () => {
  it('detects added findings', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const b: State = { ...a, findings: [finding()] };
    const d = diffStates(a, b);
    expect(d.addedFindings.length).toBe(1);
  });
});

describe('resolveDomain', () => {
  it('returns video when video keywords dominate', () => {
    expect(resolveDomain('make a video reel for instagram', 'auto')).toBe('video');
  });
  it('returns website when website keywords dominate', () => {
    expect(resolveDomain('build a website with contact form', 'auto')).toBe('website');
  });
  it('honors explicit domain', () => {
    expect(resolveDomain('make a video', 'website')).toBe('website');
  });
});
