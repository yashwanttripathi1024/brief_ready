import type { VagueTerm } from './vague.en.js';

/**
 * Hinglish (Hindi-English mixed) vague expressions. Multi-word aware
 * Unicode-safe matching against the normalized input.
 */
export const vagueHinglish: VagueTerm[] = [
  { term: 'jaldi', kind: 'schedule', note: 'Vague timing' },
  { term: 'jaldi se', kind: 'schedule', note: 'Vague timing' },
  { term: 'jaldi jaldi', kind: 'schedule', note: 'Vague timing' },
  { term: 'abhi', kind: 'schedule', note: 'Vague timing' },
  { term: 'kal tak', kind: 'schedule', note: 'Specific date preferred' },
  { term: 'parso tak', kind: 'schedule', note: 'Specific date preferred' },
  { term: 'mast', kind: 'style', note: 'Subjective' },
  { term: 'badhiya', kind: 'style', note: 'Subjective' },
  { term: 'ekdum clean', kind: 'style', note: 'No style reference' },
  { term: 'ekdum mast', kind: 'style', note: 'Subjective' },
  { term: 'ekdum', kind: 'style', note: 'Vague intensifier' },
  { term: 'simple sa', kind: 'style', note: 'Could mean many things' },
  { term: 'acha sa', kind: 'style', note: 'Subjective' },
  { term: 'accha sa', kind: 'style', note: 'Subjective' },
  { term: 'sasta', kind: 'budget', note: 'No budget reference' },
  { term: 'mehnga', kind: 'budget', note: 'No budget reference' },
  { term: 'kam budget', kind: 'budget', note: 'No budget reference' },
  { term: 'zyada', kind: 'rework', note: 'Vague quantity' },
  { term: 'thoda', kind: 'rework', note: 'Vague quantity' },
  { term: 'ekdum viral', kind: 'reach', note: 'Unverifiable outcome' },
  { term: 'logo ko pasand aaye', kind: 'reach', note: 'Unverifiable outcome' },
  { term: 'desi style', kind: 'style', note: 'No style reference' },
];
