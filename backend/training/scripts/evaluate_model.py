"""Evaluate a trained classifier on the test split.

Reports per-label precision, recall, F1, macro-F1, micro-F1, per-language
performance. If the test set or model artifact is missing, this script
reports "model-not-found" and exits without fabricating metrics.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from collections import defaultdict
from typing import Dict, List

import numpy as np

from sklearn.metrics import f1_score, precision_score, recall_score


def load_jsonl(path: str) -> List[dict]:
    out: List[dict] = []
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            out.append(json.loads(line))
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", required=True)
    parser.add_argument("--artifacts", required=True)
    parser.add_argument("--allow-candidate-test", action="store_true", help="allow provisional candidate rows; results are not gold accuracy")
    parser.add_argument("--report", default="eval/ML_REPORT.md")
    args = parser.parse_args()

    if not os.path.exists(args.test):
        print(json.dumps({"status": "test-not-found"}))
        return 0
    if not all(
        os.path.exists(os.path.join(args.artifacts, f))
        for f in ("vectorizer_pair.joblib", "classifier.joblib", "label_encoder.joblib")
    ):
        print(json.dumps({"status": "model-not-found"}))
        return 0

    test = load_jsonl(args.test)
    if len(test) == 0:
        print(json.dumps({"status": "test-empty"}))
        return 0
    unreviewed = sum(1 for row in test if row.get("annotation_status") not in {"reviewed", "final"})
    if unreviewed and not args.allow_candidate_test:
        print(json.dumps({"status": "test-rejected-unreviewed", "unreviewed": unreviewed}))
        return 2

    try:
        import joblib
        from scipy.sparse import hstack
    except ImportError:
        print(json.dumps({"status": "deps-missing"}))
        return 0

    word_vec, char_vec = joblib.load(os.path.join(args.artifacts, "vectorizer_pair.joblib"))
    clf = joblib.load(os.path.join(args.artifacts, "classifier.joblib"))
    mlb = joblib.load(os.path.join(args.artifacts, "label_encoder.joblib"))

    config_path = os.path.join(args.artifacts, "training_config.json")
    test_group_hashes = set()
    for row in test:
        if row.get("source_group_id"):
            import hashlib
            test_group_hashes.add(hashlib.sha256(str(row["source_group_id"]).encode("utf-8")).hexdigest())
    if os.path.exists(config_path):
        with open(config_path, "r", encoding="utf-8") as config_file:
            training_config = json.load(config_file)
        train_groups = set(training_config.get("train_source_group_hashes", []))
        validation_groups = set(training_config.get("validation_source_group_hashes", []))
        overlap = test_group_hashes & (train_groups | validation_groups)
        if overlap:
            print(json.dumps({"status": "test-rejected-source-group-leakage", "overlap_count": len(overlap)}))
            return 2

    texts = [r["text"] for r in test]
    labels = [r.get("requirement_categories", []) for r in test]
    Y_true = mlb.transform(labels)

    Xw = word_vec.transform(texts)
    Xc = char_vec.transform(texts)
    X = hstack([Xw, Xc])

    try:
        scores = clf.predict_proba(X)
    except Exception:
        scores = clf.decision_function(X)
        scores = 1.0 / (1.0 + np.exp(-scores))

    thresholds_path = os.path.join(args.artifacts, "thresholds.json")
    if os.path.exists(thresholds_path):
        with open(thresholds_path, "r") as fh:
            tdata = json.load(fh)
            thresholds = np.array(tdata.get("thresholds", [0.5] * scores.shape[1]))
    else:
        thresholds = np.full(scores.shape[1], 0.5)
    Y_pred = (scores >= thresholds).astype(int)

    per_label: Dict[str, Dict[str, float]] = {}
    for i, cls in enumerate(mlb.classes_):
        cls = str(cls)
        per_label[cls] = {
            "precision": float(precision_score(Y_true[:, i], Y_pred[:, i], zero_division=0)),
            "recall": float(recall_score(Y_true[:, i], Y_pred[:, i], zero_division=0)),
            "f1": float(f1_score(Y_true[:, i], Y_pred[:, i], zero_division=0)),
        }

    macro_f1 = float(f1_score(Y_true, Y_pred, average="macro", zero_division=0))
    micro_f1 = float(f1_score(Y_true, Y_pred, average="micro", zero_division=0))

    by_lang = defaultdict(lambda: {"tp": 0, "fp": 0, "fn": 0})
    for i, rec in enumerate(test):
        lang = rec.get("language", "unknown")
        for j, cls in enumerate(mlb.classes_):
            if Y_true[i, j] == 1 and Y_pred[i, j] == 1:
                by_lang[lang]["tp"] += 1
            elif Y_pred[i, j] == 1 and Y_true[i, j] == 0:
                by_lang[lang]["fp"] += 1
            elif Y_true[i, j] == 1 and Y_pred[i, j] == 0:
                by_lang[lang]["fn"] += 1

    per_language = {}
    for lang, c in by_lang.items():
        tp, fp, fn = c["tp"], c["fp"], c["fn"]
        prec = tp / (tp + fp) if (tp + fp) else 0.0
        rec = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
        per_language[lang] = {"precision": prec, "recall": rec, "f1": f1}

    by_domain = defaultdict(lambda: {"tp": 0, "fp": 0, "fn": 0})
    for i, rec in enumerate(test):
        domain = rec.get("project_domain", rec.get("domain", "unknown"))
        for j in range(Y_true.shape[1]):
            if Y_true[i, j] == 1 and Y_pred[i, j] == 1:
                by_domain[domain]["tp"] += 1
            elif Y_pred[i, j] == 1 and Y_true[i, j] == 0:
                by_domain[domain]["fp"] += 1
            elif Y_true[i, j] == 1 and Y_pred[i, j] == 0:
                by_domain[domain]["fn"] += 1

    per_domain = {}
    for domain, counts in by_domain.items():
        tp, fp, fn = counts["tp"], counts["fp"], counts["fn"]
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_domain[domain] = {"precision": precision, "recall": recall, "f1": f1}

    out = {
        "status": "evaluated-provisional" if unreviewed else "evaluated",
        "n_test": len(test),
        "n_labels": int(Y_true.shape[1]),
        "macro_f1": macro_f1,
        "micro_f1": micro_f1,
        "per_label": per_label,
        "per_language": per_language,
        "per_domain": per_domain,
        "unreviewed_test_rows": unreviewed,
    }
    print(json.dumps(out, indent=2))
    os.makedirs(os.path.dirname(args.report) or ".", exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as report_file:
        report_file.write("# BriefReady NLP evaluation\n\n")
        report_file.write("This report contains metrics from the held-out test split only.\n\n")
        report_file.write("```json\n" + json.dumps(out, indent=2) + "\n```\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
