"""Integration tests for reviewed-data gates and auxiliary classifier heads."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from training.service.classifier import Classifier


def make_row(index: int, split: str) -> dict:
    security = index % 2 == 0
    hinglish = index % 3 == 0
    text = (
        f"Please build secure account login workflow number {index} with password reset. "
        if security else
        f"Please create clean content dashboard number {index} with publishing workflow. "
    )
    if hinglish:
        text += " user ko easy interface chahiye."
    return {
        "id": f"{split}-{index}",
        "text": text,
        "language": "hinglish" if hinglish else "english",
        "domain": "authentication" if security else "content",
        "project_domain": "web_app" if security else "website",
        "intent_labels": ["define_authentication_or_authorization", "add_or_change_feature"] if security else ["manage_content_or_media"],
        "requirement_categories": ["security_privacy", "functional_requirements"] if security else ["functional_requirements", "ui_ux_requirements"],
        "requirement_type": "security_privacy" if security else "functional",
        "polarity": "positive" if index % 4 else "negative",
        "modality": "mandatory" if index % 5 else "optional",
        "ambiguity": {"is_ambiguous": bool(index % 3 == 0), "type": [], "reason": None},
        "dependency": {"has_dependency": bool(index % 4 == 0), "depends_on": []},
        "contradiction": {"has_contradiction": bool(index % 7 == 0), "conflicting_requirement_ids": []},
        "conditions": [],
        "constraints": [],
        "entities": [],
        "missing_information": [],
        "evidence": [{"text": "secure account login" if security else "clean content dashboard", "start": text.index("secure account login") if security else text.index("clean content dashboard"), "end": (text.index("secure account login") + len("secure account login")) if security else (text.index("clean content dashboard") + len("clean content dashboard"))}],
        "source_group_id": f"group-{split}-{index}",
        "variation_type": "original",
        "provenance": "human",
        "annotation_status": "reviewed",
        "split": split,
    }


class TrainingPipelineTests(unittest.TestCase):
    def test_training_refuses_candidate_data_by_default(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            train = root / "train.jsonl"
            validation = root / "validation.jsonl"
            rows = [make_row(i, "train") for i in range(30)]
            for row in rows:
                row["annotation_status"] = "candidate"
            train.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
            validation.write_text(json.dumps(make_row(100, "validation")) + "\n", encoding="utf-8")
            result = subprocess.run([
                sys.executable, "-m", "training.scripts.train_model",
                "--train", str(train), "--validation", str(validation),
                "--output", str(root / "artifacts"),
            ], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 2)
            self.assertIn("contains-unreviewed-rows", result.stdout)
            self.assertFalse((root / "artifacts" / "classifier.joblib").exists())

    def test_reviewed_fixture_trains_multitask_heads_and_inference_returns_signals(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            train_rows = [make_row(i, "train") for i in range(48)]
            val_rows = [make_row(i + 100, "validation") for i in range(16)]
            train = root / "train.jsonl"
            validation = root / "validation.jsonl"
            train.write_text("".join(json.dumps(row) + "\n" for row in train_rows), encoding="utf-8")
            validation.write_text("".join(json.dumps(row) + "\n" for row in val_rows), encoding="utf-8")
            artifacts = root / "artifacts"
            result = subprocess.run([
                sys.executable, "-m", "training.scripts.train_model",
                "--train", str(train), "--validation", str(validation),
                "--output", str(artifacts), "--seed", "7",
            ], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            output = json.loads(result.stdout)
            self.assertEqual(output["status"], "trained")
            self.assertIn("intent_labels", output["auxiliary_heads"])
            classifier = Classifier(str(artifacts))
            self.assertTrue(classifier.load())
            prediction = classifier.predict("Please build secure account login workflow with password reset")
            self.assertIn("intent_labels", prediction.signals)
            self.assertIn("language", prediction.signals)
            self.assertIn("ambiguity", prediction.signals)
            self.assertIsNotNone(prediction.model_version)

            # A separate held-out group must evaluate cleanly and write a real report.
            test_rows = [make_row(i + 300, "test") for i in range(12)]
            test_path = root / "test.jsonl"
            test_path.write_text("".join(json.dumps(row) + "\n" for row in test_rows), encoding="utf-8")
            report_path = root / "ML_REPORT.md"
            evaluation = subprocess.run([
                sys.executable, "-m", "training.scripts.evaluate_model",
                "--test", str(test_path), "--artifacts", str(artifacts),
                "--report", str(report_path),
            ], capture_output=True, text=True, check=False)
            self.assertEqual(evaluation.returncode, 0, evaluation.stdout + evaluation.stderr)
            evaluated = json.loads(evaluation.stdout)
            self.assertEqual(evaluated["status"], "evaluated")
            self.assertEqual(evaluated["n_test"], 12)
            self.assertTrue(report_path.exists())
            self.assertIn("macro_f1", report_path.read_text(encoding="utf-8"))

            # Reusing any train group in the test split must be rejected.
            leaked = make_row(0, "train")
            leaked_test_path = root / "test_leaked.jsonl"
            leaked_test_path.write_text(json.dumps(leaked) + "\n", encoding="utf-8")
            rejected = subprocess.run([
                sys.executable, "-m", "training.scripts.evaluate_model",
                "--test", str(leaked_test_path), "--artifacts", str(artifacts),
                "--report", str(root / "should_not_exist.md"),
            ], capture_output=True, text=True, check=False)
            self.assertEqual(rejected.returncode, 2)
            self.assertIn("test-rejected-source-group-leakage", rejected.stdout)


if __name__ == "__main__":
    unittest.main()
