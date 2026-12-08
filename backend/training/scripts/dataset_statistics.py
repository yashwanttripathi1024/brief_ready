"""Print per-language, per-domain, and per-category statistics."""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("path")
    args = parser.parse_args()

    by_lang = Counter()
    by_domain = Counter()
    by_category = Counter()
    by_split = Counter()
    total = 0

    with open(args.path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            total += 1
            by_lang[rec.get("language", "unknown")] += 1
            by_domain[rec.get("domain", "unknown")] += 1
            by_split[rec.get("split", "train")] += 1
            for c in rec.get("requirement_categories", []):
                by_category[c] += 1

    out = {
        "total": total,
        "by_language": dict(by_lang),
        "by_domain": dict(by_domain),
        "by_split": dict(by_split),
        "by_category": dict(by_category),
    }
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
