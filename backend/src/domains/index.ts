import { websitePack } from './website.js';
import { videoPack } from './video.js';

export interface ChecklistQuestion {
  text: string;
  choices?: string[];
  followUp: string;
}

export interface ChecklistItem {
  key: string;
  label: string;
  weight: number;
  detectors: RegExp[];
  question: ChecklistQuestion;
}

export interface DomainPack {
  id: 'website' | 'video';
  label: string;
  checklist: ChecklistItem[];
  deliverableDetectors: RegExp[];
  assetDetectors: RegExp[];
}

export const packs: Record<DomainPack['id'], DomainPack> = {
  website: websitePack,
  video: videoPack,
};

export function listPacks(): DomainPack[] {
  return [websitePack, videoPack];
}

export function resolveDomain(
  text: string,
  requested: 'auto' | 'website' | 'video',
): 'website' | 'video' {
  if (requested === 'website' || requested === 'video') return requested;
  let best: { id: 'website' | 'video'; score: number } = { id: 'website', score: 0 };
  for (const pack of listPacks()) {
    let score = 0;
    for (const re of pack.deliverableDetectors) {
      const m = text.match(re);
      if (m) score += m[0].length;
    }
    if (score > best.score) best = { id: pack.id, score };
  }
  return best.id;
}
