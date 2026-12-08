/// <reference types="vite/client" />

export type BackendLabel = 'confirmed' | 'unclear' | 'missing' | 'ai_suggestion';

export interface BackendQuote {
  text: string;
  start: number;
  end: number;
  from: 'original' | string;
}

export interface BackendFinding {
  id: string;
  item: string;
  label: BackendLabel;
  summary: string;
  quotes: BackendQuote[];
  source: string;
  risk?: string;
}

export interface BackendQuestion {
  id: string;
  item: string;
  text: string;
  reason?: string;
  priority?: number;
}

export interface BackendScopeItem {
  id: string;
  title: string;
  level: 'required' | 'optional';
  phase: 1 | 2;
  acceptance?: string;
  findingIds?: string[];
}

export interface BackendReply {
  id: string;
  questionId: string;
  text: string;
}

export interface BackendState {
  v: 1;
  domain: 'website' | 'video';
  original: string;
  replies: BackendReply[];
  findings: BackendFinding[];
  items?: unknown[];
  asked: string[];
  scope?: BackendScopeItem[];
}

export interface AnalyzeResponse {
  state: BackendState;
  findings?: BackendFinding[];
  questions?: BackendQuestion[];
  scope?: BackendScopeItem[];
  brief?: unknown;
  mode?: string;
  meta?: { requestId: string; latencyMs: number };
}

export type ScopeOp =
  | { type: 'add'; title: string; level?: 'required' | 'optional' }
  | { type: 'remove'; id: string }
  | { type: 'rename'; id: string; title: string }
  | { type: 'setLevel'; id: string; level: 'required' | 'optional' }
  | { type: 'setPhase'; id: string; phase: 1 | 2 }
  | { type: 'setAcceptance'; id: string; acceptance: string };

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string }; message?: string })?.error?.message ||
      (data as { message?: string })?.message ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function checkHealth(): Promise<{ status: string; uptimeSec: number }> {
  return request('/health', { method: 'GET' });
}

export async function analyzeBrief(
  original: string,
  prevState?: BackendState | null,
): Promise<AnalyzeResponse> {
  const body = prevState && prevState.original === original
    ? {
        v: 1 as const,
        domain: prevState.domain,
        original,
        replies: prevState.replies,
        findings: prevState.findings,
        asked: prevState.asked,
        ...(prevState.scope ? { scope: prevState.scope } : {}),
      }
    : {
        v: 1 as const,
        original,
        replies: [],
        findings: [],
        asked: [],
      };
  return request<AnalyzeResponse>('/api/analyze', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function submitReply(
  state: BackendState,
  questionId: string,
  reply: string,
): Promise<AnalyzeResponse> {
  return request<AnalyzeResponse>('/api/reply', {
    method: 'POST',
    body: JSON.stringify({ state, questionId, reply }),
  });
}

export async function editFinding(
  state: BackendState,
  edits: Array<{ id: string; label?: BackendLabel; summary?: string; remove?: boolean }>,
): Promise<{ state: BackendState; findings: BackendFinding[] }> {
  return request('/api/findings/edit', {
    method: 'POST',
    body: JSON.stringify({ state, edits }),
  });
}

export async function updateScope(
  state: BackendState,
  ops: ScopeOp[],
): Promise<{ state: BackendState; items: BackendScopeItem[] }> {
  return request('/api/scope', {
    method: 'POST',
    body: JSON.stringify({ state, ops }),
  });
}

export async function generateBrief(
  state: BackendState,
  format: 'json' | 'markdown' | 'text' = 'markdown',
  includeClientMessage = true,
): Promise<{ brief: string | unknown; clientMessage?: string }> {
  return request('/api/brief', {
    method: 'POST',
    body: JSON.stringify({ state, format, includeClientMessage }),
  });
}
