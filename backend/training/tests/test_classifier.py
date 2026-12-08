"""Focused regression tests for the local classifier artifact contract."""
import json
import tempfile
import unittest
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.multiclass import OneVsRestClassifier
from sklearn.preprocessing import MultiLabelBinarizer
from scipy.sparse import hstack

from training.service.classifier import Classifier


class ClassifierArtifactTests(unittest.TestCase):
    def test_not_configured_without_artifacts(self):
        with tempfile.TemporaryDirectory() as directory:
            classifier = Classifier(directory)
            self.assertFalse(classifier.load())
            prediction = classifier.predict("a short test message")
            self.assertTrue(prediction.abstained)
            self.assertEqual(prediction.labels, [])

    def test_combined_word_and_character_features_load_and_predict(self):
        texts = [
            "protect account password login",
            "secure user authentication",
            "modern visual design layout",
            "clean page typography design",
        ] * 4
        labels = [["security"], ["security"], ["design"], ["design"]] * 4
        mlb = MultiLabelBinarizer()
        y = mlb.fit_transform(labels)
        word = TfidfVectorizer(analyzer="word", ngram_range=(1, 2), min_df=1)
        char = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1)
        xw = word.fit_transform(texts)
        xc = char.fit_transform(texts)
        model = OneVsRestClassifier(LogisticRegression(max_iter=300, random_state=42))
        model.fit(hstack([xw, xc]), y)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            joblib.dump((word, char), root / "vectorizer_pair.joblib")
            joblib.dump(word, root / "vectorizer.joblib")
            joblib.dump(model, root / "classifier.joblib")
            joblib.dump(mlb, root / "label_encoder.joblib")
            (root / "model_version.txt").write_text("fixture-v1", encoding="utf-8")
            (root / "thresholds.json").write_text(
                json.dumps({"thresholds": [0.5, 0.5], "classes": list(mlb.classes_)}),
                encoding="utf-8",
            )

            classifier = Classifier(directory)
            self.assertTrue(classifier.load())
            prediction = classifier.predict("protect account password login")
            self.assertFalse(prediction.abstained)
            self.assertEqual(prediction.model_version, "fixture-v1")
            self.assertEqual(prediction.labels[0].label, "security")


if __name__ == "__main__":
    unittest.main()
