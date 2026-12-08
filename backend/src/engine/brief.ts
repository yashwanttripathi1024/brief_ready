import type { ChecklistEntry, Finding, ScopeItem } from '../types.js';

export interface BriefSections {
  summary: string;
  confirmed: Finding[];
  unclear: Finding[];
  toBeConfirmed: Finding[];
  phase1: ScopeItem[];
  phase2: ScopeItem[];
  acceptance: ScopeItem[];
  notConfirmed: Finding[];
}

export interface BriefOptions {
  format: 'json' | 'markdown' | 'text';
}

/**
 * Build a structured brief from findings and scope items. AI suggestions
 * are kept in a separate section and never appear in the confirmed
 * sections.
 */
export function buildBrief(
  findings: Finding[],
  scope: ScopeItem[],
  checklist: ChecklistEntry[],
  summary: string,
  options: BriefOptions,
): string | BriefSections {
  const confirmed = findings.filter((f) => f.label === 'confirmed');
  const unclear = findings.filter((f) => f.label === 'unclear');
  const notConfirmed = findings.filter((f) => f.label === 'ai_suggestion');
  const toBeConfirmed = findings.filter((f) => f.label === 'missing' || f.label === 'unclear');
  const phase1 = scope.filter((s) => s.phase === 1);
  const phase2 = scope.filter((s) => s.phase === 2);
  const acceptance = scope.filter((s) => !!s.acceptance);

  const sections: BriefSections = {
    summary,
    confirmed,
    unclear,
    toBeConfirmed,
    phase1,
    phase2,
    acceptance,
    notConfirmed,
  };

  if (options.format === 'json') return sections;
  if (options.format === 'markdown') return renderMarkdown(sections, checklist);
  return renderText(sections, checklist);
}

function renderMarkdown(s: BriefSections, checklist: ChecklistEntry[]): string {
  const lines: string[] = [];
  lines.push('# Brief');
  lines.push('');
  lines.push('## Summary');
  lines.push(s.summary);
  lines.push('');
  lines.push('## Confirmed');
  if (s.confirmed.length === 0) {
    lines.push('_No confirmed items yet._');
  } else {
    for (const f of s.confirmed) {
      lines.push(`- **${f.item}**: ${f.summary}`);
      for (const q of f.quotes) {
        lines.push(`  > "${q.text}"`);
      }
    }
  }
  lines.push('');
  lines.push('## Unclear');
  if (s.unclear.length === 0) {
    lines.push('_No unclear items._');
  } else {
    for (const f of s.unclear) {
      lines.push(`- **${f.item}**: ${f.summary}`);
      for (const q of f.quotes) {
        lines.push(`  > "${q.text}"`);
      }
    }
  }
  lines.push('');
  lines.push('## To Be Confirmed');
  if (s.toBeConfirmed.length === 0) {
    lines.push('_None._');
  } else {
    for (const f of s.toBeConfirmed) {
      lines.push(`- **${f.item}**: ${f.summary}`);
    }
  }
  lines.push('');
  lines.push('## Phase 1');
  if (s.phase1.length === 0) {
    lines.push('_No items in phase 1._');
  } else {
    for (const it of s.phase1) lines.push(`- ${it.title} (${it.level})`);
  }
  lines.push('');
  lines.push('## Phase 2');
  if (s.phase2.length === 0) {
    lines.push('_No items in phase 2._');
  } else {
    for (const it of s.phase2) lines.push(`- ${it.title} (${it.level})`);
  }
  lines.push('');
  lines.push('## Acceptance criteria');
  if (s.acceptance.length === 0) {
    lines.push('_Not supplied._');
  } else {
    for (const it of s.acceptance) lines.push(`- **${it.title}**: ${it.acceptance}`);
  }
  lines.push('');
  lines.push('## Not confirmed');
  if (s.notConfirmed.length === 0) {
    lines.push('_No AI suggestions._');
  } else {
    for (const f of s.notConfirmed) lines.push(`- ${f.item}: ${f.summary}`);
  }
  lines.push('');
  lines.push('## Checklist');
  for (const e of checklist) lines.push(`- [${e.status === 'settled' ? 'x' : ' '}] ${e.label}`);
  lines.push('');
  return lines.join('\n');
}

function renderText(s: BriefSections, checklist: ChecklistEntry[]): string {
  const lines: string[] = [];
  lines.push('SUMMARY');
  lines.push(s.summary);
  lines.push('');
  lines.push('CONFIRMED');
  for (const f of s.confirmed) {
    lines.push(`- ${f.item}: ${f.summary}`);
    for (const q of f.quotes) lines.push(`  "${q.text}"`);
  }
  lines.push('');
  lines.push('UNCLEAR');
  for (const f of s.unclear) {
    lines.push(`- ${f.item}: ${f.summary}`);
    for (const q of f.quotes) lines.push(`  "${q.text}"`);
  }
  lines.push('');
  lines.push('TO BE CONFIRMED');
  for (const f of s.toBeConfirmed) lines.push(`- ${f.item}: ${f.summary}`);
  lines.push('');
  lines.push('PHASE 1');
  for (const it of s.phase1) lines.push(`- ${it.title}`);
  lines.push('');
  lines.push('PHASE 2');
  for (const it of s.phase2) lines.push(`- ${it.title}`);
  lines.push('');
  lines.push('NOT CONFIRMED');
  for (const f of s.notConfirmed) lines.push(`- ${f.item}: ${f.summary}`);
  lines.push('');
  lines.push('CHECKLIST');
  for (const e of checklist) lines.push(`- ${e.status}: ${e.label}`);
  return lines.join('\n');
}

/**
 * A copy-ready client message containing the highest-priority questions.
 */
export function clientMessage(topQuestions: Array<{ item: string; text: string }>): string {
  if (topQuestions.length === 0) return 'No outstanding questions at this moment.';
  const lines: string[] = ['Hi, a few quick questions so we can confirm the brief:'];
  for (const q of topQuestions) lines.push(`- ${q.text}`);
  lines.push('Thanks!');
  return lines.join('\n');
}
