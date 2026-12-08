# BriefReady deployment guide

## Supported container layout

The API and the locally trained classifier run as separate containers:

- `api`: Node.js 24 LTS, Fastify, routes and orchestration on port 8080.
- `classifier`: CPython 3.12, FastAPI and the checked-in `training/artifacts/offline_v1` model on port 8090, internal to the Compose network.

Node.js 24 is in the supported Maintenance LTS phase; Node.js 26 is Active LTS. This project pins the container to Node 24 to match the developer environment. Check the Node.js release schedule when changing the base image: <https://nodejs.org/en/about/previous-releases>.

## 1. Prepare configuration

```sh
cp .env.example .env
```

Edit `.env`:

- Set `CORS_ORIGIN` to the exact deployed frontend origin(s), with no wildcard.
- Set `GEMINI_API_KEY` only in this server-side file/secret store.
- Keep `TRUST_PROXY=false` unless there is a trusted reverse proxy in front of the API.
- Keep `ML_NLP_ENABLED=true` and `ML_NLP_REQUIRED=true` for this two-container deployment.
- `ML_NLP_SERVICE_URL` is overridden by Compose to `http://classifier:8090`.

Never commit `.env`. The `.dockerignore` excludes it from both build contexts.

## 2. Build and start

Docker Engine with the Compose plugin is required. From the project root:

```sh
docker compose -f compose.yaml config
docker compose -f compose.yaml build
docker compose -f compose.yaml up -d
```

The API service waits until the classifier health check reports `available`. If model artifacts are missing/corrupt, the classifier remains unhealthy and the API does not become ready. This prevents a deployment configured with `ML_NLP_REQUIRED=true` from silently launching without its required model.

The API is bound to `127.0.0.1:${HOST_PORT:-8080}` on the host. Put a TLS reverse proxy in front of it. The classifier port is not published to the host or internet.

## 3. Verify

```sh
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs --tail=100 classifier api
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/ready
curl -fsS http://127.0.0.1:8080/api/meta
```

`GET /health` is liveness only. `GET /ready` verifies the required local classifier when `ML_NLP_REQUIRED=true`. `GET /api/meta` reports configured/observed provider status but does not make a Gemini generation request. `scripts/smoke-test.sh` runs these safe checks and does not consume Gemini quota.

## 4. Logs and shutdown

```sh
docker compose -f compose.yaml logs -f api
docker compose -f compose.yaml logs -f classifier
docker compose -f compose.yaml down
```

The application handles SIGINT/SIGTERM and closes the Fastify server. Container images run as non-root, with read-only root filesystems, dropped capabilities, and a small `/tmp` tmpfs.

## 5. Local non-Docker development

Terminal 1 (Python classifier):

```sh
cd /mnt/d/astrocode/briefready_work
source .venv-ml/bin/activate
export ML_NLP_ARTIFACTS_DIR="$PWD/training/artifacts/offline_v1"
uvicorn training.service.main:app --host 127.0.0.1 --port 8090
```

Terminal 2 (Node API):

```sh
cd /mnt/d/astrocode/briefready_work
set -a
source .env
set +a
export ML_NLP_SERVICE_URL=http://127.0.0.1:8090
npm run dev
```

## 6. Deployment boundaries that remain

This Compose setup is suitable for controlled self-hosted integration/beta testing. It is **not yet a complete public multi-tenant SaaS deployment**:

- There is no user authentication, authorization, account model or database. Analysis state is carried back and forth by the frontend.
- CORS does not authenticate callers. Put an authenticated gateway in front of this API or implement server-side user authentication and per-user authorization before exposing a public endpoint that can invoke Gemini.
- Rate limits and the Gemini daily cap are in-memory, per process and reset on restart. Multi-replica production requires shared rate limits and a persistent quota ledger (for example Redis/database-backed controls).
- No persistent audit trail or user-owned project storage is included.
- Gemini connectivity must be verified by a controlled live request in the target environment. `GET /api/meta` intentionally does not validate the key by spending quota.
- The included local model is provisional: `training_config.json` marks it `provenance=synthetic`, `annotation_status=candidate`, and `training_data_reviewed=false`. A successful model load is not a claim of acceptable real-world accuracy. Review and retrain on independently human-labelled examples before relying on it for consequential customer work.

Do not claim full production readiness until the authentication/data-persistence decision, shared abuse controls, model evaluation gate, live Gemini verification, Docker build and end-to-end integration tests are complete.


## Vercel Services preview configuration

The Vercel project uses the Services framework from the repository root. The API binds to the Python classifier service through the `ML_NLP_SERVICE_URL` service binding. For Vercel container cold starts, set `ML_NLP_TIMEOUT_MS=15000` so the API allows the on-demand classifier enough time to start.

For the initial public prototype, `AI_STRATEGY=local_nlp_only`, `GEMINI_ENABLED=false`, and `GROQ_ENABLED=false`; analysis uses the local classifier and deterministic rules only. The generative providers should remain disabled until credentials are configured server-side and an authenticated public API boundary is implemented.
