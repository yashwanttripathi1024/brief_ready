# BriefReady backend deployment and recovery guide

This guide applies to the current `briefready_work` checkout. It is not a separate product architecture. The deployment patch includes the Node API source, the Python classifier service, and the current provisional inference artifacts. It deliberately excludes `.env`, `.git`, `node_modules`, Python virtual environments, and the raw synthetic candidate dataset.

## Components

- **Local NLP classifier:** CPU-based scikit-learn classifier exposed through Python FastAPI. It returns category/intent and auxiliary signals; it is not a generative local LLM.
- **Gemini:** optional server-side generative/contextual provider.
- **Deterministic rules:** TypeScript detectors, checklist/readiness, scope, reconciliation and quote evidence validation.
- **Fallback:** when Gemini does not succeed, local NLP plus deterministic rules continue. This does not create Gemini-style free-form output.

## Existing model artifact

`training/artifacts/offline_v1/` contains `briefready-nlp-offline-v1-seed42-22434e2f43b6`. Its metadata marks it as synthetic/candidate and not human-reviewed. It is suitable for controlled integration testing, not a production-accuracy claim. The associated 20,000-row synthetic dataset remains in the developer's WSL checkout but is not included in the deployment archive.

Do not use the user's Gemini API key/quota for local dataset generation or training. Do not describe the classifier as an LLM.

## Install and run locally

```sh
npm ci
./scripts/setup-ml-env.sh
source .venv-ml/bin/activate
```

Create `.env` from `.env.example`. Add a server-side Gemini key only if Gemini analysis is to be enabled. Never put it in the frontend or commit `.env`.

Terminal 1 — classifier:

```sh
source .venv-ml/bin/activate
export ML_NLP_ARTIFACTS_DIR="$PWD/training/artifacts/offline_v1"
uvicorn training.service.main:app --host 127.0.0.1 --port 8090
```

Terminal 2 — API:

```sh
set -a; source .env; set +a
export ML_NLP_SERVICE_URL=http://127.0.0.1:8090
npm run dev
```

Check the classifier `/health`, API `/health`, `/ready`, and `/api/meta`. These status checks do not make Gemini generation requests.

## Docker Compose deployment

See [DEPLOYMENT.md](DEPLOYMENT.md). The API is bound to host loopback by default and the classifier port is not published. Place an authenticated TLS reverse proxy in front of the API before exposing it beyond a trusted development network.

## Release limitations

The project remains a stateless integration/beta backend until user authentication, authorization, persistent project storage and shared abuse/quota controls are implemented. The model requires independent human-labelled evaluation. Live Gemini connectivity and Docker builds must be verified in the deployment environment before release.
