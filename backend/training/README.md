# BriefReady local NLP model — training and inference

The deployed local component is a supervised, CPU-capable scikit-learn NLP classifier. It is separate from Gemini and the TypeScript deterministic rule engine. It is **not a generative LLM**: it emits task-specific labels and auxiliary signals, not free-form answers. No Ollama service or GPU is needed for this model.

## Current artifact

`training/artifacts/offline_v1/` contains the model used by the Python FastAPI classifier service. Its version is `briefready-nlp-offline-v1-seed42-22434e2f43b6` and it covers 12 requirement categories, 36 controlled intent labels, and auxiliary signals.

The included `training_config.json` marks the data as `synthetic` / `candidate`, with `training_data_reviewed=false`. The model is available for provisional local/frontend integration, not validated for production decisions. The associated 20,000-row candidate corpus exists in the developer's WSL project but is excluded from the deployment archive; the trained artifacts are enough for inference.

Do not use the user's Gemini API key/quota for local dataset generation or training. The current artifact was trained locally. Do not treat generated candidate records as gold labels or use the held-out test set to tune thresholds.

## Requirements

Use CPython 3.12 with the pinned dependencies:

```sh
./scripts/setup-ml-env.sh
source .venv-ml/bin/activate
python --version
```

## Inference service

```sh
source .venv-ml/bin/activate
export ML_NLP_ARTIFACTS_DIR="$PWD/training/artifacts/offline_v1"
uvicorn training.service.main:app --host 127.0.0.1 --port 8090
```

- `GET /health` reports whether model artifacts were loaded.
- `POST /classify` returns labels, model version, language and auxiliary signals.
- Request text is not persisted or logged by this service.
- Missing/corrupt model artifacts cause an unavailable/not-configured response; they do not produce fabricated predictions.

## Evaluation status and next steps

The synthetic held-out split's perfect internal score must not be presented as real-world accuracy. The separate 72-example independent wording challenge measured category macro-F1 0.507 and intent macro-F1 0.343, demonstrating a generalization gap.

Before production use, create an independently human-labelled evaluation set and report per-label precision, recall, macro-F1, confusion matrices, confidence calibration, abstention rate and English/Hinglish performance. Keep source groups isolated between train/validation/test and never tune thresholds on test data.

Training and validation code is under `training/scripts/` and `training/offline_v1_tools/`. Review the actual script CLI and candidate-data gates before retraining. The deployment archive includes inference artifacts and service code, but not the raw 20,000-row dataset.
