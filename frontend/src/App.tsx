import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  ArrowRight, ArrowUpRight, Check, CheckCircle2, CircleHelp, CircleMinus,
  ClipboardCopy, Coffee, Copy, Download, Dumbbell, FileText, Gauge, GripVertical, Layers3, Mail,
  Menu, MessageCircle, PanelsTopLeft, Plus, RotateCcw, Search, Send, Sparkles, X,
} from 'lucide-react';
import {
  analyzeBrief, generateBrief, submitReply, updateScope,
  type AnalyzeResponse, type BackendFinding, type BackendLabel,
  type BackendQuestion, type BackendScopeItem, type BackendState,
} from './api';

type View = 'landing' | 'overview' | 'analyze' | 'findings' | 'questions' | 'scope' | 'final';
type FindingType = 'Confirmed' | 'Unclear' | 'Missing' | 'AI Suggestion';
type Finding = { id: string; type: FindingType; title: string; detail: string; quote?: string; source?: string };
type Question = { id: string; text: string; reason: string; answered: boolean; answer?: string; findingId?: string };
type ScopeColumn = 'decision' | 'phase1' | 'phase2';
type ScopeItem = { id: string; title: string; note: string; status: FindingType; column: ScopeColumn; backendId?: string };

const sampleBrief = 'We need a modern website for our coffee brand. It should look premium and work really well on phones. We need it quickly, ideally in a couple of weeks. Customers should be able to browse our coffees and order online. Make the checkout simple. We also want some way to manage products ourselves.';

const labelToType: Record<BackendLabel, FindingType> = {
  confirmed: 'Confirmed', unclear: 'Unclear', missing: 'Missing', ai_suggestion: 'AI Suggestion',
};

const initialFindings: Finding[] = [
  { id: '1', type: 'Confirmed', title: 'Mobile-friendly experience', detail: 'The client explicitly requires the website to work well on phones.', quote: 'work really well on phones.', source: 'Client message · sentence 2' },
  { id: '2', type: 'Confirmed', title: 'Product browsing', detail: 'Customers must be able to browse the coffee range.', quote: 'Customers should be able to browse our coffees', source: 'Client message · sentence 3' },
  { id: '3', type: 'Unclear', title: 'Modern and premium visual direction', detail: 'Subjective descriptions need visual references or brand guidelines.', quote: 'a modern website… It should look premium', source: 'Client message · sentences 1–2' },
  { id: '4', type: 'Unclear', title: 'Delivery timeline', detail: 'A couple of weeks is mentioned, but the launch date and priorities are not defined.', quote: 'quickly, ideally in a couple of weeks', source: 'Client message · sentence 3' },
  { id: '5', type: 'Missing', title: 'Payment and fulfilment details', detail: 'Payment methods, shipping rules, and delivery areas have not been specified.' },
  { id: '6', type: 'Missing', title: 'Product management permissions', detail: 'The roles, editable fields, and access rules for product management are not defined.' },
  { id: '7', type: 'AI Suggestion', title: 'Lightweight product admin', detail: 'A protected product-management area may help. This proposal still needs client approval.' },
];

const initialQuestions: Question[] = [
  { id: 'q1', findingId: '3', text: 'Can you share 2–3 websites that represent “modern” and “premium” to you?', reason: 'Turns subjective design language into visual references.', answered: false },
  { id: 'q2', findingId: '4', text: 'What exact date do you need the first release, and which features are essential for that date?', reason: 'Clarifies the deadline and separates launch-critical work.', answered: false },
  { id: 'q3', findingId: '5', text: 'Which payment methods and delivery areas should the checkout support?', reason: 'Defines checkout and fulfilment requirements before implementation.', answered: false },
];

const heroPhrases = [
  { id: 'modern', type: 'Unclear' as FindingType, title: '“Modern” direction', detail: 'The term needs visual references, brand guidelines, or examples before design begins.', question: 'Can you share 2–3 websites that feel modern to you?' },
  { id: 'browse', type: 'Unclear' as FindingType, title: 'Product discovery details', detail: 'Browsing and online ordering are requested, but product categories, variants and filters are not specified.', question: 'Which product categories, variants and filters should customers be able to browse?' },
  { id: 'quickly', type: 'Unclear' as FindingType, title: 'Delivery timeline', detail: '“Quickly” is not a usable deadline. A date and launch priorities are still needed.', question: 'What is the target launch date, and what must be ready first?' },
  { id: 'checkout', type: 'Missing' as FindingType, title: 'Checkout requirements', detail: 'A simple checkout is requested, but supported payment methods are not specified.', question: 'Which payment methods should customers be able to use?' },
];

function getCounts(findings: Finding[]) {
  const confirmed = findings.filter((item) => item.type === 'Confirmed').length;
  const unclear = findings.filter((item) => item.type === 'Unclear').length;
  const missing = findings.filter((item) => item.type === 'Missing').length;
  const ai = findings.filter((item) => item.type === 'AI Suggestion').length;
  const total = findings.length;
  const open = unclear + missing;
  const readinessBase = confirmed + unclear + missing;
  return { confirmed, unclear, missing, ai, total, open, readiness: readinessBase ? Math.round((confirmed / readinessBase) * 100) : 0 };
}

function mapFindings(items: BackendFinding[]): Finding[] {
  return items.map((item) => ({
    id: item.id,
    type: labelToType[item.label] ?? 'Unclear',
    title: item.item.replace(/([A-Z])/g, ' $1').replace(/^./, (value) => value.toUpperCase()),
    detail: item.summary,
    quote: item.quotes?.[0]?.text,
    source: item.source || undefined,
  }));
}

function mapQuestions(items: BackendQuestion[], replies: BackendState['replies']): Question[] {
  return items.map((item) => {
    const reply = replies.find((candidate) => candidate.questionId === item.id);
    return { id: item.id, findingId: item.item, text: item.text, reason: item.reason || 'This detail affects the agreed project scope.', answered: Boolean(reply), answer: reply?.text };
  });
}

function questionsFromFindings(findings: Finding[]): Question[] {
  return findings.filter((item) => item.type === 'Unclear' || item.type === 'Missing').map((item) => ({
    id: 'local-' + item.id,
    findingId: item.id,
    text: item.type === 'Unclear' ? 'Could you clarify ' + item.title.toLowerCase() + '?' : 'Could you confirm the details for ' + item.title.toLowerCase() + '?',
    reason: item.detail,
    answered: false,
  }));
}

function buildScopeItems(findings: Finding[], backendItems: BackendScopeItem[] = []): ScopeItem[] {
  return findings.map((finding) => {
    const match = backendItems.find((item) => item.findingIds?.includes(finding.id) || item.title.toLowerCase() === finding.title.toLowerCase());
    const fallbackColumn: ScopeColumn = finding.type === 'Confirmed' ? 'phase1' : finding.type === 'AI Suggestion' ? 'phase2' : 'decision';
    return {
      id: finding.id,
      title: finding.title,
      note: match?.acceptance || finding.detail,
      status: finding.type,
      column: match ? (match.phase === 1 ? 'phase1' : 'phase2') : fallbackColumn,
      backendId: match?.id,
    };
  });
}

function StatusChip({ status }: { status: FindingType }) {
  const Icon = status === 'Confirmed' ? CheckCircle2 : status === 'Unclear' ? CircleHelp : status === 'Missing' ? CircleMinus : Sparkles;
  return <span className={'chip chip-' + status.toLowerCase().replace(' ', '-') }><Icon size={14} aria-hidden="true" />{status === 'AI Suggestion' ? 'AI suggestion' : status}</span>;
}

function StatusDot({ status }: { status: FindingType }) {
  return <span className={'status-dot status-dot-' + status.toLowerCase().replace(' ', '-')} aria-hidden="true" />;
}

function Brand({ onClick }: { onClick: () => void }) {
  return <button className="brand" onClick={onClick} aria-label="BriefReady home">
    <svg className="brand-mark" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <rect width="34" height="34" rx="9" fill="currentColor" />
      <path d="M8 10h18M8 16h11" stroke="#F6F2EC" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M9 23l5 4 12-12" fill="none" stroke="#E0685C" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    <span>BriefReady</span>
  </button>;
}


const VAGUE = /\b(modern|premium|quickly|simple|soon|some|easy|nice)\b/gi;
function quickScan(value: string) {
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const vague = [...new Set((value.match(VAGUE) ?? []).map((word) => word.toLowerCase()))];
  return { words, vague };
}

type FlowStep = { title: string; text: string; color?: string };
function FlowLine({ steps, compact = false, activeStep }: { steps: FlowStep[]; compact?: boolean; activeStep?: number }) {
  const ref = useRef<HTMLOListElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.12 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <ol ref={ref} className={'flow-line' + (compact ? ' compact' : '') + (visible ? ' visible' : '') + (activeStep !== undefined ? ' is-progress' : '')}>
      <span className="flow-line-track" aria-hidden="true" />
      <span className="flow-line-progress" aria-hidden="true" />
      {steps.map((step, index) => {
        const completed = activeStep !== undefined && index < activeStep;
        const current = activeStep === index;
        return <li className={'flow-step' + (completed ? ' complete' : '') + (current ? ' current' : '')} key={step.title}>
          <span className="flow-step-index" style={{ background: step.color ?? 'var(--accent)' }} aria-hidden="true">{completed ? '✓' : index + 1}</span>
          <div className="flow-step-copy"><h3>{step.title}</h3><p>{step.text}</p></div>
        </li>;
      })}
    </ol>
  );
}

type KpiKind = 'ring' | 'dash' | 'gap' | 'orbit';
function Kpi({ label, value, total, color, kind, onClick, active = false }: {
  label: string; value: number; total: number; color: string; kind: KpiKind; onClick?: () => void; active?: boolean;
}) {
  const className = 'kpi' + (onClick ? ' is-clickable' : '') + (active ? ' active' : '');
  const content = <>
    <svg viewBox="0 0 76 76" data-kind={kind} role="img" aria-label={label + ': ' + value + ' of ' + total}>
      <circle cx="38" cy="38" r="29" fill={color} stroke={color} strokeWidth="1" />
      <text x="38" y="44" textAnchor="middle">{value}</text>
    </svg>
    <span className="kpi-copy"><strong>{label}</strong><small>{value} of {total}</small></span>
  </>;
  return onClick
    ? <button type="button" className={className} onClick={onClick} aria-pressed={active} style={{ borderTopColor: color }}>{content}</button>
    : <div className={className} style={{ borderTopColor: color }}>{content}</div>;
}

type ChecklistEntry = { id: string; title: string; detail: string; done: boolean; question?: string; status?: FindingType };
function Checklist({ title, items, emptyText, onAddQuestion }: {
  title: string; items: ChecklistEntry[]; emptyText: string; onAddQuestion?: (id: string) => void;
}) {
  return <section className={"checklist-group " + (title.includes("Phase 2") ? "checklist-phase2" : title.includes("To decide") ? "checklist-decisions" : "checklist-agreed")}>
    <div className="checklist-heading"><h3>{title}</h3><span>{items.length}</span></div>
    <ul className="checklist-list">
      {items.length ? items.map((item) => <li key={item.id}>
        <details>
          <summary><span className={'checklist-mark' + (item.done ? ' done' : '') + (item.status ? ' status-' + item.status.toLowerCase().replace(' ', '-') : '')} aria-hidden="true">{item.done ? '✓' : '○'}</span><span className="checklist-title">{item.title}</span><span className="checklist-expand" aria-hidden="true">+</span></summary>
          <div className="checklist-detail">
            <p>{item.detail}</p>
            {item.question ? <p className="checklist-question"><strong>Question:</strong> {item.question}</p> : !item.done ? <div className="checklist-no-question"><span>No question yet</span><button type="button" className="text-button" onClick={() => onAddQuestion?.(item.id)}>Add question <ArrowRight size={13} /></button></div> : null}
          </div>
        </details>
      </li>) : <li className="checklist-empty">{emptyText}</li>}
    </ul>
  </section>;
}

function App() {
  const [view, setView] = useState<View>('landing');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [briefText, setBriefText] = useState(sampleBrief);
  const [findings, setFindings] = useState<Finding[]>(initialFindings);
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const [scopeItems, setScopeItems] = useState<ScopeItem[]>(() => buildScopeItems(initialFindings));
  const [backendState, setBackendState] = useState<BackendState | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [apiError, setApiError] = useState('');
  const [toast, setToast] = useState('');
  const [activeFilter, setActiveFilter] = useState<'All' | FindingType>('All');
  const [searchText, setSearchText] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState('1');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newQuestion, setNewQuestion] = useState('');
  const [focusAnalyze, setFocusAnalyze] = useState(false);
  const [heroSelection, setHeroSelection] = useState('modern');
  const [heroResolved, setHeroResolved] = useState<Record<string, boolean>>({});
  const [heroQuestion, setHeroQuestion] = useState('');
  const [heroTilt, setHeroTilt] = useState({ x: 0, y: 0 });
  const [selectedExample, setSelectedExample] = useState<'coffee' | 'fitness' | 'saas' | 'custom'>('coffee');
  const analyzeTextareaRef = useRef<HTMLTextAreaElement>(null);
  const analyzeButtonRef = useRef<HTMLButtonElement>(null);

  const counts = useMemo(() => getCounts(findings), [findings]);
  const unresolvedFindings = useMemo(() => findings.filter((item) => item.type === 'Unclear' || item.type === 'Missing'), [findings]);
  const answeredCount = questions.filter((question) => question.answered).length;
  const openQuestions = questions.filter((question) => !question.answered);
  const heroResolvedCount = Object.values(heroResolved).filter(Boolean).length;
  const heroClarity = Math.round((heroResolvedCount / heroPhrases.length) * 100);
  const selectedHeroPhrase = heroPhrases.find((phrase) => phrase.id === heroSelection) ?? heroPhrases[0];
  const filteredFindings = findings.filter((item) => {
    const matchesFilter = activeFilter === 'All' || item.type === activeFilter;
    const query = searchText.trim().toLowerCase();
    const matchesSearch = !query || item.title.toLowerCase().includes(query) || item.detail.toLowerCase().includes(query) || (item.quote ?? '').toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });
  const selectedFinding = findings.find((item) => item.id === selectedFindingId) ?? filteredFindings[0] ?? findings[0];
  const phaseOne = scopeItems.filter((item) => item.column === 'phase1');
  const phaseTwo = scopeItems.filter((item) => item.column === 'phase2');
  const decisionItems = scopeItems.filter((item) => item.column === 'decision');
  const projectTitle = useMemo(() => {
    const text = (backendState?.original ?? briefText).toLowerCase();
    if (text.includes('coffee')) return 'Coffee Brand Website';
    if (text.includes('fitness') || text.includes('studio')) return 'Fitness Studio Platform';
    if (text.includes('dashboard') || text.includes('sales team')) return 'Sales Team Dashboard';
    if (backendState?.domain === 'video') return 'Video Production Project';
    if (backendState?.domain === 'website') return 'Website Project';
    return findings.length ? 'Client Project Brief' : 'Untitled project';
  }, [backendState, briefText, findings.length]);
  const today = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
  const scan = useMemo(() => quickScan(briefText), [briefText]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 1800);
  };

  const openWorkspace = (destination: View = 'overview', focus = false) => {
    setView(destination);
    setMobileMenu(false);
    setFocusAnalyze(focus || destination === 'analyze');
    setApiError('');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const goLanding = () => {
    setView('landing');
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (view === 'analyze' && focusAnalyze) {
      requestAnimationFrame(() => {
        analyzeTextareaRef.current?.focus();
        analyzeTextareaRef.current?.setSelectionRange(analyzeTextareaRef.current.value.length, analyzeTextareaRef.current.value.length);
        if (analyzeButtonRef.current) {
          analyzeButtonRef.current.classList.remove('attention-once');
          void analyzeButtonRef.current.offsetWidth;
          analyzeButtonRef.current.classList.add('attention-once');
        }
      });
      setFocusAnalyze(false);
    }
  }, [view, focusAnalyze]);

  useEffect(() => {
    const openForPrint = () => {
      document.querySelectorAll<HTMLDetailsElement>('.brief-paper details').forEach((detail) => {
        detail.dataset.wasOpen = String(detail.open);
        detail.open = true;
      });
    };
    const restoreAfterPrint = () => {
      document.querySelectorAll<HTMLDetailsElement>('.brief-paper details').forEach((detail) => {
        if (detail.dataset.wasOpen !== undefined) {
          detail.open = detail.dataset.wasOpen === 'true';
          delete detail.dataset.wasOpen;
        }
      });
    };
    window.addEventListener('beforeprint', openForPrint);
    window.addEventListener('afterprint', restoreAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', openForPrint);
      window.removeEventListener('afterprint', restoreAfterPrint);
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('briefready.draft');
      if (saved && saved.trim()) setBriefText(saved);
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }, []);

  const updateDraft = (value: string) => {
    setBriefText(value);
    try { localStorage.setItem('briefready.draft', value); } catch { /* Keep in-memory draft. */ }
  };

  const continueToAnalysis = () => {
    updateDraft(briefText);
    openWorkspace('analyze', true);
  };

  const applyAnalyzeResult = (result: AnalyzeResponse) => {
    const nextFindings = mapFindings(result.findings ?? result.state.findings ?? []);
    const nextQuestions = result.questions?.length ? mapQuestions(result.questions, result.state.replies) : questionsFromFindings(nextFindings);
    const backendItems = result.scope ?? result.state.scope ?? [];
    setBackendState(result.state);
    setFindings(nextFindings);
    setQuestions(nextQuestions);
    setScopeItems(buildScopeItems(nextFindings, backendItems));
    setSelectedFindingId(nextFindings[0]?.id ?? '');
    setActiveFilter('All');
  };

  const handleAnalyze = async () => {
    const text = briefText.trim();
    if (!text) { setApiError('Please enter a client message to analyze.'); return; }
    setIsAnalyzing(true);
    setAnalysisStep(0);
    setApiError('');
    const progressTimer = window.setInterval(() => setAnalysisStep((current) => Math.min(3, current + 1)), 600);
    try {
      const result = await analyzeBrief(text, backendState);
      applyAnalyzeResult(result);
      setAnalysisStep(4);
      notify('Analysis complete. Your findings are ready.');
      openWorkspace('findings');
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Analysis failed. Please try again.');
    } finally {
      window.clearInterval(progressTimer);
      setIsAnalyzing(false);
    }
  };

  const handleSendReply = async (questionId: string) => {
    const reply = (replyDrafts[questionId] ?? '').trim();
    if (!reply) return;
    const question = questions.find((item) => item.id === questionId);
    setIsSaving(true);
    setApiError('');
    try {
      if (backendState && !questionId.startsWith('local-')) {
        const result = await submitReply(backendState, questionId, reply);
        applyAnalyzeResult(result);
      } else {
        setQuestions((items) => items.map((item) => item.id === questionId ? { ...item, answered: true, answer: reply } : item));
        if (question?.findingId) {
          setFindings((items) => items.map((item) => item.id === question.findingId ? { ...item, type: 'Confirmed', detail: item.detail + ' Client reply: ' + reply } : item));
          setScopeItems((items) => items.map((item) => item.id === question.findingId ? { ...item, status: 'Confirmed', column: 'phase1' } : item));
        }
      }
      setReplyDrafts((previous) => ({ ...previous, [questionId]: '' }));
      notify('Reply saved and the brief updated.');
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Unable to save this reply.');
    } finally {
      setIsSaving(false);
    }
  };

  const addQuestion = () => {
    const value = newQuestion.trim();
    if (!value) return;
    setQuestions((items) => [...items, { id: 'custom-' + Date.now(), text: value, reason: 'Added to clarify the agreed project.', answered: false }]);
    setNewQuestion('');
    notify('Question added.');
  };

  const copyText = async (value: string, message = 'Copied to clipboard') => {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const element = document.createElement('textarea');
      element.value = value;
      element.style.position = 'fixed';
      element.style.opacity = '0';
      document.body.appendChild(element);
      element.select();
      document.execCommand('copy');
      element.remove();
    }
    notify(message);
  };

  const messageToClient = useMemo(() => {
    const list = openQuestions.map((question, index) => (index + 1) + '. ' + question.text);
    return ['Hi [Client name],', '', 'Thanks for the brief. Before we start, could you help with a few quick questions?', '', ...(list.length ? list : ['No open questions at the moment.']), '', 'Once we have your answers, we can lock the scope and timeline.', '', 'Thanks!'].join('\n');
  }, [openQuestions]);

  const moveScope = async (id: string, column: ScopeColumn) => {
    const item = scopeItems.find((candidate) => candidate.id === id);
    if (!item) return;
    setScopeItems((items) => items.map((candidate) => candidate.id === id ? { ...candidate, column } : candidate));
    if (!backendState || !item.backendId || column === 'decision') return;
    try {
      const result = await updateScope(backendState, [
        { type: 'setPhase', id: item.backendId, phase: column === 'phase1' ? 1 : 2 },
        { type: 'setLevel', id: item.backendId, level: column === 'phase1' ? 'required' : 'optional' },
      ]);
      setBackendState(result.state);
      setScopeItems((items) => items.map((candidate) => {
        const updated = result.items.find((scope) => scope.id === candidate.backendId);
        return updated ? { ...candidate, column: updated.phase === 1 ? 'phase1' : 'phase2', note: updated.acceptance || candidate.note } : candidate;
      }));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Scope could not be saved.');
    }
  };

  const resetScope = () => {
    setScopeItems(buildScopeItems(findings, backendState?.scope ?? []));
    notify('Scope returned to its suggested starting point.');
  };

  const questionForFinding = (finding: Finding) => {
    const existing = questions.find((question) => question.findingId === finding.id && !question.answered);
    if (!existing) setQuestions((items) => [...items, { id: 'local-' + finding.id + '-' + Date.now(), findingId: finding.id, text: 'Could you clarify ' + finding.title.toLowerCase() + '?', reason: finding.detail, answered: false }]);
    openWorkspace('questions');
  };

  const markdownBrief = () => {
    const section = (title: string, items: Array<{ title: string; detail?: string; note?: string }>) => [
      '## ' + title,
      ...(items.length ? items.map((item) => '- **' + item.title + '** — ' + (item.detail ?? item.note ?? '')) : ['Nothing here yet.']),
      '',
    ];
    return [
      '# ' + projectTitle,
      'Project brief · ' + today,
      '',
      counts.confirmed + ' requirements are confirmed. ' + counts.open + ' decisions remain open. Phase 1 includes ' + phaseOne.length + ' items and Phase 2 includes ' + phaseTwo.length + '.',
      '',
      ...section('Confirmed requirements', findings.filter((item) => item.type === 'Confirmed')),
      ...section('Open decisions', unresolvedFindings),
      ...section('Phase 1 · Required for launch', phaseOne),
      ...section('Phase 2 · Later', phaseTwo),
      'Prepared with BriefReady',
    ].join('\n');
  };

  const exportBrief = async () => {
    let output = markdownBrief();
    if (backendState) {
      try {
        const result = await generateBrief(backendState, 'markdown', true);
        if (typeof result.brief === 'string' && result.brief.trim()) output = result.brief;
      } catch { /* Use the locally assembled document if export endpoint is unavailable. */ }
    }
    const blob = new Blob([output], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'briefready-project-brief.md';
    anchor.click();
    URL.revokeObjectURL(url);
    notify('Project brief exported.');
  };

  const setFindingFilter = (filter: 'All' | FindingType) => {
    setActiveFilter(filter);
    const first = findings.find((item) => filter === 'All' || item.type === filter);
    if (first) setSelectedFindingId(first.id);
  };

  const workflowDefinitions = [
    { id: 'analyze' as View, title: 'Analyze brief', note: 'Extract the client request', icon: FileText, complete: Boolean(backendState) },
    { id: 'findings' as View, title: 'Review findings', note: 'Check evidence and gaps', icon: Gauge, complete: Boolean(backendState) && findings.length > 0 },
    { id: 'questions' as View, title: 'Ask questions', note: 'Close the open decisions', icon: MessageCircle, complete: Boolean(backendState) && unresolvedFindings.length === 0 },
    { id: 'scope' as View, title: 'Shape scope', note: 'Set launch and later work', icon: Layers3, complete: Boolean(backendState) && scopeItems.length > 0 && decisionItems.length === 0 },
    { id: 'final' as View, title: 'Final brief', note: 'Prepare for agreement', icon: ClipboardCopy, complete: Boolean(backendState) && unresolvedFindings.length === 0 },
  ];
  const nextWorkflowIndex = workflowDefinitions.findIndex((item) => !item.complete);
  const workflow = workflowDefinitions.map((item, index) => ({ ...item, state: item.complete ? 'Done' : index === nextWorkflowIndex ? 'Next' : 'Waiting' }));

  const navigateFilter = (filter: 'All' | FindingType) => { setFindingFilter(filter); openWorkspace('findings'); };

  const heroMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    setHeroTilt({ x: x * 6, y: y * -4 });
  };

  const resetHero = () => { setHeroTilt({ x: 0, y: 0 }); setHeroResolved({}); setHeroQuestion(''); setHeroSelection('modern'); };
  const phraseStatus = (id: string) => heroResolved[id] ? 'Confirmed' : heroPhrases.find((phrase) => phrase.id === id)?.type ?? 'Unclear';
  const resolveHeroPhrase = () => {
    setHeroResolved((current) => ({ ...current, [selectedHeroPhrase.id]: true }));
    setHeroQuestion(selectedHeroPhrase.question);
  };

  return view === 'landing' ? (
    <div className="landing-page">
      <header className="site-nav">
        <div className="container nav-inner">
          <Brand onClick={goLanding} />
          <nav className="nav-links" aria-label="Landing navigation"><a href="#problem">The problem</a><a href="#how">How it works</a></nav>
          <div className="nav-actions">
            <button className="btn btn3d ghost btn-secondary btn-sm" onClick={() => openWorkspace('overview')}>Workspace</button>
            <button className="btn btn3d btn-primary btn-sm" onClick={() => openWorkspace('analyze', true)}>Analyze brief <span className="arrow"><ArrowUpRight size={14} /></span></button>
          </div>
          <button className="menu-toggle" onClick={() => setMobileMenu((value) => !value)} aria-label="Toggle navigation">{mobileMenu ? <X size={19} /> : <Menu size={19} />}</button>
        </div>
        {mobileMenu && <div className="mobile-nav container"><a href="#problem" onClick={() => setMobileMenu(false)}>The problem</a><a href="#how" onClick={() => setMobileMenu(false)}>How it works</a><button className="btn btn3d btn-primary" onClick={() => openWorkspace('analyze', true)}>Analyze brief</button></div>}
      </header>

      <main>
        <section className="hero-section">
          <div className="container hero-grid">
            <div className="hero-copy">
              <span className="eyebrow"><span className="eyebrow-line" />Clarity before commitment</span>
              <h1>Turn unclear briefs into <em>agreed scope.</em></h1>
              <p>BriefReady transforms scattered client conversations into clear requirements, evidence-backed decisions and an agreed project scope.</p>
              <div className="hero-actions"><button className="btn btn3d btn-primary" onClick={() => openWorkspace('analyze', true)}>Analyze a brief <span className="arrow"><ArrowUpRight size={15} /></span></button><a className="btn btn3d ghost btn-secondary" href="#how">How it works <ArrowRight size={15} /></a></div>
            </div>

            <div className="hero-explorer-wrap" onMouseMove={heroMouseMove} onMouseLeave={() => setHeroTilt({ x: 0, y: 0 })}>
              <div className="hero-explorer" style={{ transform: 'rotateY(' + heroTilt.x + 'deg) rotateX(' + heroTilt.y + 'deg)' }}>
                <div className="explorer-head">
                  <div><span className="micro-label">Live Brief Explorer</span><strong>Client message</strong></div>
                  <div className="clarity-meter">
                    <span>Clarity <b>{heroClarity}%</b></span>
                    <div className="meter-track" role="img" aria-label={heroClarity + '% of phrases resolved'}>
                      {heroPhrases.map((phrase) => <span key={phrase.id} className={'meter-segment' + (heroResolved[phrase.id] ? ' filled' : '') + ' meter-' + phraseStatus(phrase.id).toLowerCase().replace(' ', '-')} />)}
                    </div>
                  </div>
                </div>
                <p className="explorer-message">
                  We need a <button className={'phrase phrase-' + phraseStatus('modern').toLowerCase()} onClick={() => { setHeroSelection('modern'); setHeroQuestion(''); }}>modern</button> website for our coffee brand. Customers should <button className={'phrase phrase-' + phraseStatus('browse').toLowerCase()} onClick={() => { setHeroSelection('browse'); setHeroQuestion(''); }}>browse coffees and order online</button>. We need it <button className={'phrase phrase-' + phraseStatus('quickly').toLowerCase()} onClick={() => { setHeroSelection('quickly'); setHeroQuestion(''); }}>quickly</button>. <button className={'phrase phrase-' + phraseStatus('checkout').toLowerCase()} onClick={() => { setHeroSelection('checkout'); setHeroQuestion(''); }}>Checkout</button> should be simple.
                </p>
                <div className="finding-panel" aria-live="polite">
                  <div className="finding-panel-top"><StatusChip status={phraseStatus(selectedHeroPhrase.id)} /><span className="micro-label">Selected phrase</span></div>
                  <h3>{selectedHeroPhrase.title}</h3>
                  <p>{heroResolved[selectedHeroPhrase.id] ? (heroQuestion || 'Marked resolved in this interactive example. No client message was sent.') : selectedHeroPhrase.detail}</p>
                  {heroResolvedCount === heroPhrases.length ? <div className="ready-state"><CheckCircle2 size={17} />All four phrases resolved</div> : !heroResolved[selectedHeroPhrase.id] ? <button className="btn btn3d ghost btn-secondary btn-sm" onClick={resolveHeroPhrase}>Mark as clarified <ArrowRight size={14} /></button> : <span className="resolved-note"><Check size={14} />Resolved in demo</span>}
                </div>
                <div className="explorer-foot">
                  <span>Choose a phrase to inspect its status</span>
                  <div className="explorer-foot-actions">
                    <button className="text-button" onClick={resetHero}><RotateCcw size={13} />Reset</button>
                    {heroResolvedCount === heroPhrases.length && <button className="btn btn3d btn-primary btn-sm" onClick={() => openWorkspace('overview')}>Open workspace <ArrowUpRight size={14} /></button>}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="problem-section" id="problem">
          <div className="container">
            <div className="section-heading"><span className="eyebrow"><span className="eyebrow-line" />The cost of guessing</span><h2>A vague brief is an <em>expensive</em> starting point.</h2><p>Unchecked assumptions turn promising projects into rounds of rework. BriefReady keeps every requirement tied to what the client actually said.</p></div>
            <div className="guess-flow" aria-label="Vague brief leads to different assumptions, rework and disputed scope">
              <span>Vague brief</span><ArrowRight aria-hidden="true" />
              <span>Different assumptions</span><ArrowRight aria-hidden="true" />
              <span>Rework</span><ArrowRight aria-hidden="true" />
              <span>Disputed scope</span>
            </div>
          </div>
        </section>

        <section className="how-section" id="how">
          <div className="container">
            <div className="section-heading"><span className="eyebrow"><span className="eyebrow-line" />How it works</span><h2>Three steps from message to agreement.</h2></div>
            <FlowLine steps={[
              { title: 'Analyze the brief', text: 'Extract intent, constraints and the original client wording.', color: 'var(--accent)' },
              { title: 'Review evidence and gaps', text: 'Separate confirmed facts from unclear items, missing details and suggestions.', color: 'var(--ai-fg)' },
              { title: 'Clarify and agree scope', text: 'Ask focused questions, process replies and prepare the delivery boundary.', color: 'var(--ok-fg)' },
            ]} />
          </div>
        </section>

        <section className="try-section">
          <div className="container try-grid">
            <div className="try-copy"><span className="eyebrow"><span className="eyebrow-line" />Try it</span><h2>Start with the message. <em>Leave with clarity.</em></h2><p>Paste a real client request. BriefReady will extract requirements, flag what’s unclear and build your scope.</p>
              <div className="try-checks"><span><CheckCircle2 size={17} />Original wording preserved</span><span><CheckCircle2 size={17} />Findings linked to evidence</span><span><CheckCircle2 size={17} />Questions and scope in one flow</span></div>
            </div>
            <div className="try-card"><label htmlFor="landing-draft">Client message</label><textarea id="landing-draft" value={briefText} onChange={(event) => updateDraft(event.target.value)} /><div className="quick-scan" aria-live="polite">
                <div><span className="micro-label">Quick scan · local word check</span><span className="quick-scan-disclaimer">Not an AI assessment</span></div>
                <p><strong>{scan.words}</strong> words <span className="quick-scan-divider">/</span> Vague wording: {scan.vague.length ? scan.vague.map((word) => <u key={word}>{word}</u>) : <span className="quick-scan-clear">No matches found</span>}</p>
              </div>
              <div className="try-card-foot"><span>Draft saved in this browser</span><button className="btn btn3d btn-primary" onClick={continueToAnalysis}>Continue to analysis <span className="arrow"><ArrowRight size={15} /></span></button></div></div>
          </div>
        </section>
      </main>

      <footer className="landing-footer"><div className="container footer-grid"><div><Brand onClick={goLanding} /><p>Evidence-backed project briefs.</p></div><div className="footer-links"><a href="#problem">The problem</a><a href="#how">How it works</a><button onClick={() => openWorkspace('overview')}>Workspace</button></div><span>© 2026 BriefReady</span></div></footer>
    </div>
  ) : (
    <div className="workspace-shell">
      <header className="workspace-nav">
        <div className="container workspace-nav-inner">
          <Brand onClick={goLanding} />
          <nav className="workspace-tabs" aria-label="Workspace navigation">
            {([
              ['overview', 'Overview', Gauge], ['analyze', 'Analyze Brief', FileText], ['findings', 'Findings', CheckCircle2],
              ['questions', 'Questions', MessageCircle], ['scope', 'Scope Simulator', Layers3], ['final', 'Final Brief', ClipboardCopy],
            ] as const).map(([id, label, Icon]) => <button key={id} className={'workspace-tab ' + (view === id ? 'active' : '')} onClick={() => openWorkspace(id, id === 'analyze')}><Icon size={16} /><span>{label}</span></button>)}
          </nav>
          <div className="saved-state"><span />Saved</div>
          <button className="menu-toggle workspace-menu-toggle" onClick={() => setMobileMenu((value) => !value)} aria-label="Toggle workspace navigation">{mobileMenu ? <X size={19} /> : <Menu size={19} />}</button>
        </div>
        {mobileMenu && <div className="mobile-workspace-nav container">{([
          ['overview', 'Overview', Gauge], ['analyze', 'Analyze Brief', FileText], ['findings', 'Findings', CheckCircle2],
          ['questions', 'Questions', MessageCircle], ['scope', 'Scope Simulator', Layers3], ['final', 'Final Brief', ClipboardCopy],
        ] as const).map(([id, label, Icon]) => <button key={id} className={'workspace-tab ' + (view === id ? 'active' : '')} onClick={() => openWorkspace(id, id === 'analyze')}><Icon size={16} /><span>{label}</span></button>)}</div>}
      </header>

      <main className="container workspace-main">
        <div className="screen-content" key={view}>
          {view === 'overview' && <>
            <div className="screen-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Workspace</span><h1>Project overview</h1><p>Readiness, open decisions and your next best action.</p></div><button className="btn btn3d btn-primary" onClick={() => openWorkspace('analyze', true)}>Analyze brief <span className="arrow"><ArrowUpRight size={15} /></span></button></div>
            <div className="overview-top-grid">
              <section className="readiness-panel">
                <div className="readiness-dial" role="img" aria-label={'Brief readiness ' + counts.readiness + ' percent'}>
                  <svg viewBox="0 0 260 160" aria-hidden="true">
                    <path d="M26 138 A104 104 0 0 1 234 138" className="readiness-arc-track" pathLength="100" />
                    <path d="M26 138 A104 104 0 0 1 234 138" className="readiness-arc-value" pathLength="100" style={{ strokeDasharray: counts.readiness + ' 100' }} />
                    <text x="130" y="119" className="readiness-dial-value">{counts.readiness}%</text>
                  </svg>
                </div>
                <div className="readiness-copy">
                  <span className="micro-label">Decision readiness</span><h2>Brief readiness</h2>
                  <strong>{counts.open} decisions left</strong><p>{openQuestions.length} questions still waiting for a reply</p>
                  <button className="btn btn3d btn-primary btn-sm" onClick={() => openWorkspace('questions')}>Review questions <ArrowRight size={14} /></button>
                </div>
              </section>
              <section className="overview-kpis" aria-label="Finding counts">
                <Kpi label="Confirmed" value={counts.confirmed} total={counts.total} color="var(--ok-fg)" kind="ring" onClick={() => navigateFilter('Confirmed')} />
                <Kpi label="Unclear" value={counts.unclear} total={counts.total} color="var(--un-fg)" kind="dash" onClick={() => navigateFilter('Unclear')} />
                <Kpi label="Missing" value={counts.missing} total={counts.total} color="var(--ms-fg)" kind="gap" onClick={() => navigateFilter('Missing')} />
                <Kpi label="AI ideas" value={counts.ai} total={counts.total} color="var(--ai-fg)" kind="orbit" onClick={() => navigateFilter('AI Suggestion')} />
              </section>
            </div>
            <section className="next-actions-section">
              <div className="section-mini-heading next-actions-heading"><div><span className="micro-label">Keep the project moving</span><h2>Next best actions</h2></div><button className="btn btn3d ghost btn-secondary btn-sm" onClick={() => openWorkspace('questions')}>Review questions <ArrowRight size={13} /></button></div>
              {unresolvedFindings.length ? <div className="action-list">{unresolvedFindings.slice(0, 3).map((item) => <div className="action-row" key={item.id}><StatusChip status={item.type} /><div><strong>{item.title}</strong><p>{item.detail}</p></div></div>)}</div> : <p className="empty-line">No open decisions. The brief is ready for review.</p>}
            </section>
            <section className="workflow-section"><div className="section-mini-heading"><span className="micro-label">The process</span><h2>Workflow</h2></div><div className="workflow-stepper">
              {workflow.map((item) => <button key={item.id} className={'workflow-step workflow-' + item.state.toLowerCase()} onClick={() => openWorkspace(item.id, item.id === 'analyze')}><span className="workflow-step-number"><item.icon size={17} /></span><span className="workflow-step-copy"><strong>{item.title}</strong><small>{item.note}</small><em>{item.state}</em></span></button>)}
            </div></section>
          </>}

          {view === 'analyze' && <>
            <div className="screen-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Start here</span><h1>Analyze brief</h1><p>Paste a client message or email to extract requirements, gaps and questions.</p></div></div>
            <div className={'analyze-layout' + (isAnalyzing ? ' is-analyzing' : '')}>
              <section className="card analyze-card"><div className="card-heading"><div><span className="micro-label">Original source</span><h2>Client message</h2><p>Original wording is preserved for evidence tracking.</p></div></div>
                <div className="example-picker" role="group" aria-label="Choose an example brief">
                  <span className="micro-label">Try an example</span>
                  <div className="example-segment">
                    <button className={selectedExample === 'coffee' ? 'active coffee' : 'coffee'} onClick={() => { setSelectedExample('coffee'); updateDraft(sampleBrief); }}><Coffee size={15} />Coffee</button>
                    <button className={selectedExample === 'fitness' ? 'active fitness' : 'fitness'} onClick={() => { setSelectedExample('fitness'); updateDraft('We need a simple mobile app for our local fitness studio. Members should book classes, view their schedules, and receive reminders. We want it launched before the new season, but we have not decided how payments or cancellations should work.'); }}><Dumbbell size={15} />Fitness</button>
                    <button className={selectedExample === 'saas' ? 'active saas' : 'saas'} onClick={() => { setSelectedExample('saas'); updateDraft('We need a dashboard for our sales team to track leads, pipeline value, and monthly performance. It should connect to our existing CRM, show useful reports, and be easy for managers to use. We need an initial release soon, but access rules and exact integrations are still open.'); }}><PanelsTopLeft size={15} />SaaS</button>
                  </div>
                </div>
                <textarea ref={analyzeTextareaRef} className="brief-input" value={briefText} onChange={(event) => { setSelectedExample('custom'); updateDraft(event.target.value); }} aria-label="Client brief text" />
                <div className="quick-scan analyze-quick-scan" aria-live="polite"><div><span className="micro-label">Quick scan · local word check</span><span className="quick-scan-disclaimer">Not an AI assessment</span></div><p><strong>{scan.words}</strong> words <span className="quick-scan-divider">/</span> Vague wording: {scan.vague.length ? scan.vague.map((word) => <u key={word}>{word}</u>) : <span className="quick-scan-clear">No matches found</span>}</p></div>
                <div className="analyze-footer"><span>Original message · {scan.words} words</span><button ref={analyzeButtonRef} className="btn btn3d btn-primary" disabled={isAnalyzing} onClick={handleAnalyze}>{isAnalyzing ? <><span className="loading-dots"><i /><i /><i /></span> Analyzing</> : <>Analyze brief <Sparkles size={15} /></>}</button></div>
                {apiError && <p className="error-message" role="alert">{apiError}</p>}
              </section>
              <aside className="analysis-steps-card"><span className="micro-label">Evidence first</span><h2>How analysis works</h2>
                <FlowLine compact activeStep={isAnalyzing ? Math.min(analysisStep, 3) : undefined} steps={[
                  { title: 'Extract intent', text: 'Identify goals and constraints.' },
                  { title: 'Link evidence', text: 'Tie every finding to client wording.' },
                  { title: 'Check ambiguity', text: 'Separate unclear and missing details.' },
                  { title: 'Shape scope', text: 'Prepare questions and delivery boundaries.' },
                ]} />
                <p className="analysis-note">No requirement is marked confirmed without supporting evidence.</p></aside>
            </div>
          </>}

          {view === 'findings' && <>
            <div className="screen-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Evidence review</span><h1>Findings</h1><p>Requirements backed by what the client actually said.</p></div></div>
            <div className="findings-toolbar">
              <div className="findings-kpis" aria-label="Filter findings by status">
                <Kpi label="All" value={counts.total} total={counts.total} color="var(--ink)" kind="ring" active={activeFilter === 'All'} onClick={() => setFindingFilter('All')} />
                <Kpi label="Confirmed" value={counts.confirmed} total={counts.total} color="var(--ok-fg)" kind="ring" active={activeFilter === 'Confirmed'} onClick={() => setFindingFilter('Confirmed')} />
                <Kpi label="Unclear" value={counts.unclear} total={counts.total} color="var(--un-fg)" kind="dash" active={activeFilter === 'Unclear'} onClick={() => setFindingFilter('Unclear')} />
                <Kpi label="Missing" value={counts.missing} total={counts.total} color="var(--ms-fg)" kind="gap" active={activeFilter === 'Missing'} onClick={() => setFindingFilter('Missing')} />
                <Kpi label="AI ideas" value={counts.ai} total={counts.total} color="var(--ai-fg)" kind="orbit" active={activeFilter === 'AI Suggestion'} onClick={() => setFindingFilter('AI Suggestion')} />
              </div>
              <label className="search-field"><Search size={16} /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search findings" aria-label="Search findings" /></label>
            </div>
            <div className="findings-layout">
              <section className="card findings-list" aria-label="Findings list">
                {filteredFindings.length ? filteredFindings.map((item) => <button key={item.id} className={'finding-list-row ' + (selectedFinding?.id === item.id ? 'selected' : '')} onClick={() => setSelectedFindingId(item.id)}><StatusDot status={item.type} /><strong>{item.title}</strong><span className={'list-status list-status-' + item.type.toLowerCase().replace(' ', '-')}>{item.type === 'AI Suggestion' ? 'AI idea' : item.type}</span></button>) : <div className="list-empty">No findings in this group.<button className="text-button" onClick={() => { setSearchText(''); setFindingFilter('All'); }}>Show all</button></div>}
              </section>
              {selectedFinding && <aside className="finding-detail-card" key={selectedFinding.id}><StatusChip status={selectedFinding.type} /><h2>{selectedFinding.title}</h2><span className="micro-label">What we found</span><p>{selectedFinding.detail}</p><span className="micro-label">Client said</span>{selectedFinding.quote ? <blockquote>“{selectedFinding.quote}”</blockquote> : <p className="quote-missing">Not mentioned by the client.</p>}
                <span className="micro-label">Question status</span>
                {questions.find((question) => question.findingId === selectedFinding.id) ? (questions.find((question) => question.findingId === selectedFinding.id)?.answered ? <p className="related-question">Answered: {questions.find((question) => question.findingId === selectedFinding.id)?.text}</p> : <p className="related-question">{questions.find((question) => question.findingId === selectedFinding.id)?.text}</p>) : <div className="question-missing"><span>No question yet</span><button className="text-button" onClick={() => questionForFinding(selectedFinding)}>Add question <ArrowRight size={13} /></button></div>}
                <span className="micro-label">Suggested next step</span><p>{selectedFinding.type === 'Confirmed' ? 'Keep this requirement in the launch scope and preserve its evidence.' : selectedFinding.type === 'AI Suggestion' ? 'Discuss this proposal with the client before adding it to agreed scope.' : 'Ask the client for the missing detail before confirming the scope.'}</p>
                <div className="detail-actions"><button className={'btn btn3d ghost btn-secondary btn-sm' + (scopeItems.find((item) => item.id === selectedFinding.id)?.column === 'phase1' ? ' btn-selected' : '')} aria-pressed={scopeItems.find((item) => item.id === selectedFinding.id)?.column === 'phase1'} onClick={() => { void moveScope(selectedFinding.id, 'phase1'); }}>Add to Phase 1 <Check size={13} /></button><button className={'btn btn3d ghost btn-secondary btn-sm' + (scopeItems.find((item) => item.id === selectedFinding.id)?.column === 'phase2' ? ' btn-selected' : '')} aria-pressed={scopeItems.find((item) => item.id === selectedFinding.id)?.column === 'phase2'} onClick={() => { void moveScope(selectedFinding.id, 'phase2'); }}>Add to Phase 2 <Check size={13} /></button></div>
              </aside>}
            </div>
          </>}

          {view === 'questions' && <>
            <div className="screen-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Client alignment</span><h1>Clarification questions</h1><p>Ask the client these, then paste their replies back.</p></div></div>
            <div className="question-progress"><div><strong>{answeredCount} of {questions.length} answered</strong><div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={answeredCount}><span style={{ width: (questions.length ? answeredCount / questions.length * 100 : 100) + '%' }} /></div></div><div className="progress-actions"><button className="btn btn3d ghost btn-secondary btn-sm" onClick={() => copyText(openQuestions.map((item, index) => (index + 1) + '. ' + item.text).join('\n'), 'Questions copied')}>Copy all questions</button><button className="btn btn3d btn-primary btn-sm" onClick={() => copyText(messageToClient, 'Email draft copied')}>Copy as email</button></div></div>
            <div className="questions-layout">
              <section className="question-stack">
                {questions.map((question, index) => <article className={'question-card ' + (question.answered ? 'answered' : '')} key={question.id}>
                  <div className="question-card-head"><span className="question-number">{String(index + 1).padStart(2, '0')}</span><h3>{question.text}</h3><button className="icon-button" title="Copy question" aria-label="Copy question" onClick={() => copyText(question.text, 'Question copied')}><Copy size={16} /></button></div>
                  <p className="question-reason">{question.reason}</p>
                  {question.answered ? <div className="reply-saved"><span><CheckCircle2 size={15} />Answered</span><blockquote>{question.answer}</blockquote></div> : <div className="reply-input-row"><input value={replyDrafts[question.id] ?? ''} onChange={(event) => setReplyDrafts((current) => ({ ...current, [question.id]: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') void handleSendReply(question.id); }} placeholder="Paste the client's reply" aria-label="Client reply" /><button className="btn btn3d btn-primary btn-sm" disabled={isSaving} onClick={() => void handleSendReply(question.id)}>Save reply <Check size={14} /></button></div>}
                </article>)}
                <div className="add-question-row"><input value={newQuestion} onChange={(event) => setNewQuestion(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && addQuestion()} placeholder="Add your own question" /><button className="btn btn3d ghost btn-secondary btn-sm" onClick={addQuestion}><Plus size={15} />Add question</button></div>
                {apiError && <p className="error-message">{apiError}</p>}
              </section>
              <aside className="client-message-card"><span className="micro-label">Share with your client</span><h2>Message to client</h2><div className="message-preview">{messageToClient}</div><div className="message-actions"><button className="btn btn3d btn-primary btn-sm" onClick={() => copyText(messageToClient, 'Message copied')}><ClipboardCopy size={14} />Copy message</button><a className="btn btn3d ghost btn-secondary btn-sm" href={'mailto:?subject=Quick%20questions%20about%20your%20project&body=' + encodeURIComponent(messageToClient)}><Mail size={14} />Open in email</a><a className="btn btn3d ghost btn-secondary btn-sm" href={'https://wa.me/?text=' + encodeURIComponent(messageToClient)} target="_blank" rel="noopener noreferrer"><Send size={14} />Send on WhatsApp</a></div></aside>
            </div>
          </>}

          {view === 'scope' && <>
            <div className="screen-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Delivery boundaries</span><h1>Scope simulator</h1><p>Drag each item into Phase 1 or Phase 2, or decide it later.</p></div><button className="btn btn3d ghost btn-secondary" onClick={resetScope}><RotateCcw size={15} />Reset</button></div>
            <div className="status-kpi-row" aria-label="Finding status counts">
              <Kpi label="Confirmed" value={counts.confirmed} total={counts.total} color="var(--ok-fg)" kind="ring" onClick={() => navigateFilter('Confirmed')} />
              <Kpi label="Unclear" value={counts.unclear} total={counts.total} color="var(--un-fg)" kind="dash" onClick={() => navigateFilter('Unclear')} />
              <Kpi label="Missing" value={counts.missing} total={counts.total} color="var(--ms-fg)" kind="gap" onClick={() => navigateFilter('Missing')} />
              <Kpi label="AI ideas" value={counts.ai} total={counts.total} color="var(--ai-fg)" kind="orbit" onClick={() => navigateFilter('AI Suggestion')} />
            </div>
            <div className="scope-board">
              {([
                { id: 'decision' as ScopeColumn, title: 'Needs a decision', note: 'Resolve this before agreeing the scope.', tone: 'unclear', items: decisionItems },
                { id: 'phase1' as ScopeColumn, title: 'Phase 1 · Required for launch', note: 'Confirmed launch requirements.', tone: 'confirmed', items: phaseOne },
                { id: 'phase2' as ScopeColumn, title: 'Phase 2 · Optional / later', note: 'Ideas and enhancements to defer.', tone: 'ai', items: phaseTwo },
              ]).map((column) => (
                <section className={'scope-column scope-' + column.tone} key={column.id} aria-label={column.title} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const id = event.dataTransfer.getData('text/plain'); if (id) void moveScope(id, column.id); }}>
                  <header><div><h2>{column.title}</h2><p>{column.note}</p></div></header>
                  <div className="scope-items">
                    {column.items.length ? column.items.map((item) => <article className="scope-item" key={item.id} draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id); }}>
                      <div className="scope-item-top"><StatusChip status={item.status} /><GripVertical size={17} aria-hidden="true" /></div><strong>{item.title}</strong><p>{item.note}</p>
                      <div className="scope-moves">{column.id !== 'phase1' && <button onClick={() => void moveScope(item.id, 'phase1')}>→ Phase 1</button>}{column.id !== 'phase2' && <button onClick={() => void moveScope(item.id, 'phase2')}>→ Phase 2</button>}{column.id !== 'decision' && <button onClick={() => void moveScope(item.id, 'decision')}>Needs decision</button>}</div>
                    </article>) : <div className="scope-empty"><Layers3 size={23} /><span>Drop items here or use a move action</span></div>}
                  </div>
                </section>
              ))}
            </div>
          </>}

          {view === 'final' && <>
            <div className="screen-heading final-heading"><div><span className="eyebrow"><span className="eyebrow-line" />Project document</span><h1>Final brief</h1><p>A one-page summary ready for client sign-off.</p></div><div className="final-actions"><button className="btn btn3d ghost btn-secondary" onClick={() => copyText(markdownBrief(), 'Markdown copied')}>Copy Markdown</button><button className="btn btn3d ghost btn-secondary" onClick={() => window.print()}>Print / PDF</button><button className="btn btn3d btn-primary" onClick={() => void exportBrief()}><Download size={15} />Export</button></div></div>
            <div className="status-kpi-row" aria-label="Finding status counts">
              <Kpi label="Confirmed" value={counts.confirmed} total={counts.total} color="var(--ok-fg)" kind="ring" onClick={() => navigateFilter('Confirmed')} />
              <Kpi label="Unclear" value={counts.unclear} total={counts.total} color="var(--un-fg)" kind="dash" onClick={() => navigateFilter('Unclear')} />
              <Kpi label="Missing" value={counts.missing} total={counts.total} color="var(--ms-fg)" kind="gap" onClick={() => navigateFilter('Missing')} />
              <Kpi label="AI ideas" value={counts.ai} total={counts.total} color="var(--ai-fg)" kind="orbit" onClick={() => navigateFilter('AI Suggestion')} />
            </div>
            {!findings.length ? <section className="card no-brief"><h2>No brief yet.</h2><p>Analyze a client message to generate one.</p><button className="btn btn3d btn-primary" onClick={() => openWorkspace('analyze', true)}>Analyze a brief <ArrowRight size={15} /></button></section> : <article className="brief-paper paper">
              <div className="brief-eyebrow"><span>PROJECT BRIEF · {today}</span><span className={'brief-status ' + (counts.open ? 'draft' : 'ready')}>{counts.open ? 'Draft · ' + counts.open + ' open decisions' : 'Ready for sign-off'}</span></div>
              <h2>{projectTitle}</h2><p className="brief-subtitle">Project brief · prepared for review</p>
              <div className="brief-readiness"><div><span className="micro-label">Readiness</span><strong>{counts.readiness}%</strong><span>{counts.open} decisions remain</span></div><div className="brief-readiness-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={counts.readiness}><span style={{ width: counts.readiness + '%' }} /></div></div>
              <div className="brief-checklist">
                <Checklist title="Agreed" emptyText="No confirmed requirements yet." items={findings.filter((item) => item.type === 'Confirmed').map((item) => ({ id: item.id, title: item.title, detail: item.detail, done: true, status: item.type }))} />
                <Checklist title="To decide" emptyText="No open decisions. The brief is ready for review." items={unresolvedFindings.map((item) => ({ id: item.id, title: item.title, detail: item.detail, done: false, status: item.type, question: questions.find((question) => question.findingId === item.id && !question.answered)?.text }))} onAddQuestion={(id) => { const finding = findings.find((item) => item.id === id); if (finding) questionForFinding(finding); }} />
              </div>
              <div className="brief-phase-grid">
                <Checklist title="Phase 1 · Required" emptyText="No Phase 1 items yet." items={phaseOne.map((item) => ({ id: item.id, title: item.title, detail: item.note, done: true, status: item.status }))} />
                <Checklist title="Phase 2 · Later" emptyText="No Phase 2 items yet." items={phaseTwo.map((item) => ({ id: item.id, title: item.title, detail: item.note, done: true, status: item.status }))} />
              </div>
            </article>}
          </>}
        </div>
      </main>
      {toast && <div className="toast" role="status"><CheckCircle2 size={15} />{toast}</div>}
    </div>
  );
}

export default App;
