# BriefReady deployment topology

The repository is deployed as the Vercel project `brief-ready` (hyphenated Vercel slug) using the Services framework from the repository root.

- `frontend/`: Vite + React client. The client calls same-origin `/api/*` endpoints.
- `backend/`: Fastify API container. It listens on port 8080.
- `backend/` classifier service: Python FastAPI CPU classifier container. It listens on port 8090 and is not routed directly from the public edge.
- The API receives the classifier's private service URL through the `ML_NLP_SERVICE_URL` service binding.

Public routes:
- `/` and other non-API paths -> frontend service
- `/api/*`, `/health`, `/ready`, `/docs*` -> API service

Initial preview deployment runs deterministic rules plus the included local NLP classifier. Gemini and Groq are disabled until their server-side credentials and public API access controls are explicitly configured.

The local classifier artifact is provisional and trained on synthetic candidate data. The build and health checks establish that the service starts; they are not evidence of production model accuracy.
