import type { DomainPack } from './index.js';

export const websitePack: DomainPack = {
  id: 'website',
  label: 'Website',
  checklist: [
    {
      key: 'pages',
      label: 'Pages / sections',
      weight: 1.0,
      detectors: [/home\s*page/i, /\bpages?\b/i, /\babout\b/i, /\bcontact\b/i, /\bsections?\b/i],
      question: {
        text: 'Which pages or sections should the site include?',
        choices: ['Home', 'About', 'Services', 'Contact', 'Blog', 'Other'],
        followUp: 'List the page names or sections you need.',
      },
    },
    {
      key: 'features',
      label: 'Features',
      weight: 1.0,
      detectors: [
        /contact\s*form/i,
        /\blogin\b/i,
        /\bauth(entication)?\b/i,
        /\bcart\b/i,
        /\bpayment\b/i,
        /\bsearch\b/i,
        /\bblog\b/i,
        /\bnewsletter\b/i,
        /\bsignup\b/i,
        /\bregister\b/i,
      ],
      question: {
        text: 'Which features should the site include?',
        choices: ['Contact form', 'Login', 'Cart', 'Payments', 'Search', 'Blog', 'Newsletter'],
        followUp: 'Describe any other features you need.',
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
        /\bgo live\b/i,
        /\bdelivery\b/i,
      ],
      question: {
        text: 'What is the target launch date?',
        choices: [],
        followUp: 'A specific calendar date is most useful.',
      },
    },
    {
      key: 'contentOwner',
      label: 'Content ownership',
      weight: 0.8,
      detectors: [/content/i, /copy/i, /writ(er|ing)/i, /photos?/i, /images?/i],
      question: {
        text: 'Who will provide the content (text, photos, etc.)?',
        choices: ['Client provides', 'Agency creates', 'Mixed'],
        followUp: 'List which content items you will provide and which you need help with.',
      },
    },
    {
      key: 'doneCriteria',
      label: 'Done criteria',
      weight: 1.0,
      detectors: [/done\s*criteria/i, /acceptance/i, /approve/i, /\bsign off\b/i, /\blive\b/i],
      question: {
        text: 'How will we know the project is done?',
        choices: [],
        followUp: 'Describe the conditions you consider the project complete.',
      },
    },
    {
      key: 'budget',
      label: 'Budget',
      weight: 1.0,
      detectors: [/budget/i, /\$\s?\d/i, /inr/i, /rs\.?\s?\d/i, /\brupees\b/i],
      question: {
        text: 'What is your budget range?',
        choices: ['Under ₹25k', '₹25k-75k', '₹75k-2L', '₹2L+'],
        followUp: 'A rough range is fine at this stage.',
      },
    },
    {
      key: 'references',
      label: 'References',
      weight: 0.9,
      detectors: [/like\s+.+\.com/i, /inspired\s+by/i, /similar\s+to/i, /reference/i, /example/i],
      question: {
        text: 'Do you have any websites you like visually or functionally?',
        choices: [],
        followUp: 'Share 1-3 reference links with what you like about each.',
      },
    },
    {
      key: 'hosting',
      label: 'Hosting / domain',
      weight: 0.8,
      detectors: [/hosting/i, /domain/i, /deploy/i, /vps/i, /\bssl\b/i, /cdn/i],
      question: {
        text: 'Do you have hosting and a domain ready?',
        choices: ['Yes', 'No, need help'],
        followUp: 'If yes, mention the provider.',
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
    /\bwebsite\b/i,
    /\bweb\s*site\b/i,
    /\bsite\b/i,
    /\blanding\s*page\b/i,
    /\bhomepage\b/i,
  ],
  assetDetectors: [/\bphotos?\b/i, /\bimages?\b/i, /\blogo\b/i, /\billustrations?\b/i, /\bcopy\b/i],
};
