"""Classifier wrapper. Loads a trained scikit-learn model once on
startup. If no artifact is available, the service reports
`not_configured` and returns abstained predictions.

Honest reporting: no fake scores, no fabricated labels.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import List, Optional

from scipy.sparse import hstack

from .schemas import ClassifierLabel, ClassifierPrediction


@dataclass
class ClassifierArtifacts:
    word_vectorizer: object
    char_vectorizer: Optional[object]
    classifier: object
    label_encoder: object
    thresholds: List[float]
    version: str
    auxiliary_models: dict


class Classifier:
    def __init__(self, artifacts_dir: str) -> None:
        self.artifacts_dir = artifacts_dir
        self._loaded: Optional[ClassifierArtifacts] = None
        self._version: Optional[str] = None

    @property
    def model_version(self) -> Optional[str]:
        return self._version

    @property
    def available(self) -> bool:
        return self._loaded is not None

    def load(self) -> bool:
        """Load artifacts if present. Returns True on success."""
        try:
            import joblib
        except ImportError:
            return False

        # New training runs persist both fitted feature extractors. Keep a
        # legacy single-vectorizer fallback for previously produced artifacts.
        pair_p = os.path.join(self.artifacts_dir, "vectorizer_pair.joblib")
        vec_p = os.path.join(self.artifacts_dir, "vectorizer.joblib")
        cls_p = os.path.join(self.artifacts_dir, "classifier.joblib")
        enc_p = os.path.join(self.artifacts_dir, "label_encoder.joblib")
        ver_p = os.path.join(self.artifacts_dir, "model_version.txt")
        thresholds_p = os.path.join(self.artifacts_dir, "thresholds.json")
        auxiliary_p = os.path.join(self.artifacts_dir, "auxiliary_models.joblib")

        if not all(os.path.exists(p) for p in (cls_p, enc_p)) or not (
            os.path.exists(pair_p) or os.path.exists(vec_p)
        ):
            return False
        try:
            if os.path.exists(pair_p):
                pair = joblib.load(pair_p)
                if not isinstance(pair, (tuple, list)) or len(pair) != 2:
                    return False
                word_vectorizer, char_vectorizer = pair
            else:
                word_vectorizer, char_vectorizer = joblib.load(vec_p), None

            thresholds: List[float] = []
            if os.path.exists(thresholds_p):
                import json
                with open(thresholds_p, "r", encoding="utf-8") as fh:
                    threshold_data = json.load(fh)
                raw_thresholds = threshold_data.get("thresholds", [])
                label_encoder = joblib.load(enc_p)
                classes = list(label_encoder.classes_)
                if len(raw_thresholds) == len(classes) and all(
                    0.0 <= float(v) <= 1.0 for v in raw_thresholds
                ):
                    thresholds = [float(v) for v in raw_thresholds]
            else:
                label_encoder = joblib.load(enc_p)

            if not thresholds:
                thresholds = [0.5] * len(label_encoder.classes_)

            if os.path.exists(ver_p):
                with open(ver_p, encoding="utf-8") as version_file:
                    version = version_file.read().strip()
            else:
                version = "unknown"
            self._loaded = ClassifierArtifacts(
                word_vectorizer=word_vectorizer,
                char_vectorizer=char_vectorizer,
                classifier=joblib.load(cls_p),
                label_encoder=label_encoder,
                thresholds=thresholds,
                version=version,
                auxiliary_models=joblib.load(auxiliary_p) if os.path.exists(auxiliary_p) else {},
            )
            self._version = self._loaded.version
            return True
        except Exception:
            self._loaded = None
            return False

    def predict(self, text: str, threshold: float = 0.5) -> ClassifierPrediction:
        if self._loaded is None:
            return ClassifierPrediction(labels=[], abstained=True, model_version=None, language=None)
        try:
            import numpy as np
        except ImportError:
            return ClassifierPrediction(labels=[], abstained=True, model_version=self._version, language=None)

        try:
            X_word = self._loaded.word_vectorizer.transform([text])
            if self._loaded.char_vectorizer is not None:
                X_char = self._loaded.char_vectorizer.transform([text])
                X = hstack([X_word, X_char]).tocsr()
            else:
                X = X_word

            scores = np.asarray(self._loaded.classifier.predict_proba(X))
            row = scores.reshape(1, -1)[0]
            classes = list(self._loaded.label_encoder.classes_)
            labels: List[ClassifierLabel] = []
            for index, (cls, score_value) in enumerate(zip(classes, row)):
                score = float(score_value)
                cutoff = self._loaded.thresholds[index] if index < len(self._loaded.thresholds) else threshold
                if score >= cutoff:
                    labels.append(ClassifierLabel(label=str(cls), score=score))
            labels.sort(key=lambda item: item.score, reverse=True)

            signals = self._predict_auxiliary(X, np)
            language_signal = signals.get("language")
            predicted_language = (
                str(language_signal.get("label"))
                if isinstance(language_signal, dict) and language_signal.get("label") else None
            )
            return ClassifierPrediction(
                labels=labels[:10],
                abstained=len(labels) == 0,
                model_version=self._version,
                language=predicted_language,
                signals=signals,
            )
        except Exception:
            return ClassifierPrediction(labels=[], abstained=True, model_version=self._version, language=None)

    def _predict_auxiliary(self, X, np) -> dict:
        """Return auxiliary NLP classifications, never user-facing facts."""
        output = {}
        for name, head in (self._loaded.auxiliary_models or {}).items():
            try:
                probabilities = np.asarray(head["model"].predict_proba(X))
                if probabilities.ndim == 1:
                    probabilities = probabilities.reshape(1, -1)
                row = probabilities[0]
                classes = list(head.get("classes", []))
                if head.get("kind") == "multilabel":
                    thresholds = head.get("thresholds", [])
                    selected = []
                    for index, score_value in enumerate(row):
                        score = float(score_value)
                        cutoff = float(thresholds[index]) if index < len(thresholds) else 0.5
                        if index < len(classes) and score >= cutoff:
                            selected.append({"label": str(classes[index]), "score": score})
                    output[name] = selected
                else:
                    if not classes or row.size == 0:
                        continue
                    index = int(np.argmax(row))
                    score = float(row[index])
                    label = classes[index] if index < len(classes) else str(index)
                    if name in {"ambiguity", "dependency", "contradiction"}:
                        output[name] = {"label": str(label).lower() == "true", "score": score}
                    else:
                        output[name] = {"label": str(label), "score": score}
            except Exception:
                # Each auxiliary head fails independently.
                continue
        return output
