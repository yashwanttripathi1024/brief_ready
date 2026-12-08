#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON="$ROOT/.venv-ml/bin/python"
ARTIFACTS="$ROOT/training/artifacts/offline_v1"
CHALLENGE_DIR="$ROOT/training/offline_v1_tools"
CHALLENGE="$CHALLENGE_DIR/eval/offline_challenge.jsonl"
REPORT_DIR="$ROOT/training/evaluation/reports"

if [[ ! -x "$PYTHON" ]]; then
  echo "Missing .venv-ml Python environment. Create it using the project's setup script." >&2
  exit 2
fi
if [[ ! -d "$ARTIFACTS" ]]; then
  echo "Missing trained artifacts: $ARTIFACTS" >&2
  exit 2
fi

"$PYTHON" - <<'PY'
import sklearn, numpy, scipy
print('Python ML versions:')
print('  scikit-learn:', sklearn.__version__)
print('  NumPy:', numpy.__version__)
print('  SciPy:', scipy.__version__)
if sklearn.__version__ != '1.5.2':
    raise SystemExit('Expected scikit-learn 1.5.2 for these joblib artifacts. Use .venv-ml; do not load them with a different sklearn version.')
PY

# Build the authored 72-row wording challenge in the tool's expected working dir.
(
  cd "$CHALLENGE_DIR"
  "$PYTHON" build_challenge_set.py
)

mkdir -p "$REPORT_DIR"
"$PYTHON" "$CHALLENGE_DIR/evaluate_local_classifier.py" \
  --test "$CHALLENGE" \
  --artifacts "$ARTIFACTS" \
  --report "$REPORT_DIR/offline-challenge-report.json"

# If the actual held-out test split exists, evaluate it separately as a second report.
mapfile -t TEST_FILES < <(find "$ROOT/training/dataset/offline_v1" -type f -name 'test.jsonl' -print 2>/dev/null | sort)
if [[ ${#TEST_FILES[@]} -eq 1 ]]; then
  "$PYTHON" "$CHALLENGE_DIR/evaluate_local_classifier.py" \
    --test "${TEST_FILES[0]}" \
    --artifacts "$ARTIFACTS" \
    --report "$REPORT_DIR/synthetic-heldout-test-report.json"
  echo "Synthetic held-out split report: $REPORT_DIR/synthetic-heldout-test-report.json"
elif [[ ${#TEST_FILES[@]} -gt 1 ]]; then
  echo "Found more than one test.jsonl; run evaluate_local_classifier.py with the intended held-out file explicitly." >&2
else
  echo "No offline_v1 test.jsonl found; challenge-set evaluation completed." 
fi

echo "Challenge report: $REPORT_DIR/offline-challenge-report.json"
echo "IMPORTANT: candidate/synthetic metrics are provisional, not real-world accuracy."
