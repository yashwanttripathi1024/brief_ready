import type { Finding, Source } from '../types.js';

/**
 * Reconcile AI findings with deterministic ones. Preserve disagreements.
 * Human-confirmed edits are never overwritten. AI suggestions cannot
 * establish confirmed facts. ML signals remain metadata or explicit
 * unconfirmed suggestions and never override evidence-backed findings.
 */
export interface AIvsRuleResult {
  merged: Finding[];
  disagreements: Array<{
    item: string;
    ruleLabel: Finding['label'];
    aiLabel: Finding['label'];
    sources: Source[];
  }>;
}

export function reconcileAIRule(
  ruleFindings: Finding[],
  aiFindings: Finding[],
  mlFindings: Finding[] = [],
): AIvsRuleResult {
  const merged = new Map<string, Finding>();
  const disagreements: AIvsRuleResult['disagreements'] = [];

  function put(f: Finding): void {
    const k = `${f.item.toLowerCase()}|${f.label}`;
    const existing = merged.get(k);
    if (!existing) {
      merged.set(k, f);
      return;
    }
    // Prefer the human-confirmed version.
    if (existing.source === 'human' && f.source !== 'human') return;
    if (f.source === 'human' && existing.source !== 'human') {
      merged.set(k, f);
      return;
    }
    // Merge quotes (deduplicated).
    const seen = new Set(existing.quotes.map((q) => `${q.start}:${q.end}:${q.text}`));
    const next = [...existing.quotes];
    for (const q of f.quotes) {
      const key = `${q.start}:${q.end}:${q.text}`;
      if (!seen.has(key)) {
        seen.add(key);
        next.push(q);
      }
    }
    merged.set(k, { ...existing, quotes: next });
  }

  for (const f of ruleFindings) put(f);

  // Local ML predictions are suggestions only. They may annotate an
  // existing deterministic finding, or appear in the explicit Not confirmed
  // section when no rule found the same item. They never establish facts.
  for (const f of mlFindings) {
    const existing = [...merged.values()].find(
      (m) => m.item.toLowerCase() === f.item.toLowerCase() && m.label !== 'ai_suggestion',
    );
    if (existing) {
      const currentLabels = existing.metadata?.mlLabels;
      const previousLabels = Array.isArray(currentLabels)
        ? currentLabels.filter((label): label is string => typeof label === 'string')
        : [];

      const existingKey = `${existing.item.toLowerCase()}|${existing.label}`;

      merged.set(existingKey, {
        ...existing,
        metadata: {
          ...(existing.metadata ?? {}),
          mlLabels: [...new Set([...previousLabels, f.label])],
          localNlp: f.metadata ?? {},
        },
      });
    } else if (f.label === 'ai_suggestion') {
      put(f);
    }
  }

  // Compare AI findings against the rule-derived merged result.
  for (const f of aiFindings) {
    const ruleKey = `${f.item.toLowerCase()}|confirmed`;
    const unclearKey = `${f.item.toLowerCase()}|unclear`;
    const ruleMatch = merged.get(ruleKey);
    const unclearMatch = merged.get(unclearKey);
    if (ruleMatch) {
      // Disagreement: AI says something different than the rule says.
      if (ruleMatch.label !== f.label) {
        disagreements.push({
          item: f.item,
          ruleLabel: ruleMatch.label,
          aiLabel: f.label,
          sources: [ruleMatch.source, f.source],
        });
      }
      put(f);
    } else if (unclearMatch) {
      if (unclearMatch.label !== f.label) {
        disagreements.push({
          item: f.item,
          ruleLabel: unclearMatch.label,
          aiLabel: f.label,
          sources: [unclearMatch.source, f.source],
        });
      }
      put(f);
    } else {
      put(f);
    }
  }

  return { merged: [...merged.values()], disagreements };
}
