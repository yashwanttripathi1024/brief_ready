# BriefReady

BriefReady converts a client's project message into an evidence-backed project brief. It identifies what was explicitly communicated, what remains unclear, and what must be confirmed before a project begins.

## Product invariants

- **No quote, no claim:** every `confirmed` or `unclear` finding must contain an exact quote verified against its original message or a specific client reply.
- **Missing stays unresolved:** the model must not fill missing information with assumptions.
- **AI suggestions are not facts:** `ai_suggestion` findings are excluded from confirmed brief sections, scope and readiness.
- **Human edits remain evidence checked:** a human label does not bypass quote verification.
- **Privacy by default:** the API is stateless and does not persist user text to a database or log request content.

## Architecture

1. **Local supervised NLP classifier** — a CPU scikit-learn model served by Python FastAPI. It predicts task-specific categories and auxiliary signals. This is a classifier, **not a generative local LLM**.
2. **Gemini** — optional contextual generative analysis through the server-side `@google/genai` SDK.
3. **Deterministic TypeScript engine** — exact rule detectors, requirement checklist, questions, scope, reconciliation and evidence validation.

### Default request order (`AI_STRATEGY=local_nlp_gemini`)

1. Deterministic rules inspect the original text and stored replies.
2. The local NLP classifier runs first. Its labels/signals are non-evidence hints and never establish a requirement.
3. Gemini receives the original text, reply context and local classifier signals as untrusted contextual hints.
4. Every model finding is checked against exact evidence and reconciled with deterministic findings and existing human-reviewed state.
5. If Gemini is missing, unavailable, rate-limited, quota-limited or returns invalid data, the response identifies a local fallback: `local_nlp_and_rules` or `rules_only`.

The fallback is structured local classification plus deterministic analysis. It is **not** an offline generative answer. The optional Ollama-compatible generative adapter exists separately, but it is disabled by default and is not needed for the current architecture.

## Model status and accuracy

The included artifact directory is `training/artifacts/offline_v1/`. It contains model version `briefready-nlp-offline-v1-seed42-22434e2f43b6`, with 12 category labels, 36 intent labels and auxiliary heads for ambiguity, contradiction, dependency, domain, language, modality, polarity, project domain and requirement type.

The artifact's `training_config.json` explicitly says:

- `provenance=synthetic`
- `annotation_status=candidate`
- `training_data_reviewed=false`
- `provisional_candidate_data_allowed=true`

The model is therefore a working provisional integration artifact, **not a production-validated classifier**. Internal synthetic held-out results must not be reported as real-world accuracy. The separate 72-example wording challenge returned category macro-F1 0.507 and intent macro-F1 0.343, showing a substantial generalization gap. Build an independent human-labelled evaluation set and report per-label/per-language precision, recall, macro-F1, calibration and abstention before depending on its predictions.

The 20,000-example synthetic candidate corpus was created in the developer's WSL project but is not required at inference time. Deployment needs the trained model artifacts, not the raw dataset. Human review and independent evaluation remain required before production claims.

## Requirements

- Node.js 24.x (the project and container use Node 24).
- CPython 3.12 for the classifier service and training dependencies.
- Docker Engine + Compose plugin for the two-container deployment.

## Local development

Install Node dependencies:

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Create `.env` from `.env.example`, configure `CORS_ORIGIN` and set the Gemini key server-side. Start the classifier in terminal 1:

```sh
source .venv-ml/bin/activate
export ML_NLP_ARTIFACTS_DIR="$PWD/training/artifacts/offline_v1"
uvicorn training.service.main:app --host 127.0.0.1 --port 8090
```

Start the API in terminal 2:

```sh
set -a
source .env
set +a
export ML_NLP_SERVICE_URL=http://127.0.0.1:8090
npm run dev
```

Safe status checks (do not generate a Gemini response or consume generation quota):

```sh
./scripts/smoke-test.sh
```

## Docker deployment

```sh
cp .env.example .env
# Edit .env: set your frontend's exact CORS origin and GEMINI_API_KEY.
docker compose -f compose.yaml config
docker compose -f compose.yaml build
docker compose -f compose.yaml up -d
```

Compose runs the Node API and Python classifier separately, does not publish the classifier port, and keeps the API bound to host loopback for a TLS reverse proxy. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## HTTP endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Liveness |
| GET | `/ready` | Required dependency readiness |
| GET | `/api/meta` | Provider status and limits |
| GET | `/api/samples` | Sample briefs |
| POST | `/api/analyze` | Analyze the original brief |
| POST | `/api/reply` | Append a reply and rerun analysis |
| POST | `/api/findings/edit` | Human finding edits with evidence validation |
| POST | `/api/scope` | Scope edits |
| POST | `/api/brief` | JSON, Markdown or text brief |
| POST | `/api/client-message` | Copy-ready clarification message |
| POST | `/api/diff` | Compare two states |

For payloads and state round-tripping, see [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md).

## Important production limits

This backend is a stateless integration/beta foundation, not yet a complete public multi-tenant SaaS:

- No end-user authentication, authorization, account model or database is included. The frontend carries the latest `state` between API requests.
- CORS is not authentication. Do not expose an unauthenticated Gemini-backed API directly to arbitrary internet traffic. Use an authenticated gateway or implement server-side identity/authorization first.
- Rate limits, cache, circuit breaker and Gemini daily quota are in-memory per process and reset on restart. They are not shared across replicas.
- A loaded classifier model is not proof of acceptable accuracy; the current model is synthetic/provisional as described above.
- Live Gemini connectivity and Docker image builds must be verified in the target environment.

See [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) for the latest audit and verification state.
