# BriefReady: Docker, Gemini Free Tier, and local-classifier verification

This guide covers the final backend verification steps. It does not require a paid subscription, paid hosting, or paid AI API tier.

## 1. What Docker build and startup actually do

Docker is optional local packaging. It is not an AI model, cloud hosting, or a subscription. Docker Engine Community and Docker Compose run on your own machine.

`docker compose build` creates local images from the repository's Dockerfiles:

- **API image:** builds the Node/Fastify service and installs its production dependencies in the runtime image.
- **Classifier image:** installs the pinned Python runtime dependencies and copies `training/artifacts/offline_v1` into a separate inference image.

The build may download base images and npm/Python packages once. It uses your computer's disk, network and CPU; it does not publish the app to the internet or create a cloud service.

`docker compose up -d` creates and starts the two containers in the background and creates a private Docker network:

- The API is exposed on `127.0.0.1:8080` by default.
- The Python classifier is reachable by the API at `http://classifier:8090` inside Docker. Port 8090 is not exposed publicly.
- Health checks check the classifier and API readiness.

The current backend does not have database-backed persistence, user accounts, or multi-user project ownership. Docker does not add those features. This is a local/self-hosted integration backend, not yet a public multi-user SaaS deployment.

### WSL Docker commands

The current WSL account has not refreshed its `docker` group membership yet. Until you close/reopen WSL (or run `wsl.exe --shutdown` from Windows PowerShell and reopen the distro), use `sudo`:

```bash
cd /mnt/d/astrocode/briefready_work
sudo docker compose -f compose.yaml build
sudo docker compose -f compose.yaml up -d
sudo docker compose -f compose.yaml ps
./scripts/smoke-test.sh
```

The smoke script checks `/health`, `/ready`, and `/api/meta`. It does **not** send a Gemini generation request and does not spend Gemini quota.

To inspect logs without printing `.env` or resolved Compose settings:

```bash
sudo docker compose -f compose.yaml logs --tail=100 api classifier
```

Stop the containers but keep local images:

```bash
sudo docker compose -f compose.yaml down
```

Do not use `chmod 666 /var/run/docker.sock`. Do not paste the output of `docker compose config` into chats or logs: resolved environment values can include secrets.

## 2. Gemini Developer API: free-tier-only setup

The backend uses the Gemini Developer API through `@google/genai` and model `gemini-3.8-flash`. Google's current pricing page lists the model's **Standard** input and output tokens as free of charge on the Free tier. Free access has model/project/region limits and may return quota or capacity errors. See the official [Gemini API pricing page](https://ai.google.dev/gemini-api/docs/pricing) and [JavaScript SDK documentation](https://googleapis.github.io/js-genai/).

To keep this project at zero API cost:

1. Create/use an API key in Google AI Studio on the **Free tier**.
2. Do not link/enable a billing account for the API project, and do not move the key/project to the Paid tier.
3. Do not enable Google Search or Maps grounding, paid service tiers, context caching or other billable add-ons.
4. Use only the model's Standard Free tier access. When Free-tier limits are reached, expect local NLP + deterministic-rules fallback.
5. Free-tier API content may be used by Google to improve products. Do not send confidential briefs, personal data or sensitive customer material unless you have permission and accept those terms.

The app-level daily cap is a usage guard, not a billing lock. It is stored in process memory and resets when the API process restarts. The actual no-charge guarantee depends on the Google project remaining on the Free tier with no billing account attached.

### Required `.env` values

Set these in the local `.env` file (not in frontend code or `compose.yaml`):

```dotenv
AI_ENABLED=true
AI_STRATEGY=local_nlp_gemini
AI_TIMEOUT_MS=15000
AI_MAX_OUTPUT_TOKENS=1200
AI_DAILY_CAP=25
AI_CONCURRENCY=1
AI_RATE_LIMIT_PER_MIN=3
CACHE_ENABLED=true
GEMINI_ENABLED=true
GEMINI_MODEL=gemini-3.8-flash
GEMINI_API_KEY=YOUR_ROTATED_FREE_TIER_KEY
ML_NLP_ENABLED=true
ML_NLP_REQUIRED=true
```

The prior key was exposed in a Compose output and must remain revoked. After creating a new key on the Google AI Studio Free tier, you can enter it without echoing it or editing `.env` manually:

```bash
cd /mnt/d/astrocode/briefready_work
python scripts/configure-free-tier.py
```

The script backs up `.env`, prompts for the key using hidden input, writes the local-first/free-tier settings above, and does not print the secret. Never commit the key, print it, put it in screenshots, expose it to the browser, or paste it into chat.

The integration makes a plain text `generateContent` request with a JSON response schema. It does not configure tools, search/map grounding, Flex/Priority service tiers, file uploads or batch jobs. The SDK is explicitly configured for one HTTP attempt per adapter attempt, and automatic continuation is disabled. The adapter controls its own one-time retry for transient 5xx errors and accounts for each retry against its app-level daily cap.

## 3. Gemini request path and fallback behavior

The `local_nlp_gemini` pipeline is:

1. The request enters the Node API and deterministic rules inspect the brief.
2. The local supervised NLP classifier runs first and returns category/intent signals and confidence values.
3. Gemini receives the original brief, reply context and local classifier signals as hints. Those signals are not treated as evidence.
4. Gemini returns structured candidate findings using `responseJsonSchema`.
5. Zod validates the generated structure; quote text and offsets are recomputed against the exact original/reply text; findings are reconciled with rule findings.
6. If Gemini is not configured, quota-limited, times out, fails, or its output is invalid, the API keeps local NLP + deterministic-rule results and marks the provider as degraded/fallback. It must not pretend local classification generated a free-form LLM answer.

The current `@google/genai` SDK documents `responseJsonSchema` as the JSON Schema path and includes `additionalProperties` in its supported subset. The legacy `responseSchema` path represents a narrower schema subset. The request is pinned to the stable Gemini Developer API `v1` endpoint. See the SDK [GenerateContentConfig reference](https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html).

### Backend verification after applying the finalization patch

First install the exact dependency version through the patch installer, then run the checks shown in the main handoff. Start Docker only after those pass. Once containers are healthy, make **one** controlled live request:

```bash
curl -sS --fail-with-body -X POST http://127.0.0.1:8080/api/analyze \
  -H 'Content-Type: application/json' \
  -d '{
    "v": 1,
    "domain": "website",
    "original": "Build a small website with exactly three pages. It must support email login and password reset. Do not add payment processing."
  }' -o /tmp/briefready-hybrid-live.json

node - <<'NODE'
const fs = require('node:fs');
const r = JSON.parse(fs.readFileSync('/tmp/briefready-hybrid-live.json', 'utf8'));
const providers = r.ai?.providers ?? [];
const gemini = providers.find((x) => x.provider === 'gemini');
const local = providers.find((x) => x.provider === 'local_nlp');
console.log(JSON.stringify({
  mode: r.ai?.mode,
  gemini,
  local_nlp: local,
  fallback: r.ai?.fallback ?? null,
  finding_sources: [...new Set((r.findings ?? []).map((x) => x.source))],
  request_id: r.meta?.requestId ?? null,
}, null, 2));
if (gemini?.state !== 'available' || local?.state !== 'available') process.exitCode = 1;
NODE
```

Expected on a successful live request:

- `local_nlp.state`: `available`
- `gemini.state`: `available`
- `ai.mode`: `hybrid_local_nlp_gemini`
- no local fallback object

The exact response may include additional provider metadata. If Gemini is degraded, inspect the API log only:

```bash
sudo docker compose -f compose.yaml logs --tail=100 api
```

Do not repeat live requests blindly: each uncached successful/failed generation attempt may consume Free-tier quota. The diagnostic redacts the API key; still do not share a raw environment dump.

## 4. Local model: what it is and how to evaluate it

The current model is a **local supervised NLP classifier**, not a generative LLM. It predicts requirement categories, intent labels and auxiliary signals. It does not write long natural-language project analyses. Gemini is the generative provider; the local fallback is classifier signals plus deterministic rules.

Run the evaluator in the project's pinned Python environment:

```bash
cd /mnt/d/astrocode/briefready_work
source .venv-ml/bin/activate
./scripts/evaluate-local-classifier.sh
```

This evaluates two datasets separately:

- A 72-message English/Hinglish wording challenge with separately phrased messages.
- The untouched synthetic held-out `test.jsonl` split, if exactly one exists under `training/dataset/offline_v1`.

Reports are saved to `training/evaluation/reports/`:

- `offline-challenge-report.json`
- `synthetic-heldout-test-report.json` (when the held-out split is present)

The reports include exact-set/subset accuracy, Hamming loss, macro-F1, micro-F1, micro precision/recall, per-label precision/recall/F1 and English/Hinglish metrics. Macro-F1 is important because it gives rare labels equal influence; exact-set accuracy is strict and requires all labels for an example to match.

The 20,000-row corpus and the wording challenge are synthetic/candidate data, not a human-reviewed gold benchmark. The held-out synthetic score can be inflated by shared template patterns. The earlier 72-message challenge yielded category macro-F1 0.507 and intent macro-F1 0.343; treat that as an indication that generalization needs work, not as final real-world accuracy.

### Real accuracy baseline

For a defensible accuracy claim, collect a separate, consented, independently written set of 300–500 briefs. Balance English/Hinglish, requirement categories and intents. Have two annotators independently assign labels, adjudicate disagreements, freeze the gold dataset, and keep it out of both training and threshold tuning. Then evaluate the frozen gold file with the same evaluator. Do not generate labels with this model and then use those labels as ground truth.

The evaluator must run under `.venv-ml` with scikit-learn 1.5.2, matching the version used to serialize the joblib model artifacts. Do not load those artifacts under a different scikit-learn version.

## 5. Frontend integration boundary

Use `http://127.0.0.1:8080` as the local API base URL during development. Keep `GEMINI_API_KEY` exclusively on the backend. The frontend should display provider/fallback state but must not access the Gemini SDK or call Google directly.

Before calling the backend from a browser, set `CORS_ORIGIN` in `.env` to the exact local frontend origin. For this current local integration, leave the API bound to localhost. Public multi-user deployment still needs authentication, authorization, durable project storage, and shared abuse/rate controls.
