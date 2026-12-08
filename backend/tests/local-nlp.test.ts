import { describe, expect, it } from 'vitest';
import { websitePack } from '../src/domains/website.js';
import { computeChecklist, computeReadiness } from '../src/engine/checklist.js';
import { reconcileAIRule } from '../src/engine/reconcile.js';
import type { Finding } from '../src/types.js';

const localSuggestion: Finding = {
  id: 'ml-0-authentication',
  item: 'authentication',
  label: 'ai_suggestion',
  summary:
    'The local NLP model detected a possible authentication topic. Confirm with the client before treating it as a requirement.',
  quotes: [],
  source: 'local_nlp',
  metadata: { model_score: 0.81, model_version: 'fixture-model' },
};

describe('local NLP signal safety', () => {
  it('does not turn an ungrounded local model suggestion into an unclear checklist item', () => {
    const checklist = computeChecklist(websitePack, [localSuggestion], { asked: [] });
    const features = checklist.find((entry) => entry.key === 'features');
    expect(features?.status).toBe('missing');
    expect(features?.findingIds).toEqual([]);
    expect(computeReadiness(checklist).settled).toBe(0);
  });

  it('keeps local model suggestions separate from evidence-backed facts', () => {
    const merged = reconcileAIRule([], [], [localSuggestion]).merged;
    expect(merged).toHaveLength(1);
    expect(merged[0]?.label).toBe('ai_suggestion');
    expect(merged[0]?.source).toBe('local_nlp');
    expect(merged[0]?.quotes).toEqual([]);
  });

  it('attaches model signals to an existing fact without changing its label or evidence', () => {
    const fact: Finding = {
      id: 'rule-login',
      item: 'features',
      label: 'confirmed',
      summary: 'A login feature was explicitly requested.',
      quotes: [{ text: 'login', start: 14, end: 19, from: 'original' }],
      source: 'rule',
    };
    const merged = reconcileAIRule([fact], [], [{ ...localSuggestion, item: 'features' }]).merged;
    expect(merged).toHaveLength(1);
    expect(merged[0]?.label).toBe('confirmed');
    expect(merged[0]?.quotes).toEqual(fact.quotes);
    expect(merged[0]?.metadata?.localNlp).toMatchObject({ model_score: 0.81 });
  });
});
