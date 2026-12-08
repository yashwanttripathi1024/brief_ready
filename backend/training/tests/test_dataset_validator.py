"""Regression tests for split leakage and evidence integrity checks."""
import json
import tempfile
import unittest
from pathlib import Path

from training.scripts.validate_dataset import validate
from training.scripts.generate_gemini_dataset import normalize_example


def record(record_id: str, split: str, group: str = "GROUP-1") -> dict:
    text = "Need a login page"
    return {
        "id": record_id,
        "text": text,
        "language": "english",
        "domain": "authentication",
        "project_domain": "website",
        "primary_category": "functional_requirements",
        "intent_labels": ["add_or_change_feature"],
        "requirement_categories": ["functional_requirements"],
        "requirement_type": "functional",
        "polarity": "positive",
        "modality": "mandatory",
        "conditions": [],
        "constraints": [],
        "entities": [],
        "ambiguity": {"is_ambiguous": False, "type": [], "reason": None},
        "dependency": {"has_dependency": False, "depends_on": []},
        "contradiction": {"has_contradiction": False, "conflicting_requirement_ids": []},
        "missing_information": [],
        "evidence": [{"text": "login page", "start": 7, "end": 17}],
        "source_group_id": group,
        "variation_type": "original",
        "provenance": "human",
        "annotation_status": "reviewed",
        "split": split,
    }


class DatasetValidatorTests(unittest.TestCase):
    def test_gemini_candidate_schema_passes_dataset_validator(self):
        raw = {
            "text": "Need a secure login page for customers.",
            "language": "english",
            "project_domain": "website",
            "domain": "authentication",
            "primary_category": "functional_requirements",
            "intent_labels": ["add_or_change_feature"],
            "requirement_categories": ["functional_requirements", "security_privacy"],
            "requirement_type": "functional",
            "polarity": "positive",
            "modality": "mandatory",
            "conditions": [],
            "constraints": [],
            "entities": ["login page"],
            "ambiguity": {"is_ambiguous": False, "type": [], "reason": ""},
            "dependency": {"has_dependency": False, "depends_on": []},
            "contradiction": {"has_contradiction": False, "conflicting_requirement_ids": []},
            "missing_information": [],
            "evidence_quotes": ["secure login page"],
        }
        candidate = normalize_example(raw, "functional_requirements", "english", 1)
        self.assertIsNotNone(candidate)
        assert candidate is not None
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "candidates.jsonl"
            path.write_text(json.dumps(candidate) + "\n", encoding="utf-8")
            report = validate(str(path))
            self.assertTrue(report["validation_passed"], report)

    def test_rejects_unknown_intent_label(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "invalid-intent.jsonl"
            row = record("A", "train")
            row["intent_labels"] = ["invented_intent_label"]
            path.write_text(json.dumps(row) + "\\n", encoding="utf-8")
            report = validate(str(path))
            self.assertFalse(report["validation_passed"])

    def test_detects_source_group_leakage_across_split_files(self):
        with tempfile.TemporaryDirectory() as directory:
            train = Path(directory) / "train.jsonl"
            test = Path(directory) / "test.jsonl"
            train.write_text(json.dumps(record("A", "train")) + "\n", encoding="utf-8")
            test.write_text(json.dumps(record("B", "test")) + "\n", encoding="utf-8")
            report = validate([str(train), str(test)])
            self.assertEqual(report["source_group_split_leaks"], 1)
            self.assertFalse(report["validation_passed"])

    def test_accepts_valid_single_split_and_counts_exact_duplicates(self):
        with tempfile.TemporaryDirectory() as directory:
            train = Path(directory) / "train.jsonl"
            first = record("A", "train", "G1")
            second = record("B", "train", "G2")
            second["text"] = "Need a secure checkout page"
            second["evidence"] = [{"text": "checkout page", "start": 14, "end": 27}]
            train.write_text(
                json.dumps(first) + "\n" + json.dumps(second) + "\n",
                encoding="utf-8",
            )
            report = validate(str(train))
            self.assertTrue(report["validation_passed"], report)
            duplicate = record("C", "train", "G3")
            train.write_text(
                json.dumps(first) + "\n" + json.dumps(second) + "\n" + json.dumps(duplicate) + "\n",
                encoding="utf-8",
            )
            report = validate(str(train))
            self.assertFalse(report["validation_passed"])
            self.assertEqual(report["duplicate_text_hashes"], 1)
            self.assertEqual(report["duplicate_text_records"], 1)


if __name__ == "__main__":
    unittest.main()
