import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileSearch,
  Gauge,
  Layers3,
  Menu,
  MessageCircle,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  analyzeBrief,
  checkHealth,
  generateBrief,
  submitReply,
  updateScope,
  type BackendFinding,
  type BackendLabel,
  type BackendQuestion,
  type BackendScopeItem,
  type BackendState,
} from './api';

gsap.registerPlugin(ScrollTrigger);

type View = 'overview' | 'analyze' | 'findings' | 'questions' | 'scope' | 'final';
type FindingType = 'Confirmed' | 'Unclear' | 'Missing' | 'AI Suggestion';
type Finding = { id: string; type: FindingType; title: string; detail: string; quote?: string; source?: string };
type Question = { id: string; text: string; reason: string; answered: boolean; answer?: string };
type ScopeItem = { id: string; title: string; note: string; phase: 1 | 2; included: boolean };

const labelToType: Record<BackendLabel, FindingType> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
  ai_suggestion: 'AI Suggestion',
};

function mapFindings(items: BackendFinding[]): Finding[] {
  return items.map((f) => ({
    id: f.id,
    type: labelToType[f.label] ?? 'Unclear',
    title: f.item.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()),
    detail: f.summary,
    quote: f.quotes?.[0]?.text ? `“${f.quotes[0].text}”` : undefined,
    source: f.source ? `Source · ${f.source}` : undefined,
  }));
}

function mapQuestions(items: BackendQuestion[], replies: BackendState['replies']): Question[] {
  return items.map((q) => {
    const reply = replies.find((r) => r.questionId === q.id);
    return {
      id: q.id,
      text: q.text,
      reason: q.reason || `Clarifies ${q.item}`,
      answered: Boolean(reply),
      answer: reply?.text,
    };
  });
}

function mapScope(items: BackendScopeItem[]): ScopeItem[] {
  return items.map((s) => ({
    id: s.id,
    title: s.title,
    note: s.acceptance || (s.level === 'required' ? 'Required deliverable' : 'Optional deliverable'),
    phase: s.phase,
    included: s.level === 'required',
  }));
}

// A visual-only fallback keeps the Scope Simulator useful when an analysis
// returns findings but the backend has not produced deliverable records yet.
function fallbackScopeFromFindings(items: Finding[]): ScopeItem[] {
  return items
    .filter((item) => item.type === 'Confirmed' || item.type === 'AI Suggestion')
    .map((item) => ({
      id: `local-${item.id}`,
      title: item.title,
      note: item.type === 'Confirmed'
        ? `Evidence-backed requirement. ${item.detail}`
        : `AI proposal — review with the client. ${item.detail}`,
      phase: item.type === 'Confirmed' ? 1 : 2,
      included: item.type === 'Confirmed',
    }));
}

const navItems: { id: View; label: string; icon: typeof Gauge }[] = [
  { id: 'overview', label: 'Overview', icon: Gauge },
  { id: 'analyze', label: 'Analyze Brief', icon: FileSearch },
  { id: 'findings', label: 'Findings', icon: ClipboardCheck },
  { id: 'questions', label: 'Questions', icon: MessageCircle },
  { id: 'scope', label: 'Scope Simulator', icon: Layers3 },
  { id: 'final', label: 'Final Brief', icon: FileCheck2 },
];

const sampleBrief = `We need a modern website for our coffee brand. It should look premium and work really well on phones. We need it quickly, ideally in a couple of weeks. Customers should be able to browse our coffees and order online. Make the checkout simple. We also want some way to manage products ourselves.`;

const initialFindings: Finding[] = [
  { id: '1', type: 'Confirmed', title: 'Mobile-friendly experience', detail: 'The client explicitly requires the website to work well on phones.', quote: '...work really well on phones.', source: 'Client message · line 2' },
  { id: '2', type: 'Confirmed', title: 'Product browsing', detail: 'Customers must be able to browse the coffee range.', quote: 'Customers should be able to browse our coffees...', source: 'Client message · line 3' },
  { id: '3', type: 'Unclear', title: '“Modern” and “premium” visual direction', detail: 'Subjective descriptions without visual references or brand guidelines.', quote: '...a modern website... It should look premium...', source: 'Client message · lines 1–2' },
  { id: '4', type: 'Unclear', title: '“Quickly” delivery expectation', detail: 'Mentions a couple of weeks, but exact launch date is not defined.', quote: '...quickly, ideally in a couple of weeks.', source: 'Client message · line 2' },
  { id: '5', type: 'Missing', title: 'Payment and fulfilment details', detail: 'Payment methods, shipping rules, and delivery areas have not been specified.' },
  { id: '6', type: 'Missing', title: 'Product management permissions', detail: 'User roles, editing fields, and access rules are not defined.' },
  { id: '7', type: 'AI Suggestion', title: 'Consider a lightweight product admin', detail: 'A simple protected product-management area may satisfy the stated need. Needs client approval.' },
];

const initialQuestions: Question[] = [
  { id: '1', text: 'Can you share 2–3 websites that represent “modern” and “premium” to you?', reason: 'Turns subjective design language into visual references.', answered: false },
  { id: '2', text: 'What exact date do you need the first release, and which features are essential for that date?', reason: 'Clarifies the deadline and separates launch-critical work.', answered: false },
  { id: '3', text: 'Which payment methods should customers be able to use?', reason: 'Defines checkout requirements before implementation.', answered: false },
];

const findingCardClass: Record<FindingType, string> = {
  Confirmed: 'type-confirmed',
  Unclear: 'type-unclear',
  Missing: 'type-missing',
  'AI Suggestion': 'type-suggestion',
};

const findingStatusClass: Record<FindingType, string> = {
  Confirmed: 'status-confirmed',
  Unclear: 'status-unclear',
  Missing: 'status-missing',
  'AI Suggestion': 'status-suggestion',
};

function BrandLogo({ onClick }: { onClick?: () => void }) {
  return (
    <button className="brand-mark" onClick={onClick} aria-label="BriefReady home">
      <span className="brand-mark-dot" />
      <span>
        brief<span className="brand-ready">ready</span>
      </span>
    </button>
  );
}

function App() {
  const [view, setView] = useState<View | 'landing'>('landing');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [briefText, setBriefText] = useState(sampleBrief);
  const [analysisShown, setAnalysisShown] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'All' | FindingType>('All');
  const [findings, setFindings] = useState<Finding[]>(initialFindings);
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const [newQuestion, setNewQuestion] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [scopeItems, setScopeItems] = useState<ScopeItem[]>([]);
  const [backendState, setBackendState] = useState<BackendState | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [apiError, setApiError] = useState('');
  const [toast, setToast] = useState('');
  const [detailFinding, setDetailFinding] = useState<string | null>(null);
  const [heroStageIdx, setHeroStageIdx] = useState(0);
  const heroStageRef = useRef<HTMLDivElement>(null);
  const stageCardRef = useRef<HTMLDivElement>(null);
  const magneticCtaRef = useRef<HTMLButtonElement>(null);

  const heroStages = useMemo(
    () => [
      { id: 'message', label: '01 Message', status: 'Raw client input', footerLeft: '1 unstructured message', footerRight: 'Ready to extract' },
      { id: 'extract', label: '02 Extract', status: 'Requirement extraction', footerLeft: '3 core topics detected', footerRight: 'Separating facts' },
      { id: 'evidence', label: '03 Evidence', status: 'Evidence verification', footerLeft: 'Exact quotes attached', footerRight: '1 confirmed · 2 unclear' },
      { id: 'questions', label: '04 Questions', status: 'Clarification questions', footerLeft: '2 targeted questions', footerRight: 'Closing ambiguity' },
      { id: 'scope', label: '05 Scope', status: 'Organized scope', footerLeft: 'Phase 1 vs Phase 2', footerRight: 'Boundaries clear' },
      { id: 'brief', label: '06 Brief', status: 'Final brief', footerLeft: 'Agreed project plan', footerRight: 'Ready for sign-off' },
    ],
    [],
  );

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2800);
  }, []);

  const openWorkspace = (destination: View = 'overview') => {
    setView(destination);
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    checkHealth()
      .then(() => setBackendOnline(true))
      .catch(() => setBackendOnline(false));
  }, []);

  useEffect(() => {
    if (view !== 'landing') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = gsap.context(() => {
      gsap.from('.hero-copy > *', {
        y: 22,
        opacity: 0,
        duration: 0.72,
        stagger: 0.08,
        ease: 'power3.out',
      });

      const tl = gsap.timeline({ delay: 0.18 });
      tl.from('.hero-stage', { y: 18, opacity: 0, rotateX: 4, duration: 0.65, ease: 'power3.out' })
        .from('.stage-message', { y: 14, opacity: 0, duration: 0.45, ease: 'power2.out' }, '-=0.3')
        .from('.stage-finding-row', { y: 10, opacity: 0, duration: 0.4, stagger: 0.09, ease: 'power2.out' }, '-=0.2')
        .from('.stage-scope-bar', { y: 8, opacity: 0, duration: 0.4, ease: 'power2.out' }, '-=0.15');

      gsap.utils.toArray<HTMLElement>('.reveal-section').forEach((el) => {
        gsap.from(el, {
          y: 24,
          opacity: 0,
          duration: 0.65,
          ease: 'power2.out',
          scrollTrigger: { trigger: el, start: 'top 86%', once: true },
        });
      });

      // Controlled 3D pointer parallax on hero stage
      const stageEl = stageCardRef.current;
      if (stageEl && window.matchMedia('(pointer: fine)').matches) {
        const rx = gsap.quickTo(stageEl, 'rotationX', { duration: 0.45, ease: 'power2.out' });
        const ry = gsap.quickTo(stageEl, 'rotationY', { duration: 0.45, ease: 'power2.out' });
        const onMove = (e: PointerEvent) => {
          const rect = stageEl.getBoundingClientRect();
          const nx = (e.clientX - rect.left) / rect.width - 0.5;
          const ny = (e.clientY - rect.top) / rect.height - 0.5;
          rx(-ny * 6);
          ry(nx * 7);
        };
        const onLeave = () => {
          rx(0);
          ry(0);
        };
        stageEl.addEventListener('pointermove', onMove);
        stageEl.addEventListener('pointerleave', onLeave);
      }

      // Magnetic primary CTA
      const ctaEl = magneticCtaRef.current;
      if (ctaEl && window.matchMedia('(pointer: fine)').matches) {
        const xTo = gsap.quickTo(ctaEl, 'x', { duration: 0.3, ease: 'power3.out' });
        const yTo = gsap.quickTo(ctaEl, 'y', { duration: 0.3, ease: 'power3.out' });
        const onMove = (e: PointerEvent) => {
          const rect = ctaEl.getBoundingClientRect();
          const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.18;
          const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
          xTo(dx);
          yTo(dy);
        };
        const onLeave = () => {
          xTo(0);
          yTo(0);
        };
        ctaEl.addEventListener('pointermove', onMove);
        ctaEl.addEventListener('pointerleave', onLeave);
      }
    }, heroStageRef);

    const timer = window.setInterval(() => {
      setHeroStageIdx((prev) => (prev + 1) % 6);
    }, 3200);

    return () => {
      window.clearInterval(timer);
      ctx.revert();
    };
  }, [view]);

  const applyAnalyzeResult = useCallback(
    async (res: {
      state: BackendState;
      findings?: BackendFinding[];
      questions?: BackendQuestion[];
      scope?: BackendScopeItem[];
    }) => {
      setBackendState(res.state);
      const nextFindings = res.findings ?? res.state.findings ?? [];
      setFindings(mapFindings(nextFindings));
      if (res.questions) {
        setQuestions(mapQuestions(res.questions, res.state.replies));
      }
      const nextScope = res.scope ?? res.state.scope;
      if (nextScope && nextScope.length > 0) {
        setScopeItems(mapScope(nextScope));
      } else {
        try {
          const scopeRes = await updateScope(res.state, []);
          setBackendState(scopeRes.state);
          setScopeItems(
            scopeRes.items.length > 0
              ? mapScope(scopeRes.items)
              : fallbackScopeFromFindings(mapFindings(nextFindings)),
          );
        } catch {
          setScopeItems(fallbackScopeFromFindings(mapFindings(nextFindings)));
        }
      }
      setAnalysisShown(true);
      setApiError('');
    },
    [],
  );

  const handleAnalyze = async () => {
    const text = briefText.trim();
    if (!text) {
      setApiError('Please enter a client message to analyze.');
      return false;
    }
    setIsAnalyzing(true);
    setApiError('');
    try {
      const res = await analyzeBrief(text, backendState);
      await applyAnalyzeResult(res);
      notify('Brief analyzed with live backend.');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analysis failed';
      setApiError(msg);
      notify(msg);
      return false;
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSendReply = async (questionId: string) => {
    const reply = (replyDrafts[questionId] ?? '').trim();
    if (!reply) return;
    if (!backendState) {
      setQuestions((items) =>
        items.map((q) => (q.id === questionId ? { ...q, answered: true, answer: reply } : q)),
      );
      setReplyDrafts((prev) => ({ ...prev, [questionId]: '' }));
      notify('Reply recorded locally. Analyze a brief first to sync with backend.');
      return;
    }
    setIsSaving(true);
    setApiError('');
    try {
      const res = await submitReply(backendState, questionId, reply);
      await applyAnalyzeResult(res);
      setReplyDrafts((prev) => ({ ...prev, [questionId]: '' }));
      notify('Client reply processed and findings updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit reply';
      setApiError(msg);
      notify(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const counts = useMemo(
    () => ({
      Confirmed: findings.filter((item) => item.type === 'Confirmed').length,
      Unclear: findings.filter((item) => item.type === 'Unclear').length,
      Missing: findings.filter((item) => item.type === 'Missing').length,
      'AI Suggestion': findings.filter((item) => item.type === 'AI Suggestion').length,
    }),
    [findings],
  );

  const filteredFindings = useMemo(
    () => findings.filter((item) => activeFilter === 'All' || item.type === activeFilter),
    [activeFilter, findings],
  );

  const moveScope = async (id: string, phase: 1 | 2) => {
    setScopeItems((items) => items.map((item) => (item.id === id ? { ...item, phase } : item)));
    if (!backendState || id.startsWith('local-')) return;
    try {
      const res = await updateScope(backendState, [{ type: 'setPhase', id, phase }]);
      setBackendState(res.state);
      setScopeItems(mapScope(res.items));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update scope';
      setApiError(msg);
      notify(msg);
    }
  };

  const toggleScope = async (id: string) => {
    const target = scopeItems.find((i) => i.id === id);
    const nextIncluded = target ? !target.included : true;
    setScopeItems((items) =>
      items.map((item) => (item.id === id ? { ...item, included: nextIncluded } : item)),
    );
    if (!backendState || id.startsWith('local-')) return;
    try {
      const res = await updateScope(backendState, [
        { type: 'setLevel', id, level: nextIncluded ? 'required' : 'optional' },
      ]);
      setBackendState(res.state);
      setScopeItems(mapScope(res.items));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update scope';
      setApiError(msg);
      notify(msg);
    }
  };

  const addQuestion = () => {
    const text = newQuestion.trim();
    if (!text) return;
    setQuestions((items) => [
      ...items,
      { id: `custom-${Date.now()}`, text, reason: 'Added manually.', answered: false },
    ]);
    setNewQuestion('');
    notify('Question added.');
  };

  const exportBrief = async () => {
    let text = '';
    if (backendState) {
      try {
        const res = await generateBrief(backendState, 'markdown', true);
        text = typeof res.brief === 'string' ? res.brief : JSON.stringify(res.brief, null, 2);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to generate brief from backend';
        setApiError(msg);
        notify(msg);
        return;
      }
    } else {
      const included = scopeItems.filter((item) => item.included);
      text = [
        'BRIEFREADY — PROJECT BRIEF',
        '',
        'CONFIRMED REQUIREMENTS',
        ...findings.filter((f) => f.type === 'Confirmed').map((f) => `- ${f.title}: ${f.detail}`),
        '',
        'UNRESOLVED DECISIONS',
        ...findings
          .filter((f) => f.type === 'Unclear' || f.type === 'Missing')
          .map((f) => `- ${f.title}: ${f.detail}`),
        '',
        'SCOPE',
        ...included.map((i) => `- Phase ${i.phase}: ${i.title}`),
      ].join('\n');
    }
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = backendState ? 'briefready-project-brief.md' : 'briefready-sample-brief.txt';
    anchor.click();
    URL.revokeObjectURL(url);
    notify('Project brief downloaded.');
  };

  if (view === 'landing') {
    return (
      <div ref={heroStageRef}>
        <header className="site-header">
          <div className="wrap site-header-inner">
            <BrandLogo onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
            <nav className="site-nav">
              <a href="#problem">The problem</a>
              <a href="#process">How it works</a>
            </nav>
            <div className="site-header-actions">
              <button className="btn btn-quiet" onClick={() => openWorkspace('overview')}>
                Workspace
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => openWorkspace('analyze')}>
                Analyze brief <ArrowUpRight size={15} />
              </button>
            </div>
            <button
              className="mobile-menu-btn"
              onClick={() => setMobileMenu(!mobileMenu)}
              aria-label="Toggle navigation"
            >
              {mobileMenu ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
          {mobileMenu && (
            <div className="mobile-drawer">
              <a href="#problem" onClick={() => setMobileMenu(false)}>
                The problem
              </a>
              <a href="#process" onClick={() => setMobileMenu(false)}>
                How it works
              </a>
              <button className="btn btn-primary btn-sm" onClick={() => openWorkspace('analyze')}>
                Analyze brief
              </button>
            </div>
          )}
        </header>

        <main>
          <section className="hero">
            <div className="wrap hero-grid">
              <div className="hero-copy">
                <span className="hero-kicker">Clarity before commitment</span>
                <h1 className="hero-title">
                  Turn unclear briefs into <em>agreed scope.</em>
                </h1>
                <p className="hero-subtitle">
                  BriefReady transforms scattered client conversations into clear requirements,
                  evidence-backed decisions and an agreed project scope.
                </p>
                <div className="hero-cta-row">
                  <button
                    ref={magneticCtaRef}
                    className="btn btn-primary"
                    onClick={() => openWorkspace('analyze')}
                  >
                    Analyze a brief <ArrowUpRight size={16} className="icon-arrow-up-right" />
                  </button>
                  <a className="btn btn-quiet" href="#process">
                    How it works <ArrowRight size={15} className="icon-arrow-right" />
                  </a>
                </div>
              </div>

              <div className="hero-stage-wrap">
                <div
                  ref={stageCardRef}
                  className="hero-stage"
                  aria-label="BriefReady analysis demonstration"
                >
                  <div className="stage-depth-layer layer-evidence" aria-hidden="true">
                  <span>01 / EVIDENCE</span><b>Original wording</b>
                </div>
                <div className="stage-depth-layer layer-scope" aria-hidden="true">
                  <span>02 / SCOPE</span><b>Delivery boundaries</b>
                </div>
                <div className="stage-depth-layer layer-brief" aria-hidden="true">
                  <span>03 / BRIEF</span><b>Ready for agreement</b>
                </div>
                <div className="stage-header">
                    <span className="stage-indicator">
                      <span className="stage-dot" />
                      {heroStages[heroStageIdx].status}
                    </span>
                    <span>Evidence attached</span>
                  </div>

                  <div className="stage-journey-bar" role="tablist" aria-label="BriefReady workflow stages">
                    {heroStages.map((st, idx) => (
                      <button
                        key={st.id}
                        role="tab"
                        aria-selected={heroStageIdx === idx}
                        className={`stage-step-pill ${heroStageIdx === idx ? 'active' : ''}`}
                        onClick={() => setHeroStageIdx(idx)}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                <div className="stage-message">
                  <span className="stage-label">Client message</span>
                  <p>
                    “We need a <mark>modern</mark> website for our coffee brand. Customers should
                    browse coffees and order online. We need it <mark>quickly</mark>.”
                  </p>
                </div>

                <div className="stage-findings">
                  <div className="stage-finding-row">
                    <div className="stage-finding-left">
                      <div>
                        <b>Product browsing &amp; online ordering</b>
                        <small>Directly stated in client message</small>
                      </div>
                    </div>
                    <span className="stage-tag tag-confirmed">Confirmed</span>
                  </div>

                  <div className="stage-finding-row">
                    <div className="stage-finding-left">
                      <div>
                        <b>“Modern” direction &amp; “quickly” timeline</b>
                        <small>Needs visual references and exact date</small>
                      </div>
                    </div>
                    <span className="stage-tag tag-unclear">Unclear</span>
                  </div>

                  <div className="stage-finding-row">
                    <div className="stage-finding-left">
                      <div>
                        <b>Payment &amp; shipping rules</b>
                        <small>Not yet provided by client</small>
                      </div>
                    </div>
                    <span className="stage-tag tag-missing">Missing</span>
                  </div>
                </div>

                <div className="stage-scope-bar">
                  <span>{heroStages[heroStageIdx].footerLeft}</span>
                  <strong>{heroStages[heroStageIdx].footerRight}</strong>
                </div>
              </div>
              </div>
            </div>
          </section>

          <div className="landing-flow-rail" aria-label="Six steps from message to agreed brief">
            {['Message', 'Extract', 'Evidence', 'Questions', 'Scope', 'Brief'].map((step, index) => (
              <div className="landing-flow-step" key={step}>
                <span>{String(index + 1).padStart(2, '0')}</span><b>{step}</b>
              </div>
            ))}
          </div>

          <section className="editorial-section reveal-section" id="problem">
            <div className="wrap">
              <div className="section-header">
                <span className="section-eyebrow">The cost of guessing</span>
                <h2 className="section-title">
                  A vague brief is an <em>expensive</em> starting point.
                </h2>
                <p className="section-lead">
                  Unchecked assumptions turn promising projects into rounds of rework. BriefReady
                  keeps every requirement tied to what the client actually said.
                </p>
              </div>
              <div className="editorial-three-col">
                <article className="editorial-card">
                  <span className="editorial-card-num">01</span>
                  <h3>Different assumptions</h3>
                  <p>Client and builder picture two different products when “modern” goes undefined.</p>
                </article>
                <article className="editorial-card">
                  <span className="editorial-card-num">02</span>
                  <h3>Rework piles up</h3>
                  <p>Decisions are revisited after implementation begins instead of before.</p>
                </article>
                <article className="editorial-card">
                  <span className="editorial-card-num">03</span>
                  <h3>Scope gets disputed</h3>
                  <p>Clear boundaries between Phase 1 essentials and later ideas prevent surprises.</p>
                </article>
              </div>
            </div>
          </section>

          <section className="editorial-section-dark reveal-section" id="process">
            <div className="wrap">
              <div className="section-header">
                <span className="section-eyebrow">The BriefReady flow</span>
                <h2 className="section-title">
                  Clarity is a process, <em>not a guess.</em>
                </h2>
                <p className="section-lead">
                  Every step preserves the original client wording so decisions remain traceable.
                </p>
              </div>
              <div className="process-grid">
                <div className="process-item">
                  <span>01</span>
                  <b>Analyze brief</b>
                  <p>Extract intent, constraints, and ambiguity from raw client messages.</p>
                </div>
                <div className="process-item">
                  <span>02</span>
                  <b>Evidence &amp; findings</b>
                  <p>Separate confirmed facts from unclear items, missing details, and suggestions.</p>
                </div>
                <div className="process-item">
                  <span>03</span>
                  <b>Clarify &amp; agree scope</b>
                  <p>Ask focused questions, process replies, and export a structured final brief.</p>
                </div>
              </div>
            </div>
          </section>
          <section className="try-demo-section reveal-section" id="try-demo">
            <div className="wrap demo-grid">
              <div className="demo-copy">
                <span className="section-eyebrow">Experience the workflow</span>
                <h2 className="section-title">Start with the message.<br /><em>Leave with clarity.</em></h2>
                <p className="section-lead">
                  Paste a real client request. BriefReady will extract evidence-backed requirements,
                  identify the decisions still needed, and organise the delivery scope.
                </p>
                <div className="demo-proof-list">
                  <span><CheckCircle2 size={16} /> Original wording preserved</span>
                  <span><CheckCircle2 size={16} /> Findings linked to evidence</span>
                  <span><CheckCircle2 size={16} /> Questions and scope in one flow</span>
                </div>
              </div>
              <div className="demo-shell">
                <div className="demo-shell-top">
                  <div><span className="stage-dot" /> LIVE BRIEF DEMO</div>
                  <span>01 / 06</span>
                </div>
                <label className="demo-label" htmlFor="landing-brief">Client message</label>
                <textarea
                  id="landing-brief"
                  className="demo-textarea"
                  value={briefText}
                  onChange={(event) => setBriefText(event.target.value)}
                  placeholder="Paste a client message..."
                />
                <div className="demo-footer">
                  <span>{briefText.trim().split(/\s+/).filter(Boolean).length} words · {briefText.length} characters</span>
                  <button
                    className="btn btn-primary"
                    disabled={isAnalyzing}
                    onClick={() => {
                      void handleAnalyze().then((ok) => {
                        if (ok) openWorkspace('overview');
                      });
                    }}
                  >
                    {isAnalyzing ? 'Analysing…' : 'Analyse this brief'} <ArrowUpRight size={16} />
                  </button>
                </div>
                {apiError && <p className="demo-error" role="alert">{apiError}</p>}
              </div>
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <div className="wrap site-footer-inner">
            <BrandLogo onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
            <span>Evidence-backed project briefs</span>
            <span>© 2026 BriefReady</span>
          </div>
        </footer>
      </div>
    );
  }

  const unresolvedFindings = findings.filter(
    (f) => f.type === 'Unclear' || f.type === 'Missing',
  );
  const answeredQuestions = questions.filter((question) => question.answered).length;
  const questionProgress = questions.length
    ? Math.round((answeredQuestions / questions.length) * 100)
    : 100;
  const readinessPercent = findings.length
    ? Math.round((counts.Confirmed / findings.length) * 100)
    : 0;

  return (
    <div className="workspace-shell">
      <header className="workspace-topbar">
        <div className="workspace-topbar-inner">
          <BrandLogo
            onClick={() => {
              setView('landing');
              setMobileMenu(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
          <nav className="workspace-nav" aria-label="Workspace navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`workspace-nav-btn ${view === item.id ? 'active' : ''}`}
                onClick={() => setView(item.id)}
              >
                <item.icon size={15} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="workspace-status">
            <span className={`status-dot ${backendOnline === false ? 'offline' : ''}`} />
            <span>
              {backendOnline ? 'LIVE BACKEND' : backendOnline === false ? 'BACKEND OFFLINE' : 'CONNECTING'}
            </span>
          </div>
          <button
            className="mobile-menu-btn"
            style={{ color: 'var(--ivory)', borderColor: 'var(--border-dark)' }}
            onClick={() => setMobileMenu(!mobileMenu)}
            aria-label="Toggle workspace navigation"
          >
            {mobileMenu ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
        {mobileMenu && (
          <div className="mobile-drawer">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`workspace-nav-btn ${view === item.id ? 'active' : ''}`}
                onClick={() => {
                  setView(item.id);
                  setMobileMenu(false);
                }}
              >
                <item.icon size={15} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}
      </header>

      <nav className="workspace-progress-rail" aria-label="Brief workflow">
        {navItems.map((item, index) => (
          <button
            key={item.id}
            className={`workspace-progress-step ${view === item.id ? 'active' : ''} ${analysisShown && index > 0 ? 'visited' : ''}`}
            onClick={() => openWorkspace(item.id)}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <b>{item.label}</b>
          </button>
        ))}
      </nav>

      <main className="workspace-main">
        {view === 'overview' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Project overview</h1>
                <p>
                  {backendState
                    ? `Active ${backendState.domain} brief with ${findings.length} findings and ${questions.filter((q) => !q.answered).length} open questions.`
                    : 'Review project readiness, unresolved requirements, and your next best action.'}
                </p>
              </div>
              <button className="btn btn-primary" onClick={() => openWorkspace('analyze')}>
                Analyze brief <ArrowUpRight size={16} />
              </button>
            </div>

            <div className="readiness-row">
              <div className="readiness-cell readiness-confirmed">
                <span>Confirmed</span>
                <b>{counts.Confirmed}</b>
              </div>
              <div className="readiness-cell readiness-unclear">
                <span>Unclear</span>
                <b>{counts.Unclear}</b>
              </div>
              <div className="readiness-cell readiness-missing">
                <span>Missing</span>
                <b>{counts.Missing}</b>
              </div>
              <div className="readiness-cell readiness-suggestion">
                <span>AI suggestions</span>
                <b>{counts['AI Suggestion']}</b>
              </div>
            </div>

            <section className="readiness-insight">
              <div
                className="readiness-dial"
                style={{ background: `conic-gradient(var(--sage-500) ${readinessPercent}%, var(--paper-200) 0)` }}
                aria-label={`${readinessPercent}% of findings are confirmed`}
              >
                <div><strong>{readinessPercent}%</strong><span>confirmed</span></div>
              </div>
              <div className="readiness-insight-copy">
                <span className="section-eyebrow">Brief readiness</span>
                <h2>{unresolvedFindings.length === 0 ? 'Ready for review' : `Needs ${unresolvedFindings.length} decisions`}</h2>
                <p>
                  {counts.Confirmed} of {findings.length} findings are confirmed. Unclear and missing
                  items remain visible until the client resolves them.
                </p>
              </div>
              <div className="readiness-insight-meta">
                <span>OPEN QUESTIONS</span>
                <strong>{questions.filter((question) => !question.answered).length}</strong>
              </div>
            </section>

            <div className="overview-grid">
              <section className="panel">
                <h2 className="panel-title">Workflow</h2>
                <p className="panel-subtitle">Move from raw client message to an agreed brief.</p>
                <div className="flow-list">
                  {navItems.slice(1).map((item, idx) => (
                    <button key={item.id} className="flow-row" onClick={() => openWorkspace(item.id)}>
                      <div className="flow-row-left">
                        <item.icon size={16} />
                        <div>
                          <b>{item.label}</b>
                          <small>
                            {
                              [
                                'Paste and analyze the client message',
                                'Inspect confirmed, unclear, and missing items',
                                'Ask questions and process client replies',
                                'Organize Phase 1 and Phase 2 deliverables',
                                'Review and export the final document',
                              ][idx]
                            }
                          </small>
                        </div>
                      </div>
                      <ArrowRight size={15} />
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel">
                <h2 className="panel-title">Next best action</h2>
                <p className="panel-subtitle">Unresolved items that need a decision.</p>
                <div className="attention-list">
                  {unresolvedFindings.length === 0 ? (
                    <div className="empty-state">All current findings are resolved.</div>
                  ) : (
                    unresolvedFindings.slice(0, 2).map((f, idx) => (
                      <div key={f.id} className="attention-item">
                        <span className={`status-label ${findingStatusClass[f.type]}`}>{f.type}</span>
                        <b>{f.title}</b>
                        <p>{f.detail}</p>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => openWorkspace(idx === 0 ? 'questions' : 'findings')}
                        >
                          {idx === 0 ? 'Review questions' : 'View finding'} <ArrowRight size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}

        {view === 'analyze' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Analyze brief</h1>
                <p>Paste a client message or email to extract requirements, gaps, and clarifying questions.</p>
              </div>
              <span className="word-meta">
                {backendState ? `Domain: ${backendState.domain}` : 'Ready to analyze'}
              </span>
            </div>

            <div className="analyze-grid">
              <section className="panel">
                <h2 className="panel-title">Client message</h2>
                <p className="panel-subtitle">Original wording is preserved for evidence tracking.</p>
                <div className="example-chips" aria-label="Example client briefs">
                  <span>TRY AN EXAMPLE</span>
                  <button type="button" onClick={() => setBriefText(sampleBrief)}>Coffee brand website</button>
                  <button type="button" onClick={() => setBriefText('We need a simple mobile app for our local fitness studio. Members should book classes, view their schedules, and receive reminders. We want it launched before the new season, but we have not decided how payments or cancellations should work.')}>Fitness mobile app</button>
                  <button type="button" onClick={() => setBriefText('We need a dashboard for our sales team to track leads, pipeline value, and monthly performance. It should connect to our existing CRM, show useful reports, and be easy for managers to use. We need an initial release soon, but access rules and exact integrations are still open.')}>SaaS dashboard</button>
                </div>
                <textarea
                  className="brief-textarea"
                  value={briefText}
                  onChange={(e) => {
                    setBriefText(e.target.value);
                    setAnalysisShown(false);
                  }}
                  aria-label="Client brief text"
                />
                <div className="editor-actions">
                  <span className="word-meta">
                    {briefText.trim().split(/\s+/).filter(Boolean).length} words
                  </span>
                  <button className="btn btn-primary" onClick={handleAnalyze} disabled={isAnalyzing}>
                    {isAnalyzing ? 'Analyzing...' : 'Analyze brief'} <Sparkles size={15} />
                  </button>
                </div>
                {apiError && <div className="notice-box error">{apiError}</div>}
                <div className={`analysis-progress ${isAnalyzing ? 'is-running' : ''}`} aria-live="polite">
                  <div className="analysis-scan" />
                  <div className="analysis-progress-heading">
                    <span className="stage-dot" />
                    {isAnalyzing ? 'Reading the brief…' : analysisShown ? 'Analysis complete' : 'The analysis sequence'}
                  </div>
                  <div className="analysis-step-list">
                    <span>01 <b>Extract intent</b></span>
                    <span>02 <b>Link evidence</b></span>
                    <span>03 <b>Check ambiguity</b></span>
                    <span>04 <b>Shape scope</b></span>
                  </div>
                </div>
                {analysisShown && !apiError && (
                  <div className="notice-box">
                    <span>
                      Analysis complete. Extracted {findings.length} findings and {questions.length}{' '}
                      clarification questions.
                    </span>
                    <button className="btn btn-quiet btn-sm" onClick={() => openWorkspace('findings')}>
                      View findings <ArrowRight size={14} />
                    </button>
                  </div>
                )}
              </section>

              <aside className="panel analysis-explainer">
                <span className="section-eyebrow">Evidence first</span>
                <h2 className="panel-title">How analysis works</h2>
                <p className="panel-subtitle" style={{ marginTop: '8px' }}>
                  Confirmed requirements always point back to exact client quotes. Unclear or missing
                  details become targeted clarification questions.
                </p>
                <div className="analysis-explainer-visual">
                  <div className="raw-message">“We need a <em>modern</em> website… <em>quickly</em>.”</div>
                  <div className="extract-connector"><ArrowDown size={16} /></div>
                  <div className="extract-outcomes">
                    <span className="type-confirmed">Confirmed</span>
                    <span className="type-unclear">Unclear</span>
                    <span className="type-missing">Missing</span>
                  </div>
                </div>
                <p className="analysis-footnote">No requirement is promoted to confirmed without evidence.</p>
              </aside>
            </div>
          </>
        )}

        {view === 'findings' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Findings</h1>
                <p>Evidence-backed requirements separated from unclear items, gaps, and suggestions.</p>
              </div>
              <span className="word-meta">{findings.length} total</span>
            </div>

            <div className="filter-bar">
              {(['All', 'Confirmed', 'Unclear', 'Missing', 'AI Suggestion'] as const).map((filter) => (
                <button
                  key={filter}
                  className={`filter-tab ${activeFilter === filter ? 'active' : ''}`}
                  onClick={() => setActiveFilter(filter)}
                >
                  {filter === 'All' ? `All · ${findings.length}` : `${filter} · ${counts[filter]}`}
                </button>
              ))}
            </div>

            <div className="findings-stack">
              {filteredFindings.map((finding) => (
                <article className={`finding-card ${findingCardClass[finding.type]}`} key={finding.id}>
                  <button
                    className="finding-trigger"
                    onClick={() => setDetailFinding(detailFinding === finding.id ? null : finding.id)}
                  >
                    <div className="finding-body">
                      <div className="finding-head">
                        <b>{finding.title}</b>
                        <span className={`status-label ${findingStatusClass[finding.type]}`}>
                          {finding.type}
                        </span>
                      </div>
                      <p className="finding-detail">{finding.detail}</p>
                      {finding.quote && <span className="finding-quote">{finding.quote}</span>}
                    </div>
                    <ChevronDown
                      size={16}
                      style={{
                        transform: detailFinding === finding.id ? 'rotate(180deg)' : 'none',
                        transition: 'transform 160ms ease',
                      }}
                    />
                  </button>
                  {detailFinding === finding.id && (
                    <div className="finding-expanded">
                      <strong>{finding.source ?? 'No client evidence attached'}</strong>
                      <p style={{ marginTop: '4px' }}>
                        {finding.type === 'AI Suggestion'
                          ? 'Proposal only. Confirm with the client before adding to agreed scope.'
                          : finding.type === 'Missing'
                            ? 'No supporting client statement is available yet.'
                            : 'Backed by the client wording shown above.'}
                      </p>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}

        {view === 'questions' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Clarification questions</h1>
                <p>Turn ambiguity into focused client replies that update your findings.</p>
              </div>
              <span className="word-meta">
                {questions.filter((q) => !q.answered).length} open
              </span>
            </div>

            <div className="questions-grid">
              <div className="question-stack">
                {questions.map((question) => (
                  <article
                    key={question.id}
                    className={`question-card ${question.answered ? 'answered' : ''}`}
                  >
                    <div className="question-top">
                      <div>
                        <b>{question.text}</b>
                        <p>{question.reason}</p>
                      </div>
                      {question.answered && (
                        <span className="status-label status-confirmed">Answered</span>
                      )}
                    </div>
                    {question.answer && (
                      <div className="client-reply-box">
                        <span>Client reply</span>
                        {question.answer}
                      </div>
                    )}
                    {!question.answered && (
                      <div className="reply-form">
                        <input
                          className="text-input"
                          value={replyDrafts[question.id] ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [question.id]: e.target.value }))
                          }
                          onKeyDown={(e) => e.key === 'Enter' && handleSendReply(question.id)}
                          placeholder="Paste or type client reply..."
                          aria-label={`Reply to ${question.text}`}
                        />
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={isSaving}
                          onClick={() => handleSendReply(question.id)}
                        >
                          {isSaving ? 'Sending...' : 'Send reply'}
                        </button>
                      </div>
                    )}
                  </article>
                ))}

                <div className="reply-form">
                  <input
                    className="text-input"
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addQuestion()}
                    placeholder="Add a custom clarification question..."
                    aria-label="New clarification question"
                  />
                  <button className="btn btn-secondary btn-sm" onClick={addQuestion}>
                    <Plus size={15} /> Add question
                  </button>
                </div>
              </div>

              <aside className="panel closure-panel">
                <span className="section-eyebrow">Client alignment</span>
                <h2 className="panel-title">Closing gaps</h2>
                <div className="closure-progress">
                  <div
                    className="closure-ring"
                    style={{ background: `conic-gradient(var(--sage-500) ${questionProgress}%, var(--paper-200) 0)` }}
                    aria-label={`${questionProgress}% of questions answered`}
                  >
                    <div><strong>{questionProgress}%</strong><span>resolved</span></div>
                  </div>
                  <div>
                    <strong>{answeredQuestions} of {questions.length}</strong>
                    <p>clarification questions answered</p>
                  </div>
                </div>
                <div className="closure-checklist">
                  <span className="closure-check-row"><CheckCircle2 size={16} /> Original client wording retained</span>
                  <span className="closure-check-row"><CheckCircle2 size={16} /> Replies update backend findings</span>
                  <span className="closure-check-row"><CheckCircle2 size={16} /> Unresolved items stay visible</span>
                </div>
                <p className="analysis-footnote">Each reply is re-analysed to update evidence and open decisions.</p>
              </aside>
            </div>
          </>
        )}

        {view === 'scope' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Scope simulator</h1>
                <p>Organize deliverables between Phase 1 launch essentials and Phase 2 enhancements.</p>
              </div>
              <span className="word-meta">
                {scopeItems.filter((i) => i.included).length} required
              </span>
            </div>

            <section className="decision-deck">
              <div className="decision-deck-heading">
                <div>
                  <span className="section-eyebrow">Before commitment</span>
                  <h2>Needs a decision</h2>
                </div>
                <span className="decision-count">{unresolvedFindings.length} open items</span>
              </div>
              {unresolvedFindings.length > 0 ? (
                <div className="decision-card-grid">
                  {unresolvedFindings.map((item) => (
                    <article className={`decision-card ${findingCardClass[item.type]}`} key={item.id}>
                      <span className={`status-label ${findingStatusClass[item.type]}`}>{item.type}</span>
                      <b>{item.title}</b>
                      <p>{item.detail}</p>
                      {item.quote && <blockquote>{item.quote}</blockquote>}
                      <button className="btn btn-secondary btn-sm" onClick={() => openWorkspace('questions')}>
                        Clarify this item <ArrowRight size={14} />
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="decision-all-clear"><CheckCircle2 size={17} /> No unresolved items in the current brief.</p>
              )}
            </section>

            <div className="scope-summary-strip">
              <div><span>PHASE 01</span><strong>{scopeItems.filter((item) => item.phase === 1).length} items</strong></div>
              <div><span>PHASE 02</span><strong>{scopeItems.filter((item) => item.phase === 2).length} items</strong></div>
              <div><span>SCOPE WEIGHT</span><strong>{scopeItems.filter((item) => item.included).length} required</strong></div>
              <div className="scope-weight-track"><span style={{ width: `${scopeItems.length ? (scopeItems.filter((item) => item.included).length / scopeItems.length) * 100 : 0}%` }} /></div>
            </div>

            <div className="scope-grid">
              {([1, 2] as const).map((phase) => {
                const phaseItems = scopeItems.filter((item) => item.phase === phase);
                return (
                  <section
                    className="scope-column"
                    key={phase}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const itemId = event.dataTransfer.getData('text/plain');
                      if (itemId) void moveScope(itemId, phase);
                    }}
                  >
                    <div className="scope-col-header">
                      <div>
                        <span>Phase 0{phase}</span>
                        <h3>{phase === 1 ? 'Required for launch' : 'Optional / deferred'}</h3>
                      </div>
                      <span className="word-meta">{phaseItems.length} items</span>
                    </div>

                    {phaseItems.length === 0 ? (
                      <div className="empty-state">
                        No deliverables in Phase {phase}. Analyze a brief with concrete features or
                        confirm requirements in Questions to populate scope.
                      </div>
                    ) : (
                      phaseItems.map((item) => (
                        <article
                          key={item.id}
                          className={`scope-item ${!item.included ? 'excluded' : ''}`}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', item.id);
                          }}
                        >
                          <button
                            className={`scope-check ${item.included ? 'checked' : ''}`}
                            onClick={() => toggleScope(item.id)}
                            aria-label={item.included ? 'Mark optional' : 'Mark required'}
                          >
                            {item.included && <Check size={13} />}
                          </button>
                          <div className="scope-item-copy">
                            <b>{item.title}</b>
                            <p>{item.note}</p>
                          </div>
                          <button
                            className="btn btn-quiet btn-sm"
                            title={phase === 1 ? 'Move to Phase 2' : 'Move to Phase 1'}
                            onClick={() => moveScope(item.id, phase === 1 ? 2 : 1)}
                          >
                            {phase === 1 ? <ArrowRight size={15} /> : <ArrowLeft size={15} />}
                          </button>
                        </article>
                      ))
                    )}
                  </section>
                );
              })}
            </div>
          </>
        )}

        {view === 'final' && (
          <>
            <div className="workspace-page-header">
              <div>
                <h1>Final brief</h1>
                <p>Structured project document ready for client review and sign-off.</p>
              </div>
              <div className="final-header-actions">
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <FileCheck2 size={15} /> Print / PDF
                </button>
                <button className="btn btn-primary" onClick={exportBrief}>
                  <Download size={15} /> Export Markdown
                </button>
              </div>
            </div>

            <div className="brief-layout">
              <aside className="brief-toc">
                <span className="section-eyebrow">IN THIS BRIEF</span>
                <a href="#brief-confirmed">Confirmed requirements</a>
                <a href="#brief-decisions">Unresolved decisions</a>
                <a href="#brief-phase-one">Phase 1 · Launch</a>
                <a href="#brief-phase-two">Phase 2 · Later</a>
                {unresolvedFindings.length === 0 && backendState && (
                  <span className="signoff-stamp"><CheckCircle2 size={15} /> Ready for sign-off</span>
                )}
              </aside>
              <article className="brief-document">
              <div className="brief-doc-header">
                <span className="section-eyebrow">Project brief</span>
                <h2>{backendState ? `${backendState.domain} project brief` : 'Sample project brief'}</h2>
                <p className="panel-subtitle">
                  {backendState
                    ? 'Generated from live backend analysis and client replies.'
                    : 'Analyze a brief to generate a live project document.'}
                </p>
              </div>

              <div className="brief-doc-section" id="brief-confirmed">
                <h3>01. Confirmed requirements ({counts.Confirmed})</h3>
                {findings.filter((f) => f.type === 'Confirmed').length === 0 ? (
                  <p className="panel-subtitle">No confirmed requirements yet.</p>
                ) : (
                  findings
                    .filter((f) => f.type === 'Confirmed')
                    .map((f) => (
                      <div className="brief-doc-row" key={f.id}>
                        <b>{f.title}</b>
                        <p>{f.detail}</p>
                      </div>
                    ))
                )}
              </div>

              <div className="brief-doc-section" id="brief-decisions">
                <h3>02. Unresolved decisions ({counts.Unclear + counts.Missing})</h3>
                {unresolvedFindings.length === 0 ? (
                  <p className="panel-subtitle">No unresolved decisions.</p>
                ) : (
                  unresolvedFindings.map((f) => (
                    <div className="brief-doc-row" key={f.id}>
                      <b>{f.title}</b>
                      <p>{f.detail}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="brief-doc-section" id="brief-phase-one">
                <h3>03. Phase 1 · Required for launch</h3>
                {scopeItems.filter((item) => item.phase === 1).length === 0 ? (
                  <p className="panel-subtitle">No launch deliverables have been confirmed yet.</p>
                ) : (
                  scopeItems.filter((item) => item.phase === 1).map((item) => (
                    <div className="brief-doc-row" key={item.id}>
                      <b>{item.title}</b>
                      <p>{item.note}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="brief-doc-section" id="brief-phase-two">
                <h3>04. Phase 2 · Optional / deferred</h3>
                {scopeItems.filter((item) => item.phase === 2).length === 0 ? (
                  <p className="panel-subtitle">No deferred items have been proposed yet.</p>
                ) : (
                  scopeItems.filter((item) => item.phase === 2).map((item) => (
                    <div className="brief-doc-row" key={item.id}>
                      <b>{item.title}</b>
                      <p>{item.note}</p>
                    </div>
                  ))
                )}
              </div>
              </article>
            </div>
          </>
        )}
      </main>

      <footer className="workspace-footer">
        <span>BriefReady</span>
        <span>{backendOnline ? 'CONNECTED TO BACKEND' : 'BACKEND OFFLINE'}</span>
      </footer>

      {toast && (
        <div className="toast">
          <CheckCircle2 size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
