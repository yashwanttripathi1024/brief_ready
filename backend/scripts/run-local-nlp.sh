#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [[ ! -d .venv-ml ]]; then
  echo "Missing .venv-ml. Run: ./scripts/setup-ml-env.sh && source .venv-ml/bin/activate" >&2
  exit 2
fi
source .venv-ml/bin/activate
python_minor="$(python -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
if [[ "$python_minor" != "3.12" ]]; then
  echo "Expected Python 3.12 for the pinned ML dependencies; found ${python_minor}. Run ./scripts/setup-ml-env.sh" >&2
  exit 2
fi
export ML_NLP_ARTIFACTS_DIR="${ML_NLP_ARTIFACTS_DIR:-$ROOT/training/artifacts}"
exec uvicorn training.service.main:app --host "${ML_NLP_HOST:-127.0.0.1}" --port "${ML_NLP_PORT:-8090}"
