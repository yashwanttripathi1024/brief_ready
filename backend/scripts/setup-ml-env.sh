#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# scikit-learn 1.5.2 and the pinned NumPy/SciPy wheels in this repository are
# installed using CPython 3.12. Do not create this venv with the system Python
# when it is a newer unsupported release (for example Python 3.14).
if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required; installing the official uv standalone installer..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi

uv python install 3.12

if [[ -x .venv-ml/bin/python ]]; then
  existing_version="$(.venv-ml/bin/python -c 'import sys; print(".".join(map(str, sys.version_info[:2])))')"
  if [[ "$existing_version" != "3.12" ]]; then
    echo "Replacing .venv-ml created with Python ${existing_version}; this only removes the virtual environment."
    rm -rf .venv-ml
  fi
fi

if [[ ! -x .venv-ml/bin/python ]]; then
  uv venv --python 3.12 .venv-ml
fi

uv pip install --python "$ROOT/.venv-ml/bin/python" -r training/requirements.txt
"$ROOT/.venv-ml/bin/python" --version
printf '\nEnvironment ready. Activate with:\n  source .venv-ml/bin/activate\n'
printf 'Then run the Python training commands from %s\n' "$ROOT"
