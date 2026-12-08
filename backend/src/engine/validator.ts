import type { Finding, Quote, Source } from '../types.js';

/**
 * Evidence validator (V1-V6). No finding reaches the client without
 * passing validation.
 *
 * V1 Quote verification: a confirmed or unclear finding must have at
 *    least one quote that is a substring of its declared source.
 * V2 Quote quality: quote length 2..200, not punctuation- or
 *    stopword-only.
 * V3 Numeric grounding: numbers, dates, currencies, urls in a confirmed
 *    finding's summary must appear in supporting quotes.
 * V4 AI claim safeguards: AI findings claiming unsupported facts are
 *    downgraded or rejected.
 * V5 Safe rejection: invalid outputs are dropped with reason codes
 *    returned in metadata; rejected model text is never surfaced.
 * V6 Idempotence: validate(validate(x)) === validate(x).
 */

export interface ValidationResult {
  finding: Finding;
  /** Reasons the finding was downgraded or rejected. */
  reasons: string[];
  /** True if the finding is rejected entirely. */
  rejected: boolean;
}

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'or',
  'but',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'i',
  'you',
  'we',
  'they',
  'he',
  'she',
  'it',
  'this',
  'that',
  'these',
  'those',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'as',
  'by',
  'with',
  'from',
  'up',
  'down',
  'out',
  'over',
  'under',
]);

export interface ValidatorContext {
  original: string;
  replies: Record<string, string>;
}

function getSourceText(ctx: ValidatorContext, q: Quote): string | null {
  if (q.from === 'original') return ctx.original;
  if (q.from === 'reply' && q.replyId) return ctx.replies[q.replyId] ?? null;
  return null;
}

/** V1: quote must be a substring of its declared source, end-exclusive. */
export function verifyQuote(
  sourceText: string,
  quoteText: string,
  quoteStart: number,
  quoteEnd: number,
): boolean {
  if (quoteStart < 0 || quoteEnd > sourceText.length || quoteStart >= quoteEnd) {
    return false;
  }
  const actual = sourceText.slice(quoteStart, quoteEnd);
  if (actual !== quoteText) return false;
  return true;
}

/** V2: quote must be between 2 and 200 chars and not stopword-only. */
export function isAcceptableQuote(text: string): boolean {
  if (text.length < 2 || text.length > 200) return false;
  const stripped = text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  if (stripped.length === 0) return false;
  const tokens = stripped.split(/\s+/);
  let meaningful = 0;
  for (const t of tokens) {
    if (!STOPWORDS.has(t.toLowerCase())) meaningful++;
  }
  return meaningful >= 1;
}

const NUMBER_RE = /(?:\d{1,3}(?:[,\u00A0]\d{2,3})+|\d+)(?:\.\d+)?/g;
const CURRENCY_RE = /(?:\$\u00A0?\d|rs\.?\u00A0?\d|inr\u00A0?\d|₹\u00A0?\d|\$\d|usd\s?\d)/gi;
const URL_RE = /\bhttps?:\/\/\S+/gi;
const DATE_RE = /\b(?:20\d{2}|19\d{2}|[01]?\d[-/][0-3]?\d[-/]\d{2,4})\b/g;

interface Token {
  value: string;
}
function extractTokens(text: string): Token[] {
  const out: Token[] = [];
  for (const re of [NUMBER_RE, CURRENCY_RE, URL_RE, DATE_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      out.push({ value: m[0] });
    }
  }
  return out;
}

/** V3: numeric/dates/currency/URL tokens in a confirmed summary must appear in quotes. */
export function numericGrounding(summary: string, quoteTexts: string[]): boolean {
  const tokens = extractTokens(summary);
  if (tokens.length === 0) return true;
  const blob = quoteTexts.join(' ').toLowerCase();
  for (const t of tokens) {
    const v = t.value.trim().toLowerCase().replace(/\s+/g, '');
    if (v.length === 0) continue;
    if (!blob.includes(v)) return false;
  }
  return true;
}

/** Recompute quote offsets against the actual source text. */
export function recomputeQuote(
  sourceText: string,
  quoteText: string,
): { text: string; start: number; end: number } | null {
  if (quoteText.length === 0) return null;
  const idx = sourceText.indexOf(quoteText);
  if (idx === -1) return null;
  return { text: quoteText, start: idx, end: idx + quoteText.length };
}

export interface ValidateOptions {
  /** If true, AI sources with insufficient evidence are downgraded to ai_suggestion. */
  downgradeAI?: boolean;
}

/**
 * Apply V1..V6 to a finding. Returns the (possibly modified) finding
 * and the list of reasons it was downgraded or rejected.
 */
export function validateFinding(
  finding: Finding,
  ctx: ValidatorContext,
  options: ValidateOptions = { downgradeAI: true },
): ValidationResult {
  const reasons: string[] = [];
  let rejected = false;
  const out: Finding = { ...finding, quotes: [...finding.quotes] };

  const aiSource: Source = finding.source;
  const isAI = aiSource === 'local_llm' || aiSource === 'gemini' || aiSource === 'local_nlp';

  // Step 1: validate every quote's position against the actual source text.
  const verifiedQuotes: Quote[] = [];
  for (const q of out.quotes) {
    const sourceText = getSourceText(ctx, q);
    if (sourceText === null) {
      reasons.push('quote-source-missing');
      continue;
    }
    const recomputed = recomputeQuote(sourceText, q.text);
    if (!recomputed) {
      reasons.push('quote-not-found-in-source');
      continue;
    }
    if (!verifyQuote(sourceText, recomputed.text, recomputed.start, recomputed.end)) {
      reasons.push('quote-offset-mismatch');
      continue;
    }
    if (!isAcceptableQuote(recomputed.text)) {
      reasons.push('quote-quality-failed');
      continue;
    }
    verifiedQuotes.push({
      text: recomputed.text,
      start: recomputed.start,
      end: recomputed.end,
      from: q.from,
      replyId: q.replyId,
    });
  }
  out.quotes = verifiedQuotes;

  const needsQuote = out.label === 'confirmed' || out.label === 'unclear';
  if (needsQuote && out.quotes.length === 0) {
    if (isAI && options.downgradeAI) {
      // V4: AI claims without evidence downgrade to ai_suggestion.
      out.label = 'ai_suggestion';
      reasons.push('ai-no-evidence-downgraded');
    } else {
      rejected = true;
      reasons.push('missing-evidence');
    }
  }

  // V3 numeric grounding on confirmed findings.
  if (out.label === 'confirmed' && out.quotes.length > 0) {
    const quoteTexts = out.quotes.map((q) => q.text);
    if (!numericGrounding(out.summary, quoteTexts)) {
      if (isAI && options.downgradeAI) {
        out.label = 'ai_suggestion';
        reasons.push('numeric-grounding-failed-downgraded');
      } else {
        rejected = true;
        reasons.push('numeric-grounding-failed');
      }
    }
  }

  return { finding: out, reasons, rejected };
}

export interface ValidationReport {
  accepted: Finding[];
  rejected: number;
  reasons: Record<string, number>;
}

/**
 * Validate a list of findings. Returns accepted findings and aggregate
 * reasons. Rejected findings are never surfaced in the response.
 */
export function validateFindings(
  findings: Finding[],
  ctx: ValidatorContext,
  options?: ValidateOptions,
): ValidationReport {
  const accepted: Finding[] = [];
  const reasonCounts: Record<string, number> = {};
  for (const f of findings) {
    const result = validateFinding(f, ctx, options);
    for (const r of result.reasons) {
      reasonCounts[r] = (reasonCounts[r] ?? 0) + 1;
    }
    if (!result.rejected) accepted.push(result.finding);
  }
  return {
    accepted,
    rejected: findings.length - accepted.length,
    reasons: reasonCounts,
  };
}

/**
 * V6: validation is idempotent. validate(validate(x)) === validate(x).
 */
export function ensureIdempotent(): void {
  const original = 'hello world example';
  const ctx: ValidatorContext = { original, replies: {} };
  const base: Finding = {
    id: 'f1',
    item: 'pages',
    label: 'confirmed',
    summary: 'Pages are mentioned in the original text.',
    quotes: [{ text: 'hello world', start: 0, end: 11, from: 'original' }],
    source: 'rule',
  };
  const a = validateFinding(base, ctx);
  const b = validateFinding(a.finding, ctx);
  if (JSON.stringify(a.finding) !== JSON.stringify(b.finding)) {
    throw new Error('validator must be idempotent');
  }
}
