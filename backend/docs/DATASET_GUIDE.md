# BriefReady NLP dataset guide

## Target and current status

The training target is **20,000 English/Hinglish examples**, including Indian English and all project domains. The repository currently has no generated or owner-supplied production dataset and no trained production artifacts. `training/dataset/.gitkeep` is only a placeholder.

Gemini can be used through the Google AI Studio Developer API to create synthetic candidate examples. These are useful for bootstrapping a domain dataset, but they are **not gold-labelled data**. Every generated row is marked `provenance=synthetic` and `annotation_status=candidate`; exact evidence substrings are checked by the generator. A human must review/correct labels before rows can be used in the default training/evaluation path. Candidate generation does not count as a real user corpus and does not establish model accuracy.

## CPU-only local runtime

The classifier is designed to train and serve on CPU with the pinned dependencies in `training/requirements.txt`; CUDA and NVIDIA are not required. Use CPython 3.12. Run `./scripts/setup-ml-env.sh` and then `source .venv-ml/bin/activate`. Do not use Python 3.14 with the pinned scikit-learn 1.5.2 / NumPy 1.26.4 / SciPy 1.13.1 dependencies. The local service listens on `127.0.0.1:8090` and needs no Ollama server or model download.

## Controlled intent labels\n\nAll generated and validated intent labels must come from the fixed vocabulary in `docs/INTENT_TAXONOMY.md`. The Gemini response schema restricts labels to this vocabulary, and the dataset validator rejects unknown labels. The previous unrestricted pilot corpus is retained separately and must not be silently mixed with the v2 corpus.\n\n## Generate candidate examples with Gemini

Create an API key in [Google AI Studio](https://aistudio.google.com/app/apikey). Keep it server-side; do not place it in the frontend, source control, or chat.

From the backend repository root:

```sh
export GEMINI_API_KEY='YOUR_SERVER_SIDE_KEY'
export GEMINI_MODEL='gemini-3.8-flash'

# Pilot first: inspect the first 100 examples before scaling up.
python -m training.scripts.generate_gemini_dataset \
  --target-total 100 --batch-size 10

# After reviewing the pilot, resume/extend the same file to the full target.
python -m training.scripts.generate_gemini_dataset \
  --target-total 20000 --batch-size 20
```

The generator is resumable: it appends validated batches to `training/dataset/gemini_candidates_v2.jsonl`, skips exact normalized-text duplicates, balances English and Hinglish within each primary category, and prints category/language checkpoints. It never creates train/validation/test assignments itself. Gemini usage, quotas and billing depend on the Google AI Studio project and current account terms; monitor usage before a large run.

The category quotas in the master specification add to 14,000 even though the stated total is 20,000. The generator preserves their relative proportions and scales them using largest-remainder rounding to meet the exact requested total. Do not force examples into a category merely to meet a quota.

## Human review and group-safe splits

Review candidate text and every annotation field, especially `primary_category`, `requirement_categories`, `intent_labels`, polarity, modality, ambiguity, dependency, contradiction and exact evidence. Change `annotation_status` to `reviewed` only after a human has checked the row; use `final` only after adjudication. Keep `provenance=synthetic` for AI-generated examples even after review. Preserve real human-supplied examples as `provenance=human` or `mixed` as appropriate. Do not mark an entire file reviewed without review.

Create `training/dataset/reviewed.jsonl` from the rows that passed review, then split:

```sh
python -m training.scripts.split_dataset \
  training/dataset/reviewed.jsonl \
  --output-dir training/dataset/splits --seed 42
```

All variations sharing a `source_group_id` stay in one split. The splitter is deterministic and targets 70/15/15, approximately stratified by primary category. Candidate rows are blocked by default. `--include-candidates` exists only for explicit provisional experiments and does not convert candidates into reviewed data.

## Validate the complete dataset

```sh
python -m training.scripts.validate_dataset \
  training/dataset/splits/train.jsonl \
  training/dataset/splits/validation.jsonl \
  training/dataset/splits/test.jsonl
python -m training.scripts.dataset_statistics training/dataset/splits/train.jsonl
```

The validator checks JSONL syntax, required fields, unique IDs, controlled values, language/category distribution, exact duplicates, evidence substring offsets, provenance, annotation status and source-group split leakage. Keep the test split untouched until final evaluation.

## Train the local supervised NLP classifier

```sh
python -m training.scripts.train_model \
  --train training/dataset/splits/train.jsonl \
  --validation training/dataset/splits/validation.jsonl \
  --output training/artifacts --seed 42
```

Training refuses `candidate` or otherwise unreviewed records by default. `--allow-candidate-data` is available only for provisional experiments; its output is labelled `trained-provisional` and must not be reported as gold accuracy.

The baseline fits word-level (1–2 gram) and character-level (2–5 gram) TF-IDF feature spaces, concatenates them, trains one-vs-rest logistic-regression multi-label heads, handles imbalance with class weights and tunes per-label thresholds on validation. Auxiliary heads learn intent labels, domain, project domain, language, requirement type, polarity, modality, ambiguity, dependency and contradiction. These are **classification signals**, not confirmed facts; they never bypass the evidence validator.

Artifacts include the shared fitted vectorizers, category classifier/encoder, per-label thresholds, auxiliary heads, model version, training configuration and dataset-content fingerprint. The classifier service loads them once at startup.

## Held-out evaluation

```sh
python -m training.scripts.evaluate_model \
  --test training/dataset/splits/test.jsonl \
  --artifacts training/artifacts \
  --report eval/ML_REPORT.md
```

Evaluation refuses unreviewed test rows unless `--allow-candidate-test` is explicitly set. It checks train/validation source-group hashes against the test set and reports per-label precision/recall/F1, macro-F1, micro-F1 and language/domain breakdowns. Readiness is not an accuracy metric. Only report evaluation from the untouched, human-reviewed test set as the model's primary accuracy result.

## What the 20,000 examples train

The 20,000 reviewed annotated records train the supervised local NLP classifier: a CPU-capable, multi-task scikit-learn model using word- and character-level TF-IDF features. The model predicts categories and auxiliary task signals; it does not generate free-form text and is not a foundation LLM. The TypeScript deterministic engine supplies exact local reasoning and evidence checks. Gemini supplies optional contextual generation.

No Ollama installation, downloaded generative model or NVIDIA GPU is required for this configuration. A true generative local LLM would require separate pretrained weights and inference runtime; it cannot be created reliably from 20,000 domain examples on this laptop. Do not describe classifier training as LLM training or fine-tuning.

## Inference service

```sh
uvicorn training.service.main:app --host 0.0.0.0 --port 8090
```

Set `ML_NLP_ARTIFACTS_DIR` to the directory containing trained artifacts. Without valid artifacts, `/health` reports `not_configured` and `/classify` abstains. The Node backend treats classifier failure as a soft signal and continues with other providers and deterministic rules.


## Accuracy strategy and acceptance criteria

A 20,000-row count is a data-volume target, not an accuracy guarantee. Gemini-generated text and annotations are synthetic candidates. Before treating the corpus as a useful training set:

1. Run the 100-row pilot and inspect English/Hinglish balance, naturalness, category precision, polarity/modality, and exact evidence spans.
2. Review candidate annotations. Preserve `provenance=synthetic`; only change `annotation_status` after a person verifies the text and every label. Do not bulk-mark a generated file as reviewed.
3. Keep paraphrases/variants of the same underlying scenario under one `source_group_id` so they cannot leak across splits.
4. Reserve a separate, independently human-authored or carefully human-adjudicated test set. A test set drawn only from the same synthetic generator measures performance on that generator's style, not necessarily real client messages.
5. Inspect per-label false positives/false negatives, Hinglish and domain breakdowns, and evidence-validation rejection. Improve labels/examples and retrain using only train/validation; never tune against the held-out test set.

For best generalization, mix reviewed synthetic examples with properly permissioned, de-identified, human-authored examples. Do not place live client messages in the training corpus without an explicit lawful basis and a privacy review; the online API remains stateless and does not persist user messages.
