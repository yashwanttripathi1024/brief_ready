# BriefReady — Decisions log

This document records every significant architectural or operational
decision, especially when the specification was silent.

## D1. Initial local model identifier

- Decision: leave `LOCAL_LLM_MODEL` empty until the owner confirms the
  installed Ollama model. The adapter reports `not_configured` when no
  model is configured and the rest of the pipeline continues.
- Rationale: the spec explicitly forbids inventing an installed model.

## D2. Default Gemini model

- Decision: `gemini-3.8-flash`.
- Rationale: the previous `gemini-2.0-flash` default reached its announced shutdown date (June 1, 2026). Google's current model documentation lists `gemini-3.8-flash` as a stable model with structured-output support. The value remains overridable through `GEMINI_MODEL`; a live request still requires owner credentials and is not claimed as verified.

## D3. Python version

- Decision: Python 3.11 for the classifier service image; runtime
  supports 3.11 and compatible releases.
- Rationale: matches the spec target. Local environments may run
  newer versions; the typing and dependencies are compatible.

## D4. Training data and fine-tuning

- Decision: do not claim fine-tuning has occurred. The local LLM uses
  a pretrained model only. Fine-tuning is gated behind (a) supplied
  dataset, (b) baseline evaluation, (c) hardware assessment,
  (d) licensing review, (e) measured improvement opportunity.
- Rationale: the spec forbids claiming work that did not happen.

## D5. No fabricated dataset or metrics

- Decision: the training scripts report `dataset-not-found` and exit
  cleanly when the dataset is absent. Evaluation reports
  `model-not-found` similarly.
- Rationale: the spec forbids inventing examples or metrics.

## D6. State is round-tripped through the client

- Decision: the server is stateless. Every request that includes a
  `state` object revalidates all stored findings against the
  `original` text and replies, drops invalid ones, and recomputes
  derived state.
- Rationale: privacy (I4) and the spec's "NEVER TRUST INCOMING STATE".

## D7. AI suggestions never contribute to readiness

- Decision: `ai_suggestion` findings are not counted as `settled`. They
  appear only in the brief's "Not confirmed" section.
- Rationale: invariants I3 and the explicit definition of readiness as
  "a measure of brief completion, not model confidence".

## D8. Provider failures never break the endpoint

- Decision: every AI provider and the classifier are wrapped in
  independent resilience controls. Provider unavailability is
  reported in the response's `ai.providers` array and degrades to
  rules-only / partial mode rather than returning 5xx.
- Rationale: the spec explicitly forbids returning 5xx because an
  external provider is unavailable.

## D9. Logger redaction

- Decision: aggressively redact every text-like field in logs.
- Rationale: privacy invariant I4.

## D10. Cache key

- Decision: SHA-256 hash of normalized input + domain + provider +
  model. Raw text is never used as the key and never appears in logs.
- Rationale: privacy invariant I4. The cache is in-memory only.

## D11. Ollama endpoint inside a container

- Decision: documented that `127.0.0.1` inside one container does not
  reach another container or the host. Operators must configure the
  network correctly (e.g. sidecar container, host network on Linux,
  or an independently reachable Ollama server).
- Rationale: the spec explicitly calls this out.

## D12. Domain auto-detection

- Decision: `auto` chooses the domain with the strongest deliverable
  keyword match; falls back to `website` when no signal dominates.
- Rationale: spec rule.

## D13. Vague lexicon size

- Decision: ~60 English expressions and ~20 Hinglish expressions as
  initial seeds.
- Rationale: spec targets. The trained classifier complements this
  lexicon; the lexicon is not the source of truth for all categories.

## D14. Quote offset semantics

- Decision: end-exclusive, zero-based, so that
  `original.slice(start, end) === quote.text`.
- Rationale: spec invariant I1 and the validator's `verifyQuote` rule.

## D15. Why no magic model-version claim

- Decision: `model_version` is `null` until a real artifact is loaded
  and the service can read `model_version.txt`.
- Rationale: spec forbids claiming that a model was trained unless a
  real training process produced artifacts.


## D16. Shared word/character feature space

- Decision: persist the fitted word and character TF-IDF vectorizers as a pair and apply both during classifier inference. Retain the prior single-vectorizer artifact path only as a backwards-compatible fallback.
- Rationale: training and inference must use the same feature dimensions and ordering; applying only the word vectorizer to a model trained on concatenated features is invalid.

## D17. Dataset split integrity

- Decision: treat a `source_group_id` appearing in more than one of `train`, `validation`, or `test` as a validation failure. Count exact normalized-text duplicates separately and do not print the duplicated source text.
- Rationale: paraphrases of the same underlying example must not leak across splits, and validation output should not disclose dataset content.

## D18. Lazy classifier health probe

- Decision: the Node classifier adapter probes `/health` lazily before its first inference if no probe has been performed.
- Rationale: the API must discover a configured classifier without depending on an external startup hook that was not wired into the application.

## D19. Local LLM disable switch

- Decision: `LOCAL_LLM_ENABLED=false` takes precedence over a non-empty model identifier; the provider is reported as disabled and is not invoked.
- Rationale: the declared environment switch must propagate to the adapter rather than being ignored.


## D20. Resolve the 15,000-example category quota mismatch

- Decision: preserve the relative proportions of the twelve category targets in the master specification and scale them to the requested total using largest-remainder rounding.
- Rationale: the table sums to 14,000, while the fixed target is 15,000. Proportional scaling reaches the declared total without silently inventing a new category allocation or forcing examples into unsuitable labels.

## D21. Gemini-generated records are review-gated candidates

- Decision: Gemini dataset generation writes only `provenance=synthetic` and `annotation_status=candidate`. The default splitter, trainer and evaluator reject unreviewed rows. Explicit command-line overrides produce clearly provisional results only.
- Rationale: structured output and exact quotation checks cannot establish annotation truth. Human review is needed before examples support the primary accuracy claim.

## D22. Local NLP classifier uses task-specific heads

- Decision: train a multi-label requirement-category head plus auxiliary heads for intent, domain, project domain, language, requirement type, polarity, modality, ambiguity, dependency and contradiction. Auxiliary outputs are returned as model signals and are never promoted directly to confirmed findings.
- Rationale: the dataset contains different annotation tasks; a single category label would waste most of the available supervision. Evidence validation remains the mandatory gate for project facts.

## D23. No generative LLM fine-tuning is implied by the 15,000 examples

- Decision: the 15,000 annotated records train the scikit-learn NLP classifier first. Ollama uses an operator-selected pretrained local generative model. Fine-tuning is a separate gated experiment after baseline evaluation, licensing and hardware review.
- Rationale: supervised classifier training and LLM fine-tuning are different techniques with different compute/data requirements.

## D24. CPU-first local inference profile for the 16 GB development laptop

- Decision: begin with the small quantized Ollama model `qwen3.5:2b-q4_K_M`, wrapped by the BriefReady alias `briefready-local`, a 4K context window and one local request at a time. Keep the model identifier externally configurable and measure RAM/latency before testing a larger model.
- Rationale: the reported WSL environment currently exposes about 7.5 GiB and no NVIDIA device. A larger local model risks starving Windows/WSL and the API. This is a hardware-fit starting point, not a claim that a 2B model is the most capable model or matches Gemini.

## D25. Shared structured-output contract for contextual providers

- Decision: use one JSON Schema for Ollama's `format` parameter and Gemini's `responseSchema`, then independently validate provider output with the Zod `AIAnalysisSchema` and the evidence validator.
- Rationale: reduce provider drift while preserving a separate application-side validation boundary. Structured output constrains shape; it does not prove factual correctness.

## D26. Dual strategy runs providers concurrently

- Decision: in `AI_STRATEGY=dual`, run the local LLM and Gemini independently with `Promise.allSettled`, then preserve accepted results from either provider and reconcile disagreements without majority voting.
- Rationale: both contextual interpretations should be considered, and one provider's failure should not discard the other provider's result.


## D24. User-directed no-Ollama local intelligence configuration (2026-12-06)

- Decision: for the laptop implementation, do not require Ollama or a downloaded multi-GB generative model. Use the existing CPU-capable supervised local NLP classifier plus the deterministic TypeScript rule engine as BriefReady's local intelligence. Use Gemini as the optional generative/contextual provider. Keep the Ollama adapter optional and disabled by default.
- The local classifier returns model version, category scores and auxiliary task signals. Its predictions are exposed as unconfirmed suggestions and metadata only; they do not become confirmed requirements and do not affect readiness.
- This is an explicit user-directed deviation from the original master specification's requirement for a local generative LLM. The local NLP classifier is not an LLM and must never be described as one. The 15,000 annotated examples train the task-specific classifier, not a foundation language model.
- Rationale: the user does not want to install Ollama or download a large model on a 16 GB CPU-first laptop, and wants the domain-specific local intelligence trained from the BriefReady corpus. CPU-based TF-IDF/linear multi-task classification is feasible and testable in this environment.
- Consequence: local classification and deterministic rules remain available without Gemini; free-form contextual generation requires Gemini. A future actual local generative LLM would be a separately scoped, explicitly approved model/runtime decision.


## D20 — Explicit no-Ollama local NLP + Gemini strategy

- Decision: add `local_nlp_gemini` and `local_nlp_only` strategies. The default local setup uses `local_nlp_gemini`; the Python supervised classifier is the local trainable model and Gemini remains the generative contextual provider.
- Reason: the owner requested a local trainable model that runs on the 16 GB CPU-only laptop and does not require Ollama or a downloaded model. A TF-IDF multi-task classifier is not a generative LLM, and documentation must not mislabel it.
- Safety: classifier outputs remain `ai_suggestion` signals without evidence quotes; they do not create confirmed facts or increase readiness.
