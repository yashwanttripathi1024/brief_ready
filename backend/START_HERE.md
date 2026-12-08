# BriefReady backend — start here

This is the complete backend source folder. It includes the Fastify API, Gemini integration, deterministic NLP rules, a trainable local NLP classifier, Python inference service, dataset generation/validation/splitting/training/evaluation scripts, tests, Docker and CI configuration.

## Important model distinction

The local trainable component is a **supervised multi-task NLP model** (word/character TF-IDF + scikit-learn classifiers), not a generative foundation LLM. The 15,000 reviewed English/Hinglish/Indian-English examples train this domain-specific model. They do not train a general-purpose LLM from scratch. The local model runs on CPU; no Ollama, NVIDIA GPU or multi-GB generative model download is required. Gemini is the generative/contextual API provider. Deterministic TypeScript rules run locally on every request.

## 1. Install dependencies

```bash
npm ci
./scripts/setup-ml-env.sh
source .venv-ml/bin/activate  # CPython 3.12.x
```

## 2. Configure Gemini

```bash
cp .env.example .env
```

Add your private Google AI Studio API key to `.env`:

```dotenv
AI_ENABLED=true
AI_STRATEGY=local_nlp_gemini
GEMINI_ENABLED=true
GEMINI_API_KEY=YOUR_AI_STUDIO_KEY
GEMINI_MODEL=gemini-3.8-flash
LOCAL_LLM_ENABLED=false
ML_NLP_ENABLED=true
ML_NLP_SERVICE_URL=http://127.0.0.1:8090
ML_NLP_REQUIRED=false
```

Create a key at https://aistudio.google.com/app/apikey. Keep it in the backend `.env`; never place it in frontend code or commit it.

## 3. Generate the first dataset pilot

Load `.env` into the shell and generate 100 candidate examples:

```bash
set -a
source .env
set +a
python -m training.scripts.generate_gemini_dataset --target-total 100 --batch-size 10
```

The generator writes `training/dataset/gemini_candidates.jsonl`. These are synthetic candidates, not reviewed/gold labels. Check quotes, offsets, categories, language, polarity and modality. Correct and approve examples before moving them into `training/dataset/reviewed.jsonl`.

## 4. Scale to the 15,000-example target

After the pilot's quality is acceptable, generate the larger candidate corpus:

```bash
python -m training.scripts.generate_gemini_dataset --target-total 15000 --batch-size 20
```

This consumes Gemini API quota and may incur charges. The output still requires human review. The project intentionally blocks unreviewed candidates from the default train/evaluate path.

## 5. Validate, split, train and evaluate

```bash
python -m training.scripts.validate_dataset training/dataset/reviewed.jsonl
python -m training.scripts.dataset_statistics training/dataset/reviewed.jsonl
python -m training.scripts.split_dataset training/dataset/reviewed.jsonl --output-dir training/dataset/splits

python -m training.scripts.train_model \
  --train training/dataset/splits/train.jsonl \
  --validation training/dataset/splits/validation.jsonl \
  --output training/artifacts

python -m training.scripts.evaluate_model \
  --artifacts training/artifacts \
  --test training/dataset/splits/test.jsonl \
  --report eval/ML_REPORT.md
```

The target split is approximately 70/15/15, with related source groups kept together. Do not use the held-out test set for threshold tuning. No real 15,000-example reviewed dataset or production-trained artifact is included in this ZIP.

## 6. Run both backend services

**Terminal 1 — local trained NLP inference service:**

```bash
./scripts/run-local-nlp.sh
```

**Terminal 2 — Node/Fastify API:**

```bash
set -a
source .env
set +a
npm run dev
```

Check:

- `http://localhost:8090/health` — local model status (`not_configured` until trained)
- `http://localhost:8080/health` — Node backend health
- `http://localhost:8080/api/meta` — provider status
- `http://localhost:8080/docs` — Swagger API docs

The backend remains usable with rules if the local service or Gemini is unavailable. The local classifier never turns its prediction into a confirmed fact; its outputs remain unconfirmed suggestions unless independently supported by validated text evidence.

## 7. Run checks

```bash
python -m compileall -q training
python -m unittest discover -s training/tests -v
npm test
npm run typecheck
npm run lint
npm run build
```

See `docs/FULL_BACKEND_REPLACEMENT.md`, `docs/LOCAL_AI_SETUP.md`, `docs/DATASET_GUIDE.md`, `docs/AI_ARCHITECTURE.md` and `docs/IMPLEMENTATION_STATUS.md` for detailed guidance and known verification gaps.
