# BriefReady local AI setup

BriefReady uses a local supervised NLP classifier, a deterministic TypeScript analysis engine, and an optional Gemini contextual-analysis provider. The trained model runs on CPU through a Python FastAPI service. This is not a generative local LLM and does not need Ollama or a GPU.

## Current local model artifact

The included artifact bundle is `training/artifacts/offline_v1/`:

- Model version: `briefready-nlp-offline-v1-seed42-22434e2f43b6`
- 12 requirement-category labels
- 36 controlled intent labels
- Auxiliary heads for ambiguity, contradiction, dependency, domain, language, modality, polarity, project domain and requirement type
- Word/character TF-IDF features with scikit-learn classifiers

The artifact's `training_config.json` says `provenance=synthetic`, `annotation_status=candidate`, and `training_data_reviewed=false`. It is a provisional integration model, not a production-validated classifier. The 20,000-row synthetic candidate dataset used to create it is not included in the deployment archive and is not needed at inference time.

Do not describe this classifier as a local LLM. It returns classifications/signals; it does not generate free-form natural-language answers. The offline fallback is local classification plus deterministic rules, not generative output.

## 1. Python environment for local development

Use CPython 3.12 with the pinned packages:

```sh
./scripts/setup-ml-env.sh
source .venv-ml/bin/activate
python --version
```

## 2. Configure the Node API

Create `.env` from the template and keep provider credentials server-side:

```sh
cp .env.example .env
```

Relevant settings:

```dotenv
AI_ENABLED=true
AI_STRATEGY=local_nlp_gemini
LOCAL_LLM_ENABLED=false

GEMINI_ENABLED=true
GEMINI_API_KEY=YOUR_SERVER_SIDE_AI_STUDIO_KEY
GEMINI_MODEL=gemini-3.8-flash

ML_NLP_ENABLED=true
ML_NLP_REQUIRED=true
ML_NLP_SERVICE_URL=http://127.0.0.1:8090
ML_NLP_TIMEOUT_MS=1500
```

Do not place `GEMINI_API_KEY` in frontend code. Do not use the Gemini key/quota to generate or train the local dataset; the checked-in inference artifact already exists. The candidate data needs human annotation and an independent test set before it can support production accuracy claims.

## 3. Start local classifier inference

Terminal 1:

```sh
cd /mnt/d/astrocode/briefready_work
source .venv-ml/bin/activate
export ML_NLP_ARTIFACTS_DIR="$PWD/training/artifacts/offline_v1"
uvicorn training.service.main:app --host 127.0.0.1 --port 8090
```

Verify:

```sh
curl -fsS http://127.0.0.1:8090/health
curl -fsS -X POST http://127.0.0.1:8090/classify \
  -H 'content-type: application/json' \
  -d '{"text":"Need a secure login with OTP and password reset."}'
```

The health response must report `status=available` and the expected model version. If model artifacts are missing or corrupt, the service reports that state instead of fabricating predictions.

## 4. Start the Node API

Terminal 2:

```sh
cd /mnt/d/astrocode/briefready_work
set -a
source .env
set +a
export ML_NLP_SERVICE_URL=http://127.0.0.1:8090
npm run dev
```

## 5. Default request order

With `AI_STRATEGY=local_nlp_gemini`:

1. Deterministic detectors inspect the original request and prior replies.
2. The local NLP classifier runs first. Its predictions/signals are non-evidence hints only.
3. Gemini receives the original request, reply context and local signals.
4. Candidate findings are reconciled and exact quotes are validated against original text or the identified reply.
5. When Gemini is unavailable, quota-limited, circuit-breaker blocked, or produces invalid output, the API reports `ai.fallback` and continues with local NLP plus deterministic rules. If local NLP is unavailable and not required, it reports the rules-only fallback.

The classifier must never create a confirmed requirement or increase readiness without source evidence.

## 6. Accuracy and retraining

The current model's internal synthetic held-out score was not a valid estimate of real-user accuracy. A separate 72-example independently authored wording challenge returned category macro-F1 0.507 and intent macro-F1 0.343. This is a clear generalization gap.

Before relying on model predictions, collect a separate human-labelled evaluation set and report per-category/per-intent precision, recall, macro-F1, confusion matrices, confidence calibration, abstention and language-specific performance. Keep all paraphrases from one source group in the same split. Never tune on the held-out test set.

The training pipeline and dataset tools are under `training/`. The 20,000-example candidate dataset from the developer's WSL checkout is not part of this deployment archive. Do not merge unreviewed synthetic candidate examples into a gold evaluation set. Review the current `training/README.md` and training scripts before retraining.
