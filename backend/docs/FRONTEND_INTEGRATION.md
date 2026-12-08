# BriefReady frontend integration contract

## Base URL and browser access

- Local API: `http://localhost:8080`
- Set `CORS_ORIGIN` to the exact frontend origin(s), comma-separated.
- Do not place `GEMINI_API_KEY` or any provider credential in frontend code.
- `GET /api/meta` reports configured provider states and request limits.
- `GET /health` is a liveness check. `GET /ready` is the deployment readiness check; it returns 503 when `ML_NLP_REQUIRED=true` and the classifier is unavailable.

## State model: client-carried, not server-persisted

The API is intentionally stateless. It does not currently create accounts, sessions, or database records. The frontend must keep the latest `state` returned by `/api/analyze` or `/api/reply` and send that state to subsequent stateful endpoints. Persist it in the user's chosen client-side storage if it must survive a browser reload.

Do not reconstruct the state from only visible UI fields. Pass the complete returned `state` object so findings, evidence quotes, replies, asked-question IDs and scope edits survive each step.

The state envelope contains:

```json
{
  "v": 1,
  "domain": "website",
  "original": "The original client brief",
  "replies": [],
  "findings": [],
  "items": [],
  "asked": [],
  "scope": []
}
```

`domain` is `website` or `video`. `items` is a derived checklist snapshot; the backend recalculates it during analysis. `scope` is user-editable and is preserved on subsequent `/api/analyze`, `/api/reply`, and `/api/brief` calls.

## Recommended UI flow

### 1. Analyze the original message

`POST /api/analyze`

```json
{
  "v": 1,
  "domain": "website",
  "original": "Build a website for my business with login and a contact page."
}
```

Store `response.state`. Render `response.findings`, `response.checklist`, `response.questions`, `response.readiness`, and `response.ai`.

### 2. Answer a generated question

Use the question's exact `id`, for example `q-budget` or `q-budget-fu`.

`POST /api/reply`

```json
{
  "state": { "...": "the complete latest response.state" },
  "questionId": "q-budget",
  "reply": "The budget is INR 50000."
}
```

Store the new response's `state`. The backend appends the reply, re-runs deterministic detection, runs local NLP first, then invokes Gemini according to server configuration. One narrower follow-up may be returned in `response.followUp` for an unclear partial answer. Do not repeatedly show the same initial question after it is marked deferred.

### 3. Edit a finding

`POST /api/findings/edit`

```json
{
  "state": { "...": "the complete latest state" },
  "edits": [
    { "id": "finding-id-from-response", "label": "confirmed" }
  ]
}
```

A user edit changes the finding source to `human`, but the evidence validator still verifies every quote. A confirmed or unclear finding without evidence is rejected.

### 4. Edit the project scope

`POST /api/scope`

```json
{
  "state": { "...": "the complete latest state" },
  "ops": [
    { "type": "add", "title": "FAQ section", "level": "optional" },
    { "type": "setPhase", "id": "scope-id-from-state", "phase": 2 }
  ]
}
```

Store `response.state`; the next `/api/brief` or `/api/analyze` request must use that state to preserve the edits.

Supported operations: `add`, `remove`, `rename`, `setLevel`, `setPhase`, `setAcceptance`. An acceptance criterion can only be attached to a human-originated scope item. Required items cannot be moved to Phase 2.

### 5. Generate a brief

`POST /api/brief`

```json
{
  "state": { "...": "the complete latest state" },
  "format": "json",
  "includeClientMessage": false
}
```

`format` may be `json`, `markdown`, or `text`.

### Other endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/meta` | Provider status, strategy and size limits |
| GET | `/api/samples` | Example input messages |
| POST | `/api/diff` | Compare `before` and `after` states |
| POST | `/api/client-message` | Create a copy-ready clarification message |

## AI status rendering

The default strategy is `local_nlp_gemini`:

1. The trained local NLP classifier runs first and returns labels/signals under `ai.localModel`.
2. Gemini receives the original message, reply context and local classifier signals as non-evidence hints.
3. Deterministic rules also run locally.
4. All confirmed/unclear findings pass evidence/quote validation and reconciliation.
5. When Gemini fails, the response sets `ai.fallback.used=true` and identifies `local_nlp_and_rules` or `rules_only` as the fallback path.

The local classifier is a supervised scikit-learn model, **not a generative local LLM**. It does not write natural-language answers. The fallback is structured local classification plus deterministic analysis, not offline Gemini-quality prose. Show `ai.providers` and `ai.fallback` honestly in the UI.

`ai_suggestion` is not a confirmed requirement; do not show it as accepted scope. Local ML predictions without exact user evidence are excluded from checklist readiness.

## Error response contract

Errors use this envelope:

```json
{
  "error": {
    "code": "invalid_input",
    "message": "Invalid request payload",
    "requestId": "server-generated-id"
  }
}
```

Handle at least HTTP 400 (invalid input), 413 (payload too large), 415 (wrong content type), 429 (rate limited), 500 (internal failure), and 503 (required provider unavailable). Retry 429/503 with bounded backoff; do not blindly repeat Gemini requests from the browser.

## Important trust and persistence limits

- The backend has no user authentication or server-side persistence yet; API state is client-carried. Do not treat it as a multi-tenant SaaS backend with private accounts until identity, ownership, database persistence and authorization are implemented.
- CORS is a browser policy, not authentication. Do not expose this unauthenticated Gemini-backed API directly to arbitrary public traffic. Put it behind an authenticated gateway or add proper server-side auth before public launch.
- The in-memory rate limiter, response cache, circuit breaker and Gemini daily quota are per process and reset on restart. They are not shared across replicas.
