# BriefReady implementation and verification status

Last source audit: 2026-12-06. Basis: uploaded `briefready-backend-audit.zip` plus the isolated hardening patch prepared from that source. This document distinguishes source inspection from commands actually executed in the patch workspace.

## Verified baseline from the developer's WSL session (before this patch)

- Node typecheck and build passed.
- Node test suite passed: 129/129 tests.
- Python training/service suite passed: 21/21 tests.
- Local FastAPI classifier `/health` returned `available` with model version `briefready-nlp-offline-v1-seed42-22434e2f43b6`.
- Node `/api/analyze` returned HTTP 200 and showed `local_nlp=available`, `rule=available`; Gemini was `degraded` with `provider-error-unknown` at that time.
- A Gemini-related test was found to be making real requests because it constructed an adapter without a mock. The developer applied a test patch; subsequent tests no longer emitted `API_KEY_INVALID` from that fallback test.

These are baseline results before the new deployment-hardening patch. They do not certify the patch itself.

## Artifact provenance

The included `training/artifacts/offline_v1/training_config.json` identifies model version `briefready-nlp-offline-v1-seed42-22434e2f43b6`, 12 category labels, 36 intent labels and 10 auxiliary heads. Crucially, it records `provenance=synthetic`, `annotation_status=candidate`, `training_data_reviewed=false` and `provisional_candidate_data_allowed=true`.

The 20,000-example synthetic candidate dataset was created in the developer's WSL project, but the audit ZIP excluded the raw dataset. The uploaded archive did contain the trained artifact bundle. The artifact can be deployed for provisional integration testing; it is not a human-reviewed production model.

A separate 72-example independently authored wording challenge previously returned category macro-F1 0.507 and intent macro-F1 0.343. These results reveal a generalization gap. Internal synthetic split metrics must not be represented as real-user accuracy.

## Fixes prepared in the isolated patch workspace

- Reordered `local_nlp_gemini`: local supervised classifier runs before Gemini.
- Gemini prompt now includes local classifier signals as explicitly non-evidence hints and carries reply IDs/text as separate client-provided context.
- Gemini finding quotes can be recomputed against the exact referenced reply source; unknown reply IDs are dropped.
- Corrected provider status accounting so quota exhaustion and open circuit-breaker reasons cannot be misreported as `available` just because zero findings were rejected.
- Added an explicit `ai.fallback` response object for failed Gemini calls in the default local-NLP/Gemini strategy.
- Moved Gemini cache lookup before quota consumption; made cache key component boundaries unambiguous.
- `/api/reply` runs the full analysis pipeline, keeps stable reply IDs and validates public question IDs.
- Deferred question IDs are not repeated; unanswered deferred items still count as unresolved for readiness.
- Scope edits are carried forward through reanalysis/brief creation; human-scope item creation has a maximum size and unique IDs.
- Brief generation revalidates state-carried findings before rendering.
- `/ready` checks required local-NLP availability; `/health` remains a liveness-only endpoint.
- Default `TRUST_PROXY` is false; environment integers/booleans have strict range/format validation.
- Added HTTP route tests, configuration tests and regressions for local-first ordering, fallback, cache quota and deferred readiness.
- Added Node + Python Dockerfiles, Compose service networking, `.env.example`, `.dockerignore`, CI workflow, safe smoke test and deployment/frontend contracts.

## Checks actually run on the prepared patch workspace

- `python -m compileall -q training`: passed.
- `python -m pytest training/tests -q`: 21/21 passed.
- Node dependency installation could not be completed here because this environment cannot resolve `registry.npmjs.org`; `node_modules` is absent from the upload. Therefore the new Node typecheck, lint, tests and build are **not verified in this workspace**.
- Docker is not available in this workspace; container builds/Compose startup are **not verified**.
- No fresh Gemini request was sent from this audit environment. Live Gemini connectivity remains unverified; the developer's previous live response reported `provider-error-unknown`, and the corresponding Node diagnostic log was not included in the upload.

## Remaining release gates

1. Apply the prepared patch to the developer's WSL checkout, run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`; resolve any failures.
2. Run `docker compose config`, build both images and start the Compose stack with the trusted local artifacts.
3. Verify `/health`, `/ready`, `/api/meta` and a local-model-only integration request. Then make one controlled Gemini-backed request and inspect the sanitized server diagnostic if it fails.
4. Obtain independent human-labelled data, evaluate per-label/per-language performance and decide whether the provisional model meets the intended use-case threshold.
5. Before public multi-user launch, implement server-side authentication, authorization, user/project persistence and shared rate/quota controls. The current backend is stateless and client-carried; CORS is not auth.

**Release recommendation:** suitable for continued local frontend integration after the patch passes in the developer's WSL environment; not yet certified as public production SaaS.
