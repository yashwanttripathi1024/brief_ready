import type { Finding, Quote } from '../types.js';
import type { DomainPack } from '../domains/index.js';
import { vagueEn, type VagueTerm } from '../lexicon/vague.en.js';
import { vagueHinglish } from '../lexicon/vague.hinglish.js';
import { findAllNormalized, normalize } from './normalize.js';

const ALL_VAGUE: VagueTerm[] = [...vagueEn, ...vagueHinglish];

/** Detect exact phrase matches for a single vague term using normalized matching. */
export function detectVagueTerms(
  original: string,
  replyText?: string,
  replyId?: string,
): Finding[] {
  const sourceText = replyText ?? original;
  const from: Quote['from'] = replyText ? 'reply' : 'original';
  const norm = normalize(sourceText);
  const findings: Finding[] = [];

  for (const vt of ALL_VAGUE) {
    const slices = findAllNormalized(sourceText, norm, vt.term);
    if (slices.length === 0) continue;
    const quotes: Quote[] = slices.map((s) => ({
      text: s.text,
      start: s.start,
      end: s.end,
      from,
      ...(replyId ? { replyId } : {}),
    }));
    findings.push({
      id: `vague-${vt.kind}-${quotes[0]?.start ?? 0}`,
      item: vt.kind === 'schedule' || vt.kind === 'rework' ? 'deadline' : 'references',
      label: 'unclear',
      summary: `Vague expression: "${vt.term}" - ${vt.note}`,
      quotes,
      source: 'rule',
      risk: vt.kind,
    });
  }
  return findings;
}

/**
 * Run a regex against the normalized text and produce original-text slices.
 * Handles the common case where the regex uses word boundaries, optional
 * whitespace, or simple character classes.
 */
function regexSlices(
  sourceText: string,
  norm: ReturnType<typeof normalize>,
  re: RegExp,
): Array<{ text: string; start: number; end: number }> {
  const out: Array<{ text: string; start: number; end: number }> = [];
  // Reset lastIndex on the passed regex by cloning flags.
  const matcher = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  matcher.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = matcher.exec(norm.normalized)) !== null) {
    const idx = m.index;
    const slice = norm.indexMap;
    if (idx < 0 || idx >= slice.length) break;
    const last = idx + m[0].length;
    if (last > slice.length) break;
    const startOrig = slice[idx];
    const endOrigBase = slice[last - 1];
    if (startOrig === undefined || endOrigBase === undefined) break;
    out.push({
      text: sourceText.slice(startOrig, endOrigBase + 1),
      start: startOrig,
      end: endOrigBase + 1,
    });
    if (m[0].length === 0) matcher.lastIndex++;
  }
  return out;
}

/** Detect checklist item hits using the domain pack detectors. */
export function detectChecklistHits(
  original: string,
  pack: DomainPack,
  replyText?: string,
  replyId?: string,
): Finding[] {
  const sourceText = replyText ?? original;
  const from: Quote['from'] = replyText ? 'reply' : 'original';
  const norm = normalize(sourceText);
  const findings: Finding[] = [];

  for (const item of pack.checklist) {
    for (const re of item.detectors) {
      const slices = regexSlices(sourceText, norm, re);
      if (slices.length === 0) continue;
      const quotes: Quote[] = slices.map((s) => ({
        text: s.text,
        start: s.start,
        end: s.end,
        from,
        ...(replyId ? { replyId } : {}),
      }));
      findings.push({
        id: `check-${item.key}-${quotes[0]?.start ?? 0}`,
        item: item.key,
        label: 'confirmed',
        summary: `${item.label} signal: "${quotes[0]?.text ?? ''}"`,
        quotes,
        source: 'rule',
      });
    }
  }
  return findings;
}

/** Phrase form for modifier matching. */
const NEGATION_PHRASE = 'not';
const CONDITION_PHRASE = 'if';
const OPTIONAL_PHRASE = 'maybe';

/** Detect simple negation/condition/optional modifiers. */
export function detectModifiers(original: string, replyText?: string, replyId?: string): Finding[] {
  const sourceText = replyText ?? original;
  const from: Quote['from'] = replyText ? 'reply' : 'original';
  const norm = normalize(sourceText);
  const findings: Finding[] = [];

  const push = (key: string, phrase: string, label: Finding['label'], summary: string): void => {
    const slices = findAllNormalized(sourceText, norm, phrase);
    if (slices.length === 0) return;
    findings.push({
      id: `mod-${key}-${slices[0]?.start ?? 0}`,
      item: key,
      label,
      summary,
      quotes: slices.map((s) => ({
        text: s.text,
        start: s.start,
        end: s.end,
        from,
        ...(replyId ? { replyId } : {}),
      })),
      source: 'rule',
    });
  };

  push('negation', NEGATION_PHRASE, 'confirmed', 'Negation present; verify polarity.');
  push('conditions', CONDITION_PHRASE, 'unclear', 'Conditional clause; verify trigger.');
  push(
    'optional',
    OPTIONAL_PHRASE,
    'unclear',
    'Optional / nice-to-have language; treat as optional scope.',
  );

  return findings;
}

/** Detect explicit numbers, dates, currencies, and URLs. */
export function detectExplicitTokens(
  original: string,
  replyText?: string,
  replyId?: string,
): Finding[] {
  const sourceText = replyText ?? original;
  const from: Quote['from'] = replyText ? 'reply' : 'original';
  const findings: Finding[] = [];

  const NUMBER_RE = /(?:\d{1,3}(?:[,\u00A0]\d{2,3})+|\d+(?:\.\d+)?)/g;
  const DATE_RE = /\b(?:\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|20\d{2}|19\d{2})\b/g;
  const CURRENCY_RE =
    /(?:\$\s?\d[\d,.]*|rs\.?\s?\d[\d,.]*|inr\s?\d[\d,.]*|₹\s?\d[\d,.]*|usd\s?\d[\d,.]*)/gi;
  const URL_RE = /\bhttps?:\/\/[^\s]+/gi;

  const push = (item: string, re: RegExp, label: Finding['label'], summaryPrefix: string): void => {
    re.lastIndex = 0;
    const matches = Array.from(sourceText.matchAll(re));
    if (matches.length === 0) return;
    const quotes: Quote[] = matches.map((m) => ({
      text: m[0],
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
      from,
      ...(replyId ? { replyId } : {}),
    }));
    findings.push({
      id: `tok-${item}-${quotes[0]?.start ?? 0}`,
      item,
      label,
      summary: `${summaryPrefix}: ${quotes.map((q) => q.text).join(', ')}`,
      quotes,
      source: 'rule',
    });
  };

  push('deadline', DATE_RE, 'unclear', 'Date or year mentioned');
  push('budget', CURRENCY_RE, 'unclear', 'Currency amount mentioned');
  push('references', URL_RE, 'confirmed', 'URL referenced');
  push('length', NUMBER_RE, 'unclear', 'Number mentioned (verify item context)');

  return findings;
}
