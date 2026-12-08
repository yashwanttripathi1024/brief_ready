"""Tests for group-safe dataset splitting and review gates."""
import unittest

from training.scripts.split_dataset import split_records


class SplitDatasetTests(unittest.TestCase):
    def test_related_rows_stay_in_one_split_and_all_rows_are_preserved(self):
        rows = []
        for idx in range(20):
            for suffix, wording in (("a", "original"), ("b", "paraphrase")):
                rows.append({
                    "id": f"row-{idx}-{suffix}",
                    "text": f"Example scenario {idx} {wording}",
                    "primary_category": "functional_requirements" if idx % 2 == 0 else "security_privacy",
                    "source_group_id": f"group-{idx}",
                    "provenance": "synthetic",
                    "annotation_status": "candidate",
                })

        with self.assertRaisesRegex(ValueError, "unreviewed-candidate-rows"):
            split_records(rows, seed=42)
        for row in rows:
            row["annotation_status"] = "reviewed"
        splits = split_records(rows, seed=42)
        self.assertEqual(sum(len(items) for items in splits.values()), len(rows))
        group_splits = {}
        for split, items in splits.items():
            for row in items:
                group_splits.setdefault(row["source_group_id"], set()).add(split)
        self.assertTrue(all(len(value) == 1 for value in group_splits.values()))

    def test_split_is_deterministic(self):
        rows_a = [
            {"id": str(i), "text": f"text {i}", "primary_category": "cat",
             "source_group_id": f"g{i}", "annotation_status": "reviewed"}
            for i in range(100)
        ]
        rows_b = [dict(row) for row in rows_a]
        first = split_records(rows_a, seed=11)
        second = split_records(rows_b, seed=11)
        self.assertEqual(
            {key: [row["id"] for row in value] for key, value in first.items()},
            {key: [row["id"] for row in value] for key, value in second.items()},
        )

    def test_candidate_data_is_blocked_by_default(self):
        with self.assertRaisesRegex(ValueError, "unreviewed-candidate-rows"):
            split_records([{"source_group_id": "g1", "annotation_status": "candidate"}])


if __name__ == "__main__":
    unittest.main()
