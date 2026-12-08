"""Train BriefReady's multi-task local NLP classifier.

The supervised NLP model is distinct from the pretrained local LLM. It uses
word + character TF-IDF features and scikit-learn classifiers for category,
intent, domain, requirement type, polarity, modality, ambiguity, dependency,
and contradiction signals.

By default, every row must be human-reviewed (annotation_status=reviewed|final).
Synthetic Gemini candidates are rejected unless --allow-candidate-data is
explicitly supplied for a clearly provisional experiment.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from collections import Counter
from typing import Any, Dict, List, Sequence, Tuple

import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.multiclass import OneVsRestClassifier
from sklearn.preprocessing import LabelEncoder, MultiLabelBinarizer


def load_jsonl(path: str) -> List[dict]:
    rows: List[dict] = []
    with open(path, "r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"invalid-json-line-{line_no}") from exc
            if not isinstance(row, dict):
                raise ValueError(f"record-not-object-line-{line_no}")
            rows.append(row)
    return rows


def assert_reviewed(rows: Sequence[dict], split_name: str, allow_candidates: bool) -> None:
    unreviewed = [
        row for row in rows
        if row.get("annotation_status") not in {"reviewed", "final"}
    ]
    if unreviewed and not allow_candidates:
        raise ValueError(
            f"{split_name}-contains-unreviewed-rows:{len(unreviewed)}; "
            "review candidates or pass --allow-candidate-data for a provisional run"
        )


def check_group_leakage(train: Sequence[dict], validation: Sequence[dict]) -> None:
    train_groups = {str(row.get("source_group_id")) for row in train if row.get("source_group_id")}
    validation_groups = {str(row.get("source_group_id")) for row in validation if row.get("source_group_id")}
    overlap = train_groups & validation_groups
    if overlap:
        raise ValueError(f"source-group-leakage:{len(overlap)}")


def make_features(train_text: Sequence[str], validation_text: Sequence[str]):
    word_vec = TfidfVectorizer(
        analyzer="word", ngram_range=(1, 2), min_df=2, max_df=0.98,
        sublinear_tf=True, strip_accents=None,
    )
    char_vec = TfidfVectorizer(
        analyzer="char_wb", ngram_range=(2, 5), min_df=2, max_df=0.98,
        sublinear_tf=True,
    )
    Xw_train = word_vec.fit_transform(train_text)
    Xc_train = char_vec.fit_transform(train_text)
    Xw_val = word_vec.transform(validation_text)
    Xc_val = char_vec.transform(validation_text)
    return word_vec, char_vec, hstack([Xw_train, Xc_train]).tocsr(), hstack([Xw_val, Xc_val]).tocsr()


def probability_matrix(model: Any, X: Any) -> np.ndarray:
    try:
        raw = model.predict_proba(X)
    except Exception:
        raw = model.decision_function(X)
        raw = 1.0 / (1.0 + np.exp(-np.asarray(raw)))
    return np.asarray(raw)


def calibrate_thresholds(scores: np.ndarray, truth: np.ndarray) -> List[float]:
    thresholds: List[float] = []
    for column in range(truth.shape[1]):
        best_f1 = -1.0
        best_threshold = 0.5
        for threshold in np.linspace(0.15, 0.85, 15):
            predicted = scores[:, column] >= threshold
            actual = truth[:, column] == 1
            tp = int(np.logical_and(predicted, actual).sum())
            fp = int(np.logical_and(predicted, ~actual).sum())
            fn = int(np.logical_and(~predicted, actual).sum())
            precision = tp / (tp + fp) if tp + fp else 0.0
            recall = tp / (tp + fn) if tp + fn else 0.0
            f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
            # Prefer a slightly more conservative threshold on ties.
            if f1 > best_f1 or (f1 == best_f1 and threshold > best_threshold):
                best_f1 = f1
                best_threshold = float(threshold)
        thresholds.append(best_threshold)
    return thresholds


def train_multilabel(
    train_rows: Sequence[dict], validation_rows: Sequence[dict],
    X_train: Any, X_val: Any, field: str, seed: int,
) -> Dict[str, Any] | None:
    train_values = [row.get(field, []) for row in train_rows]
    val_values = [row.get(field, []) for row in validation_rows]
    train_values = [value if isinstance(value, list) else [] for value in train_values]
    mlb = MultiLabelBinarizer()
    y_all = mlb.fit_transform(train_values)
    if y_all.shape[1] == 0:
        return None
    # A one-class label cannot be learned; it is recorded but excluded from
    # the fitted head rather than causing an unstable estimator.
    active_indices = [
        index for index in range(y_all.shape[1])
        if 0 < int(y_all[:, index].sum()) < len(train_rows)
    ]
    if not active_indices:
        return None
    active_classes = [str(mlb.classes_[index]) for index in active_indices]
    y_train = y_all[:, active_indices]
    y_val_all = mlb.transform(val_values)
    y_val = y_val_all[:, active_indices]
    model = OneVsRestClassifier(
        LogisticRegression(
            max_iter=500, C=1.0, class_weight="balanced", random_state=seed,
            solver="liblinear",
        )
    )
    model.fit(X_train, y_train)
    scores = probability_matrix(model, X_val)
    thresholds = calibrate_thresholds(scores, y_val)
    return {
        "kind": "multilabel",
        "classes": active_classes,
        "model": model,
        "thresholds": thresholds,
        "excluded_single_class": [
            str(mlb.classes_[index]) for index in range(y_all.shape[1])
            if index not in active_indices
        ],
    }


def train_single_label(
    train_rows: Sequence[dict], X_train: Any, field: str, seed: int,
    extractor,
) -> Dict[str, Any] | None:
    values = [extractor(row) for row in train_rows]
    if any(value is None or str(value) == "" for value in values):
        return None
    encoder = LabelEncoder()
    encoded = encoder.fit_transform([str(value) for value in values])
    if len(encoder.classes_) < 2:
        return None
    model = LogisticRegression(
        max_iter=500, C=1.0, class_weight="balanced", random_state=seed,
        solver="lbfgs",
    )
    model.fit(X_train, encoded)
    return {"kind": "single", "classes": [str(x) for x in encoder.classes_], "model": model}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", required=True)
    parser.add_argument("--validation", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--allow-candidate-data", action="store_true",
        help="allow synthetic/unreviewed rows for a provisional experiment; never call results gold accuracy",
    )
    args = parser.parse_args()

    if not os.path.exists(args.train) or not os.path.exists(args.validation):
        print(json.dumps({"status": "dataset-not-found"}))
        return 0

    try:
        train = load_jsonl(args.train)
        validation = load_jsonl(args.validation)
        if not train or not validation:
            print(json.dumps({"status": "dataset-empty"}))
            return 0
        assert_reviewed(train, "train", args.allow_candidate_data)
        assert_reviewed(validation, "validation", args.allow_candidate_data)
        check_group_leakage(train, validation)
        for name, rows in (("train", train), ("validation", validation)):
            for row in rows:
                if not isinstance(row.get("text"), str) or not row["text"].strip():
                    raise ValueError(f"{name}-contains-invalid-text")
                if not isinstance(row.get("requirement_categories"), list):
                    raise ValueError(f"{name}-contains-invalid-requirement-categories")
    except (OSError, ValueError, KeyError) as exc:
        print(json.dumps({"status": "dataset-rejected", "reason": str(exc)}))
        return 2

    train_text = [row["text"] for row in train]
    validation_text = [row["text"] for row in validation]
    word_vec, char_vec, X_train, X_val = make_features(train_text, validation_text)

    category_head = train_multilabel(train, validation, X_train, X_val, "requirement_categories", args.seed)
    if category_head is None:
        print(json.dumps({"status": "no-learnable-requirement-category-labels"}))
        return 2

    auxiliary: Dict[str, Any] = {}
    multi_label_tasks = ("intent_labels",)
    for field in multi_label_tasks:
        result = train_multilabel(train, validation, X_train, X_val, field, args.seed)
        if result is not None:
            auxiliary[field] = result

    single_tasks = {
        "domain": lambda row: row.get("domain"),
        "project_domain": lambda row: row.get("project_domain"),
        "language": lambda row: row.get("language"),
        "requirement_type": lambda row: row.get("requirement_type"),
        "polarity": lambda row: row.get("polarity"),
        "modality": lambda row: row.get("modality"),
        "ambiguity": lambda row: (row.get("ambiguity") or {}).get("is_ambiguous"),
        "dependency": lambda row: (row.get("dependency") or {}).get("has_dependency"),
        "contradiction": lambda row: (row.get("contradiction") or {}).get("has_contradiction"),
    }
    for field, extractor in single_tasks.items():
        result = train_single_label(train, X_train, field, args.seed, extractor)
        if result is not None:
            auxiliary[field] = result

    os.makedirs(args.output, exist_ok=True)
    try:
        import joblib
    except ImportError:
        print(json.dumps({"status": "joblib-missing"}))
        return 2

    joblib.dump(word_vec, os.path.join(args.output, "vectorizer.joblib"))
    joblib.dump((word_vec, char_vec), os.path.join(args.output, "vectorizer_pair.joblib"))
    joblib.dump(category_head["model"], os.path.join(args.output, "classifier.joblib"))
    # Persist the labels in the exact order used by the fitted classifier.
    category_encoder = MultiLabelBinarizer(classes=category_head["classes"])
    category_encoder.fit([category_head["classes"]])
    joblib.dump(category_encoder, os.path.join(args.output, "label_encoder.joblib"))
    joblib.dump(auxiliary, os.path.join(args.output, "auxiliary_models.joblib"))

    with open(args.train, "rb") as fh:
        train_bytes = fh.read()
    with open(args.validation, "rb") as fh:
        validation_bytes = fh.read()
    fingerprint = hashlib_sha256(train_bytes + b"\0" + validation_bytes)
    train_group_hashes = sorted(
        hashlib.sha256(str(row.get("source_group_id", "")).encode("utf-8")).hexdigest()
        for row in train if row.get("source_group_id")
    )
    validation_group_hashes = sorted(
        hashlib.sha256(str(row.get("source_group_id", "")).encode("utf-8")).hexdigest()
        for row in validation if row.get("source_group_id")
    )
    contains_unreviewed = any(
        row.get("annotation_status") not in {"reviewed", "final"}
        for row in [*train, *validation]
    )
    model_version = f"briefready-nlp-v2-seed{args.seed}-{fingerprint[:12]}"
    with open(os.path.join(args.output, "model_version.txt"), "w", encoding="utf-8") as fh:
        fh.write(model_version)
    with open(os.path.join(args.output, "thresholds.json"), "w", encoding="utf-8") as fh:
        json.dump({"thresholds": category_head["thresholds"], "classes": category_head["classes"]}, fh, indent=2)
    with open(os.path.join(args.output, "training_config.json"), "w", encoding="utf-8") as fh:
        json.dump({
            "seed": args.seed,
            "n_train": len(train),
            "n_validation": len(validation),
            "n_category_labels": len(category_head["classes"]),
            "auxiliary_heads": sorted(auxiliary),
            "dataset_fingerprint": fingerprint,
            "training_data_reviewed": not contains_unreviewed,
            "provisional_candidate_data_allowed": bool(contains_unreviewed),
            "train_source_group_hashes": train_group_hashes,
            "validation_source_group_hashes": validation_group_hashes,
            "feature_extraction": "word_tfidf_1_2gram_plus_char_wb_2_5gram",
        }, fh, indent=2)

    print(json.dumps({
        "status": "trained-provisional" if contains_unreviewed else "trained",
        "n_train": len(train),
        "n_validation": len(validation),
        "n_category_labels": len(category_head["classes"]),
        "auxiliary_heads": sorted(auxiliary),
        "model_version": model_version,
        "dataset_fingerprint": fingerprint,
    }, indent=2))
    return 0



def hashlib_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


if __name__ == "__main__":
    sys.exit(main())
