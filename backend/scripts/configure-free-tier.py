#!/usr/bin/env python3
"""Safely configure BriefReady for Gemini Free-tier + local-first operation."""
from __future__ import annotations

import getpass
import os
import re
import shutil
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV_PATH = ROOT / ".env"

SETTINGS = {
    "AI_ENABLED": "true",
    "AI_STRATEGY": "local_nlp_gemini",
    "AI_TIMEOUT_MS": "15000",
    "AI_MAX_OUTPUT_TOKENS": "1200",
    "AI_DAILY_CAP": "25",
    "AI_CONCURRENCY": "1",
    "AI_RATE_LIMIT_PER_MIN": "3",
    "CACHE_ENABLED": "true",
    "GEMINI_ENABLED": "true",
    "GEMINI_MODEL": "gemini-3.8-flash",
    "ML_NLP_ENABLED": "true",
    "ML_NLP_REQUIRED": "true",
    "TRUST_PROXY": "false",
}


def main() -> int:
    if not ENV_PATH.is_file():
        print("ERROR: .env not found. Copy .env.example to .env first.")
        return 2

    key = getpass.getpass("Paste the newly rotated Google AI Studio Free-tier API key (input hidden): ").strip()
    if not key or any(ch.isspace() for ch in key):
        print("ERROR: API key is empty or contains whitespace. .env was not changed.")
        return 2

    backup = Path("/tmp") / f"briefready-env-before-free-tier-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(ENV_PATH, backup)

    lines = ENV_PATH.read_text(encoding="utf-8").splitlines()
    updates = dict(SETTINGS)
    # Quote and escape the secret for dotenv/Compose parsing. Never print it.
    escaped_key = key.replace("\\", "\\\\").replace('"', '\\"')
    updates["GEMINI_API_KEY"] = f'"{escaped_key}"'

    for name, value in updates.items():
        pattern = re.compile(rf"^(?:export\s+)?{re.escape(name)}=")
        matches = [i for i, line in enumerate(lines) if pattern.match(line)]
        replacement = f"{name}={value}"
        if matches:
            lines[matches[0]] = replacement
            for index in reversed(matches[1:]):
                del lines[index]
        else:
            lines.append(replacement)

    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_PATH, 0o600)
    except OSError:
        pass

    print("Free-tier/local-first configuration saved.")
    print("Updated: local_nlp_gemini strategy, Gemini model, API quotas and required local NLP.")
    print("API key was entered without echo and was not printed.")
    print(f"Previous .env backup: {backup}")
    print("IMPORTANT: This app quota is an in-process guard, not a billing lock. Keep Google Cloud billing disabled/unlinked.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
