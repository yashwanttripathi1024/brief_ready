import type { DomainPack } from './index.js';

export const videoPack: DomainPack = {
  id: 'video',
  label: 'Video',
  checklist: [
    {
      key: 'length',
      label: 'Length',
      weight: 1.0,
      detectors: [/\b\d+\s*(sec|seconds?|s|min|minutes?|m)\b/i, /\bshort\b/i, /\blong\b/i],
      question: {
        text: 'What is the target video length?',
        choices: ['15s', '30s', '60s', '90s', '2-3 min', 'Other'],
        followUp: 'A specific duration helps us scope.',
      },
    },
    {
      key: 'platform',
      label: 'Platform',
      weight: 1.0,
      detectors: [
        /youtube/i,
        /instagram/i,
        /reels/i,
        /tiktok/i,
        /\bx\b/i,
        /\btwitter\b/i,
        /linkedin/i,
        /\bshorts\b/i,
      ],
      question: {
        text: 'Which platform(s) is the video for?',
        choices: ['YouTube', 'Instagram', 'TikTok', 'LinkedIn', 'X / Twitter', 'Other'],
        followUp: 'Different platforms have different formats.',
      },
    },
    {
      key: 'footage',
      label: 'Footage source',
      weight: 1.0,
      detectors: [/stock/i, /shoot/i, /drone/i, /\bbroll\b/i, /raw/i, /\bcamera\b/i],
      question: {
        text: 'Where will the footage come from?',
        choices: ['Stock', 'New shoot', 'Mix', 'Client provides'],
        followUp: 'Mention any specific scenes you want.',
      },
    },
    {
      key: 'styleReferences',
      label: 'Style references',
      weight: 0.9,
      detectors: [/like\s+that\s+video/i, /inspired\s+by/i, /reference/i, /\bvibe\b/i, /style/i],
      question: {
        text: 'Do you have any reference videos you like the style of?',
        choices: [],
        followUp: 'Share 1-3 reference links and what you like about each.',
      },
    },
    {
      key: 'music',
      label: 'Music / voice',
      weight: 0.8,
      detectors: [/music/i, /voiceover/i, /narration/i, /\bsong\b/i, /\bsound\b/i, /\bsfx\b/i],
      question: {
        text: 'Do you need music or voiceover?',
        choices: ['Music only', 'Voiceover only', 'Both', 'None'],
        followUp: 'If voiceover, who records it?',
      },
    },
    {
      key: 'deadline',
      label: 'Deadline',
      weight: 1.0,
      detectors: [
        /deadline/i,
        /\bby\s+[a-z]+\b/i,
        /\bbefore\s+[a-z]+\b/i,
        /\blaunch\b/i,
        /\bdelivery\b/i,
      ],
      question: {
        text: 'What is the target delivery date?',
        choices: [],
        followUp: 'A specific calendar date is most useful.',
      },
    },
    {
      key: 'budget',
      label: 'Budget',
      weight: 1.0,
      detectors: [/budget/i, /\$\s?\d/i, /inr/i, /rs\.?\s?\d/i, /\brupees\b/i],
      question: {
        text: 'What is your budget range?',
        choices: ['Under ₹10k', '₹10k-30k', '₹30k-1L', '₹1L+'],
        followUp: 'A rough range is fine at this stage.',
      },
    },
    {
      key: 'revisions',
      label: 'Revision rounds',
      weight: 0.9,
      detectors: [/revision/i, /\bchanges?\b/i, /\bedits?\b/i, /\brounds?\b/i],
      question: {
        text: 'How many revision rounds are included?',
        choices: ['1', '2', '3', 'Unlimited'],
        followUp: 'If unsure, two rounds is typical.',
      },
    },
  ],
  deliverableDetectors: [
    /\bvideo\b/i,
    /\breel\b/i,
    /\bad\b/i,
    /\bshort\b/i,
    /\bfilm\b/i,
    /\banimation\b/i,
  ],
  assetDetectors: [/\bfootage\b/i, /\bbroll\b/i, /\bmusic\b/i, /\bvoiceover\b/i, /\bscript\b/i],
};
