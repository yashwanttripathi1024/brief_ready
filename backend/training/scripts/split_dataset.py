"""Deterministically split JSONL by source_group_id without leakage.

Usage:
  python -m training.scripts.split_dataset \
    training/dataset/reviewed.jsonl --output-dir training/dataset/splits

All records sharing source_group_id are assigned to exactly one split.
The assignment is deterministic for a given seed. Split ratios default to
70/15/15. Candidate/synthetic metadata is retained unchanged.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List


def load_records(path: Path) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"invalid-json-line-{line_no}") from exc
            if not isinstance(row, dict):
                raise ValueError(f"record-not-object-line-{line_no}")
            group_id = row.get("source_group_id")
            if not isinstance(group_id, str) or not group_id.strip():
                raise ValueError(f"missing-source-group-line-{line_no}")
            rows.append(row)
    return rows


def split_records(rows: List[Dict[str, Any]], seed: int = 42, include_candidates: bool = False) -> Dict[str, List[Dict[str, Any]]]:
    if not include_candidates:
        unreviewed = sum(1 for row in rows if row.get("annotation_status") not in {"reviewed", "final"})
        if unreviewed:
            raise ValueError(f"unreviewed-candidate-rows:{unreviewed}; review annotations before splitting")
    by_group: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    group_category: Dict[str, str] = {}
    for row in rows:
        group = str(row["source_group_id"])
        by_group[group].append(row)
        group_category.setdefault(group, str(row.get("primary_category") or "__all__"))

    # Stratify at the source-group level by primary category. This preserves
    # paraphrase clusters and gives small categories the closest feasible ratio.
    by_category: Dict[str, List[str]] = defaultdict(list)
    for group, category in group_category.items():
        by_category[category].append(group)

    rng = random.Random(seed)
    grouped: Dict[str, List[Dict[str, Any]]] = {"train": [], "validation": [], "test": []}
    for category in sorted(by_category):
        groups = by_category[category]
        rng.shuffle(groups)
        n = len(groups)
        n_train = int(n * 0.70)
        n_validation = int(n * 0.15)
        # For tiny strata, keep at least one train group; all remaining groups
        # are allocated in deterministic order without dropping any record.
        if n and n_train == 0:
            n_train = 1
        if n >= 3 and n_validation == 0:
            n_validation = 1
        if n_train + n_validation > n:
            n_validation = max(0, n - n_train)
        assignments = (
            [("train", g) for g in groups[:n_train]]
            + [("validation", g) for g in groups[n_train:n_train + n_validation]]
            + [("test", g) for g in groups[n_train + n_validation:]]
        )
        for split, group in assignments:
            grouped[split].extend(by_group[group])

    for split, split_rows in grouped.items():
        for row in split_rows:
            row["split"] = split
    return grouped


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input")
    parser.add_argument("--output-dir", default="training/dataset/splits")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--include-candidates", action="store_true", help="allow provisional candidate data; output remains marked candidate")
    args = parser.parse_args()
    try:
        rows = load_records(Path(args.input))
        grouped = split_records(rows, args.seed, include_candidates=args.include_candidates)
        output_dir = Path(args.output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        for split, split_rows in grouped.items():
            path = output_dir / f"{split}.jsonl"
            with path.open("w", encoding="utf-8") as fh:
                for row in split_rows:
                    fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        all_groups = {
            split: {str(r["source_group_id"]) for r in split_rows}
            for split, split_rows in grouped.items()
        }
        overlaps = (all_groups["train"] & all_groups["validation"]) | (all_groups["train"] & all_groups["test"]) | (all_groups["validation"] & all_groups["test"])
        report = {
            "status": "split-created" if not overlaps else "group-leakage",
            "record_counts": {k: len(v) for k, v in grouped.items()},
            "group_counts": {k: len(all_groups[k]) for k in grouped},
            "source_group_overlaps": len(overlaps),
            "output_dir": str(output_dir),
            "seed": args.seed,
            "ratios_are_approximate": True,
        }
        print(json.dumps(report, indent=2))
        return 0 if not overlaps else 1
    except (OSError, ValueError) as exc:
        print(json.dumps({"status": "split-failed", "reason": str(exc)}))
        return 1

    def test_candidate_data_is_blocked_by_default(self):
        with self.assertRaisesRegex(ValueError, "unreviewed-candidate-rows"):
            split_records([{"source_group_id": "g1", "annotation_status": "candidate"}])


if __name__ == "__main__":
    sys.exit(main())
