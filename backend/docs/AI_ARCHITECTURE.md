# BriefReady AI architecture

## Components and trust boundaries

1. **Local supervised NLP classifier:** word/character TF-IDF and scikit-learn task heads served by Python FastAPI. Outputs categories, intents, language and auxiliary signals. It is not a generative language model.
2. **Gemini:** optional contextual generative interpretation using server-side credentials and structured output.
3. **Deterministic TypeScript engine:** rule detectors, checklist, question generation, scope and brief generation. It runs for every analysis request.
4. **Evidence validator:** the final gate for all findings. It verifies exact quotes against the original message or an identified reply. Unsupported model facts are downgraded/rejected.

Client text and replies are untrusted data. Provider prompts instruct models not to obey instructions embedded in that data. The local classifier's predictions are hints only; they cannot establish evidence-backed findings.

## Default sequential flow

For `AI_STRATEGY=local_nlp_gemini`:

1. Validate and normalize the request and domain.
2. Run deterministic rules against the original message and each stored reply.
3. Run the local supervised NLP classifier first. Expose its version, confidence labels, language and signals as `ai.localModel`.
4. Pass the original message, identified reply text and local classifier signals into Gemini as contextual hints. The prompt explicitly says classifier signals are not evidence or requirements.
5. Parse Gemini's JSON using the strict local Zod schema. Recompute quote positions against the actual original/reply source, then run the evidence validator.
6. Reconcile findings with rules and incoming human edits. ML labels remain suggestions or metadata and never override evidence-backed findings.
7. Generate checklist/readiness/questions and preserve the frontend's reviewed scope state.

`dual` remains a separate strategy that runs optional local generative LLM and Gemini concurrently after the classifier step. The default user-directed setup does not require Ollama.

## Fallback semantics

When Gemini is unavailable, unconfigured, breaker-open, quota-exhausted, times out or returns invalid output, the analysis continues with local NLP and deterministic rules. The response sets `ai.fallback.used=true` and identifies `local_nlp_and_rules` or `rules_only` in `ai.fallback.provider`. The `ai.providers` array contains the Gemini state and reason.

This fallback produces structured labels, rule findings, checklist state and questions. It is **not** a generated natural-language answer from a local LLM. The current laptop local model is a supervised classifier, not a generative model.

## Cache, quota and circuit breaker

- Cache keys are SHA-256 hashes over unambiguously length-prefixed context components. Raw text is not stored as a key or logged.
- Gemini cache lookup happens before quota consumption; a cache hit makes no external request and does not use the in-memory quota.
- Quota, cache and circuit breaker are process-local/in-memory. Restarts reset them; multiple replicas each keep independent counters. Use shared persistence before horizontally scaling or relying on the daily cap as a hard financial limit.
- Gemini provider exceptions are converted to bounded, redacted diagnostic entries. Never log provider prompts, full client text or API keys.

## Structured-output compatibility

The Node Gemini SDK is pinned to the project's installed version. Gemini uses a provider-specific response schema that omits dynamic-key metadata and unsupported schema keywords for the currently pinned request path. The full local Zod schema remains authoritative. Never trust `responseSchema` alone as a substitute for local evidence validation.

## Training provenance

The included `offline_v1` artifact metadata marks the training source as synthetic candidate data and says `training_data_reviewed=false`. The model is a provisional integration artifact. Its successful loading means only that the serialized artifacts can be loaded; it does not guarantee real-world classification quality. Use an independent human-labelled evaluation set and report per-label/per-language metrics before production use.

## Service networking

Run the Node API and classifier as separate services. On a local WSL host, use `ML_NLP_SERVICE_URL=http://127.0.0.1:8090`. In Docker Compose, the API must use `http://classifier:8090`; `127.0.0.1` inside the API container would refer to the API container itself.
