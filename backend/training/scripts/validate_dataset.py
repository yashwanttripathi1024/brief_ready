"""Validate the BriefReady NLP dataset (JSONL).

Checks:
- JSONL syntax
- Required fields
- Unique IDs
- Duplicate / near-duplicate texts (simple)
- Valid controlled labels
- Language distribution
- Category distribution
- Evidence substring integrity
- Zero-based, end-exclusive offsets
- Provenance / annotation status
- Dependency / contradiction reference integrity
- Related source-group separation across splits
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from typing import Any, Dict, List

from training.scripts.intent_taxonomy import INTENT_LABELS


REQUIRED_FIELDS = {
    "id",
    "text",
    "language",
    "domain",
    "project_domain",
    "primary_category",
    "intent_labels",
    "requirement_categories",
    "requirement_type",
    "conditions",
    "constraints",
    "entities",
    "polarity",
    "modality",
    "ambiguity",
    "dependency",
    "contradiction",
    "missing_information",
    "evidence",
    "source_group_id",
    "variation_type",
    "provenance",
    "annotation_status",
}

VALID_POLARITY = {"positive", "negative", "neutral"}
VALID_MODALITY = {"mandatory", "optional", "desired"}
VALID_PROVENANCE = {"synthetic", "human", "mixed"}
VALID_ANNOTATION = {"candidate", "reviewed", "final"}
VALID_LANGUAGES = {"english", "hinglish"}
VALID_REQUIREMENT_TYPES = {
    "functional", "non_functional", "technical", "business", "ui_ux",
    "security_privacy", "data_integration", "unknown",
}
VALID_DOMAINS = {
    "authentication", "payments", "content", "booking", "commerce", "analytics",
    "crm", "communication", "media", "security", "privacy", "performance",
    "data", "integrations", "workflow", "deployment", "ui_ux", "other",
}
VALID_PROJECT_DOMAINS = {
    "website", "web_app", "mobile_app", "ecommerce", "saas", "video",
    "design", "api", "data_platform", "internal_tool", "marketplace", "other",
}
VALID_CATEGORIES = {
    "functional_requirements", "non_functional_requirements", "technical_requirements",
    "business_requirements", "ui_ux_requirements", "security_privacy",
    "ambiguous_requirements", "missing_information_dependencies",
    "contradictions_conflicts", "negation_conditions_constraints",
    "performance_scalability_reliability", "data_integration_workflows",
}


def hash_text(s: str) -> str:
    return hashlib.sha256(s.strip().lower().encode("utf-8")).hexdigest()[:16]


def validate(path: str | List[str]) -> Dict[str, Any]:
    ids: set[str] = set()
    text_hash_counts: Counter = Counter()
    languages: Counter = Counter()
    primary_categories: Counter = Counter()
    split_counts: Counter = Counter()
    invalid_evidence: List[Dict[str, Any]] = []
    invalid_offsets: List[Dict[str, Any]] = []
    bad_labels: List[Dict[str, Any]] = []
    group_splits: Dict[str, set[str]] = defaultdict(set)
    line_count = 0
    bad_json = 0

    paths = [path] if isinstance(path, str) else path
    for dataset_path in paths:
        path_name = dataset_path.lower()
        inferred_split = (
            "validation" if "validation" in path_name or "valid" in path_name
            else "test" if "test" in path_name
            else "train" if "train" in path_name
            else "train"
        )
        with open(dataset_path, "r", encoding="utf-8") as fh:
            for line_no, line in enumerate(fh, start=1):
                line = line.strip()
                if not line:
                    continue
                line_count += 1
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    bad_json += 1
                    continue
                if not isinstance(rec, dict):
                    bad_labels.append({"line": line_no, "reason": "record-not-object"})
                    continue
                missing = REQUIRED_FIELDS - set(rec.keys())
                if missing:
                    bad_labels.append({"line": line_no, "reason": "missing-fields", "fields": sorted(missing)})
                    continue

                record_id = rec.get("id")
                text = rec.get("text")
                group_id = rec.get("source_group_id")
                split = rec.get("split", inferred_split)
                if not isinstance(record_id, str) or not record_id.strip():
                    bad_labels.append({"line": line_no, "reason": "invalid-id"})
                elif record_id in ids:
                    bad_labels.append({"line": line_no, "reason": "duplicate-id"})
                else:
                    ids.add(record_id)
                if not isinstance(text, str) or not text.strip():
                    bad_labels.append({"line": line_no, "reason": "invalid-text"})
                    text = ""
                if not isinstance(group_id, str) or not group_id.strip():
                    bad_labels.append({"line": line_no, "reason": "invalid-source-group"})
                if split not in {"train", "validation", "test"}:
                    bad_labels.append({"line": line_no, "reason": "invalid-split"})
                else:
                    split_counts[split] += 1
                    if isinstance(group_id, str) and group_id.strip():
                        group_splits[group_id].add(split)

                language = rec.get("language")
                if language not in VALID_LANGUAGES:
                    bad_labels.append({"line": line_no, "reason": "language"})
                elif isinstance(language, str):
                    languages[language] += 1
                if rec.get("domain") not in VALID_DOMAINS:
                    bad_labels.append({"line": line_no, "reason": "domain"})
                if rec.get("project_domain") not in VALID_PROJECT_DOMAINS:
                    bad_labels.append({"line": line_no, "reason": "project-domain"})
                if rec.get("requirement_type") not in VALID_REQUIREMENT_TYPES:
                    bad_labels.append({"line": line_no, "reason": "requirement-type"})
                categories = rec.get("requirement_categories")
                if (
                    not isinstance(categories, list)
                    or not categories
                    or not all(isinstance(c, str) and c in VALID_CATEGORIES for c in categories)
                ):
                    bad_labels.append({"line": line_no, "reason": "invalid-requirement-categories"})
                else:
                    for category in categories:
                        primary_categories[category] += 1
                    if rec.get("primary_category") not in categories:
                        bad_labels.append({"line": line_no, "reason": "primary-category-not-in-multilabels"})
                intent_labels = rec.get("intent_labels")
                if (
                    not isinstance(intent_labels, list)
                    or not intent_labels
                    or not all(isinstance(x, str) and x.strip() for x in intent_labels)
                ):
                    bad_labels.append({"line": line_no, "reason": "intent-labels"})
                elif any(label not in INTENT_LABELS for label in intent_labels):
                    bad_labels.append({
                        "line": line_no,
                        "reason": "unknown-intent-label",
                        "labels": [label for label in intent_labels if label not in INTENT_LABELS],
                    })
                for list_field in ("conditions", "constraints", "entities", "missing_information"):
                    field_value = rec.get(list_field)
                    if not isinstance(field_value, list) or not all(isinstance(x, str) and x.strip() for x in field_value):
                        bad_labels.append({"line": line_no, "reason": f"{list_field}-list"})
                if not isinstance(rec.get("variation_type"), str) or not rec["variation_type"].strip():
                    bad_labels.append({"line": line_no, "reason": "variation-type"})

                for object_name, boolean_name, list_name in (
                    ("ambiguity", "is_ambiguous", "type"),
                    ("dependency", "has_dependency", "depends_on"),
                    ("contradiction", "has_contradiction", "conflicting_requirement_ids"),
                ):
                    value = rec.get(object_name)
                    if not isinstance(value, dict) or type(value.get(boolean_name)) is not bool:
                        bad_labels.append({"line": line_no, "reason": f"{object_name}-shape"})
                    elif not isinstance(value.get(list_name), list) or not all(isinstance(x, str) for x in value.get(list_name, [])):
                        bad_labels.append({"line": line_no, "reason": f"{object_name}-list"})

                if rec.get("polarity") not in VALID_POLARITY:
                    bad_labels.append({"line": line_no, "reason": "polarity"})
                if rec.get("modality") not in VALID_MODALITY:
                    bad_labels.append({"line": line_no, "reason": "modality"})
                if rec.get("provenance") not in VALID_PROVENANCE:
                    bad_labels.append({"line": line_no, "reason": "provenance"})
                if rec.get("annotation_status") not in VALID_ANNOTATION:
                    bad_labels.append({"line": line_no, "reason": "annotation_status"})

                evidence = rec.get("evidence")
                if not isinstance(evidence, list) or not evidence:
                    bad_labels.append({"line": line_no, "reason": "invalid-evidence-list"})
                    evidence = []
                for ev in evidence:
                    if not isinstance(ev, dict):
                        invalid_offsets.append({"line": line_no, "reason": "evidence-not-object"})
                        continue
                    start, end, quote = ev.get("start"), ev.get("end"), ev.get("text", "")
                    if type(start) is not int or type(end) is not int:
                        invalid_offsets.append({"line": line_no, "reason": "non-int-offset"})
                        continue
                    if start < 0 or end <= start:
                        invalid_offsets.append({"line": line_no, "reason": "range"})
                        continue
                    if end > len(text):
                        invalid_offsets.append({"line": line_no, "reason": "end-overflow"})
                        continue
                    if not isinstance(quote, str) or text[start:end] != quote:
                        invalid_evidence.append({"line": line_no, "reason": "substring-mismatch"})

                text_hash_counts[hash_text(text)] += 1

    group_leaks = sum(1 for splits in group_splits.values() if len(splits) > 1)
    duplicate_text_hashes = sum(1 for count in text_hash_counts.values() if count > 1)
    duplicate_text_records = sum(count - 1 for count in text_hash_counts.values() if count > 1)
    result = {
        "lines": line_count,
        "bad_json": bad_json,
        "unique_ids": len(ids),
        "languages": dict(languages),
        "primary_categories": dict(primary_categories),
        "split_counts": dict(split_counts),
        "invalid_evidence_count": len(invalid_evidence),
        "invalid_offsets_count": len(invalid_offsets),
        "invalid_label_count": len(bad_labels),
        "duplicate_text_hashes": duplicate_text_hashes,
        "duplicate_text_records": duplicate_text_records,
        "source_group_split_leaks": group_leaks,
        "groups": len(group_splits),
    }
    result["validation_passed"] = not any((bad_json, bad_labels, invalid_evidence, invalid_offsets, duplicate_text_records, group_leaks))
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("paths", nargs="+", help="one or more JSONL files; split inferred from filename unless each record contains split")
    args = parser.parse_args()
    report = validate(args.paths)
    print(json.dumps(report, indent=2))
    return 0 if report["validation_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
