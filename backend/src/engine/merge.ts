import type { Finding, Label, Quote, Source } from '../types.js';
import { validateFindings } from './validator.js';

const LABEL_PRIORITY: Record<Label, number> = {
  confirmed: 0,
  unclear: 1,
  missing: 2,
  ai_suggestion: 3,
};

const SOURCE_PRIORITY: Record<Source, number> = {
  human: 0,
  rule: 1,
  local_llm: 2,
  gemini: 3,
  groq: 3,
  local_nlp: 4,
};

function quoteFingerprint(q: Quote): string {
  return `${q.from}:${q.start}:${q.end}:${q.text}`;
}

function canonicalItem(item: string): string {
  return item.trim().toLowerCase();
}

/**
 * Merge findings by item and overlapping evidence. Lower label priority
 * wins. Equal label priority: lower source priority wins. Equal source
 * priority: earlier original offset wins. Stable ordering otherwise.
 *
 * Deduplicates findings whose item, label and quote set are equivalent.
 */
export function mergeFindings(findings: Finding[]): Finding[] {
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const k = canonicalItem(f.item);
    const arr = groups.get(k);
    if (arr) arr.push(f);
    else groups.set(k, [f]);
  }

  const out: Finding[] = [];
  for (const arr of groups.values()) {
    arr.sort((a, b) => {
      const lp = LABEL_PRIORITY[a.label] - LABEL_PRIORITY[b.label];
      if (lp !== 0) return lp;
      const sp = SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
      if (sp !== 0) return sp;
      const ao = a.quotes[0]?.start ?? 0;
      const bo = b.quotes[0]?.start ?? 0;
      return ao - bo;
    });

    const seen = new Set<string>();
    for (const f of arr) {
      const fp = `${canonicalItem(f.item)}|${f.label}|${f.quotes.map(quoteFingerprint).join(',')}`;
      if (seen.has(fp)) continue;
      seen.add(fp);
      out.push(f);
    }
  }

  // Final deterministic sort: label priority, then offset, then source.
  out.sort((a, b) => {
    const lp = LABEL_PRIORITY[a.label] - LABEL_PRIORITY[b.label];
    if (lp !== 0) return lp;
    const ao = a.quotes[0]?.start ?? 0;
    const bo = b.quotes[0]?.start ?? 0;
    if (ao !== bo) return ao - bo;
    return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
  });

  return out;
}

/**
 * Recompute findings against an incoming state: drop findings that don't
 * pass validation against the original or stored replies, and merge.
 */
export function recomputeFromState(
  findings: Finding[],
  original: string,
  replies: Array<{ id: string; text: string }>,
): Finding[] {
  const replyMap: Record<string, string> = {};
  for (const r of replies) replyMap[r.id] = r.text;
  const report = validateFindings(findings, { original, replies: replyMap });
  return mergeFindings(report.accepted);
}
