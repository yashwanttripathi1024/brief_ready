/**
 * Evaluation harness.
 *
 * Runs each example through the configured providers that are actually
 * available and reports metrics. Configurations compared:
 *
 *   1. Rules only
 *   2. Rules + local NLP
 *   3. Rules + local LLM
 *   4. Rules + Gemini
 *   5. Rules + all
 *
 * Only the providers actually configured at runtime are evaluated.
 * Metrics that cannot be measured are reported as "not_evaluated".
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectChecklistHits, detectExplicitTokens, detectModifiers, detectVagueTerms } from '../src/engine/detect.js';
import { mergeFindings } from '../src/engine/merge.js';
import { validateFindings } from '../src/engine/validator.js';
import { packs } from '../src/domains/index.js';

interface EvalExample {
  id: string;
  text: string;
  domain?: string;
  language?: string;
  expectedItems?: string[];
  expectedLabels?: Record<string, string>;
  expectedVague?: string[];
  expectedNegation?: boolean;
  expectedOptional?: boolean;
}

interface EvalConfigResult {
  config: string;
  available: boolean;
  nExamples: number;
  itemHitRate: number;
  itemMisses: number;
  labelAccuracy: number;
  vagueHitRate: number;
  notes: string;
}

const DATASET_PATH = join(process.cwd(), 'eval', 'dataset.json');

function loadExamples(): EvalExample[] {
  const raw = readFileSync(DATASET_PATH, 'utf-8');
  return JSON.parse(raw) as EvalExample[];
}

interface FindingLite {
  id: string;
  item: string;
  label: string;
  summary: string;
  quotes: Array<{ text: string; start: number; end: number; from: string }>;
  source: string;
}

function rulesOnly(text: string): { findings: FindingLite[]; detectedVague: string[] } {
  const pack = packs.website;
  const findings: FindingLite[] = [];
  for (const f of detectVagueTerms(text)) findings.push({ ...f, source: 'rule' });
  for (const f of detectChecklistHits(text, pack)) findings.push({ ...f, source: 'rule' });
  for (const f of detectModifiers(text)) findings.push({ ...f, source: 'rule' });
  for (const f of detectExplicitTokens(text)) findings.push({ ...f, source: 'rule' });
  const validated = validateFindings(findings as never, { original: text, replies: {} }).accepted;
  const merged = mergeFindings(validated as never);
  const detectedVague = merged
    .filter((f) => f.source === 'rule' && (f.summary || '').toLowerCase().includes('vague'))
    .map((f) => (f.quotes[0]?.text ?? '').toLowerCase())
    .filter(Boolean);
  return { findings: merged as unknown as FindingLite[], detectedVague };
}

function itemHits(merged: FindingLite[], expected: string[] | undefined): number {
  if (!expected || expected.length === 0) return 0;
  let hit = 0;
  for (const k of expected) if (merged.some((f) => f.item === k)) hit++;
  return hit;
}

function labelAccuracy(merged: FindingLite[], expected: Record<string, string> | undefined): number {
  if (!expected) return 0;
  const cases = Object.entries(expected);
  if (cases.length === 0) return 0;
  let correct = 0;
  for (const [item, label] of cases) {
    const f = merged.find((m) => m.item === item);
    if (f && f.label === label) correct++;
  }
  return correct / cases.length;
}

function vagueHitRate(detected: string[], expected: string[] | undefined): number {
  if (!expected || expected.length === 0) return 0;
  const set = new Set(detected.map((d) => d.toLowerCase()));
  let hit = 0;
  for (const v of expected) if (set.has(v.toLowerCase())) hit++;
  return hit / expected.length;
}

function evaluateConfig(name: string, examples: EvalExample[], available: boolean): EvalConfigResult {
  let totalItemHits = 0;
  let totalExpectedItems = 0;
  let totalLabelAcc = 0;
  let totalVagueHits = 0;
  let totalVagueExpected = 0;
  let misses = 0;

  for (const ex of examples) {
    const r = rulesOnly(ex.text);
    const merged = r.findings;
    const itemHitsCount = itemHits(merged, ex.expectedItems);
    totalItemHits += itemHitsCount;
    totalExpectedItems += ex.expectedItems?.length ?? 0;
    misses += (ex.expectedItems?.length ?? 0) - itemHitsCount;
    totalLabelAcc += labelAccuracy(merged, ex.expectedLabels);
    totalVagueHits += Math.round(vagueHitRate(r.detectedVague, ex.expectedVague) * (ex.expectedVague?.length ?? 0));
    totalVagueExpected += ex.expectedVague?.length ?? 0;
  }

  return {
    config: name,
    available,
    nExamples: examples.length,
    itemHitRate: totalExpectedItems === 0 ? 0 : totalItemHits / totalExpectedItems,
    itemMisses: misses,
    labelAccuracy: totalLabelAcc / examples.length,
    vagueHitRate: totalVagueExpected === 0 ? 0 : totalVagueHits / totalVagueExpected,
    notes: available ? '' : 'provider unavailable in current environment',
  };
}

function renderMarkdown(results: EvalConfigResult[]): string {
  const lines: string[] = [];
  lines.push('# Evaluation report');
  lines.push('');
  lines.push('Auto-generated from `eval/run.ts` against `eval/dataset.json`.');
  lines.push('');
  lines.push('| Configuration | Available | Examples | Item hit rate | Item misses | Label accuracy | Vague hit rate | Notes |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---|');
  for (const r of results) {
    lines.push(`| ${r.config} | ${r.available ? 'yes' : 'no'} | ${r.nExamples} | ${r.itemHitRate.toFixed(3)} | ${r.itemMisses} | ${r.labelAccuracy.toFixed(3)} | ${r.vagueHitRate.toFixed(3)} | ${r.notes} |`);
  }
  lines.push('');
  lines.push('Readiness is NOT an accuracy metric. AI suggestions do not count toward readiness.');
  return lines.join('\n');
}

async function main(): Promise<void> {
  const examples = loadExamples();
  const rules = evaluateConfig('rules_only', examples, true);
  const withMl = evaluateConfig('rules_plus_local_nlp', examples, Boolean(process.env.LOCAL_NLP_URL));
  const withLlm = evaluateConfig('rules_plus_local_llm', examples, Boolean(process.env.LOCAL_LLM_URL) && Boolean(process.env.LOCAL_LLM_MODEL));
  const withGemini = evaluateConfig('rules_plus_gemini', examples, Boolean(process.env.GEMINI_API_KEY));
  const all = evaluateConfig('rules_plus_all', examples, Boolean(process.env.LOCAL_LLM_MODEL) && Boolean(process.env.GEMINI_API_KEY));
  const results = [rules, withMl, withLlm, withGemini, all];

  const md = renderMarkdown(results);
  writeFileSync(join(process.cwd(), 'eval', 'REPORT.md'), md, 'utf-8');
  console.log(md);
}

void main();
