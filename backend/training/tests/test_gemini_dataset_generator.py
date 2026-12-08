"""Tests for the resumable Gemini synthetic-data workflow."""
import unittest

from training.scripts.generate_gemini_dataset import (
    CATEGORY_TARGETS,
    extract_response_text,
    normalize_example,
    scaled_targets,
)


def example(category: str = "functional_requirements", language: str = "english") -> dict:
    text = "Need a secure login page for customers."
    return {
        "text": text,
        "language": language,
        "project_domain": "website",
        "domain": "authentication",
        "primary_category": category,
        "intent_labels": ["add_or_change_feature"],
        "requirement_categories": [category, "security_privacy"],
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


class GeminiDatasetGeneratorTests(unittest.TestCase):
    def test_master_category_distribution_scales_to_20000(self):
        scaled = scaled_targets(20000)
        self.assertEqual(sum(CATEGORY_TARGETS.values()), 14000)
        self.assertEqual(sum(scaled.values()), 20000)
        self.assertNotEqual(scaled, CATEGORY_TARGETS)

    def test_small_target_uses_largest_remainder_without_losing_examples(self):
        scaled = scaled_targets(101)
        self.assertEqual(sum(scaled.values()), 101)
        self.assertTrue(all(value >= 0 for value in scaled.values()))

    def test_normalize_assigns_offsets_ids_and_synthetic_provenance(self):
        normalized = normalize_example(example(), "functional_requirements", "english", 7)
        self.assertIsNotNone(normalized)
        assert normalized is not None
        quote = normalized["evidence"][0]
        self.assertEqual(normalized["id"], "BR-SYN-000007")
        self.assertEqual(normalized["provenance"], "synthetic")
        self.assertEqual(normalized["annotation_status"], "candidate")
        self.assertEqual(normalized["text"][quote["start"]:quote["end"]], quote["text"])

    def test_normalize_accepts_legitimate_empty_annotation_arrays(self):
        row = example()
        normalized = normalize_example(row, "functional_requirements", "english", 8)
        self.assertIsNotNone(normalized)
        assert normalized is not None
        self.assertEqual(normalized["conditions"], [])
        self.assertEqual(normalized["constraints"], [])
        self.assertEqual(normalized["missing_information"], [])
        self.assertEqual(normalized["dependency"]["depends_on"], [])
        self.assertEqual(normalized["contradiction"]["conflicting_requirement_ids"], [])

    def test_normalize_rejects_unknown_intent_label(self):
        row = example()
        row["intent_labels"] = ["invented_intent_label"]
        self.assertIsNone(
            normalize_example(row, "functional_requirements", "english", 1)
        )

    def test_normalize_rejects_non_verbatim_evidence(self):
        row = example()
        row["evidence_quotes"] = ["customers want sign in"]
        self.assertIsNone(normalize_example(row, "functional_requirements", "english", 1))

    def test_normalize_rejects_wrong_category_or_language(self):
        self.assertIsNone(normalize_example(example(), "security_privacy", "hinglish", 1))

    def test_extract_response_text_reads_gemini_candidate_parts(self):
        result = extract_response_text({
            "candidates": [{"content": {"parts": [{"text": '{"examples": []}'}]}}]
        })
        self.assertEqual(result, '{"examples": []}')


if __name__ == "__main__":
    unittest.main()
