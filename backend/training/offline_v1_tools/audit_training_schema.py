#!/usr/bin/env python3
"""Audit all split records against fields and values consumed by local training."""
from __future__ import annotations
import argparse, json, re, sys
from collections import Counter, defaultdict
from pathlib import Path

REQUIRED = {
    "id", "text", "language", "domain", "project_domain", "primary_category",
    "intent_labels", "requirement_categories", "requirement_type", "polarity",
    "modality", "conditions", "constraints", "entities", "ambiguity", "dependency",
    "contradiction", "missing_information", "evidence", "source_group_id",
    "variation_type", "provenance", "annotation_status", "split",
}
CATEGORIES = {
    "functional_requirements", "non_functional_requirements", "technical_requirements",
    "business_requirements", "ui_ux_requirements", "security_privacy",
    "ambiguous_requirements", "missing_information_dependencies", "contradictions_conflicts",
    "negation_conditions_constraints", "performance_scalability_reliability", "data_integration_workflows",
}
INTENTS = {
    "add_or_change_feature", "remove_or_disable_feature", "clarify_requirement",
    "define_acceptance_criteria", "define_business_goal", "define_business_rule",
    "define_budget_or_pricing", "define_schedule_or_deadline", "define_scope_or_constraint",
    "state_exclusion", "specify_conditional_behavior", "design_ui_or_interaction",
    "improve_accessibility", "manage_content_or_media", "define_authentication_or_authorization",
    "protect_security", "protect_privacy_or_data", "integrate_external_service",
    "define_api_or_webhook", "manage_data_or_storage", "import_or_export_data",
    "automate_workflow", "configure_notifications", "define_approval_or_escalation",
    "configure_payment_or_checkout", "define_reporting_or_analytics", "specify_performance",
    "specify_scalability_or_availability", "define_reliability_or_recovery",
    "specify_technology_or_platform", "configure_deployment_or_infrastructure",
    "define_compliance_or_audit", "handle_errors_or_exceptions", "express_dependency",
    "resolve_requirement_conflict", "compare_or_evaluate_options",
}
PROJECTS = {"website", "web_app", "mobile_app", "ecommerce", "saas", "video", "design", "api", "data_platform", "internal_tool", "marketplace", "other"}
DOMAINS = {"authentication", "payments", "content", "booking", "commerce", "analytics", "crm", "communication", "media", "security", "privacy", "performance", "data", "integrations", "workflow", "deployment", "ui_ux", "other"}
REQ_TYPES = {"functional", "non_functional", "technical", "business", "ui_ux", "security_privacy", "data_integration", "unknown"}


def audit(root: Path) -> dict:
    errors: list[str] = []
    counts = Counter()
    lang_counts = Counter()
    intent_counts = Counter()
    category_counts = Counter()
    split_intent = defaultdict(Counter)
    split_category = defaultdict(Counter)
    ids: set[str] = set()
    normalized_texts: set[str] = set()
    groups: dict[str, dict] = {}
    total = 0

    for split in ("train", "validation", "test"):
        path = root / "splits" / f"{split}.jsonl"
        if not path.is_file():
            errors.append(f"missing split file: {path}")
            continue
        with path.open(encoding="utf-8") as handle:
            for line_no, line in enumerate(handle, 1):
                if not line.strip():
                    continue
                total += 1
                try:
                    row = json.loads(line)
                except json.JSONDecodeError as exc:
                    errors.append(f"{path}:{line_no}: invalid JSON: {exc}")
                    continue
                if not isinstance(row, dict):
                    errors.append(f"{path}:{line_no}: record is not an object")
                    continue
                missing = REQUIRED - row.keys()
                if missing:
                    errors.append(f"{path}:{line_no}: missing fields {sorted(missing)}")
                    continue

                rid, text = row["id"], row["text"]
                if not isinstance(rid, str) or not rid.strip():
                    errors.append(f"{path}:{line_no}: invalid id")
                elif rid in ids:
                    errors.append(f"{path}:{line_no}: duplicate id {rid}")
                ids.add(rid)
                if not isinstance(text, str) or not text.strip():
                    errors.append(f"{path}:{line_no}: invalid text")
                    text = ""
                normalized = re.sub(r"\s+", " ", text.casefold()).strip()
                if normalized in normalized_texts:
                    errors.append(f"{path}:{line_no}: duplicate normalized text {rid}")
                normalized_texts.add(normalized)

                if row["split"] != split:
                    errors.append(f"{path}:{line_no}: split field mismatch")
                counts[split] += 1
                if row["language"] not in {"english", "hinglish"}:
                    errors.append(f"{path}:{line_no}: invalid language")
                lang_counts[row["language"]] += 1
                if row["domain"] not in DOMAINS:
                    errors.append(f"{path}:{line_no}: invalid domain")
                if row["project_domain"] not in PROJECTS:
                    errors.append(f"{path}:{line_no}: invalid project_domain")
                if row["primary_category"] not in CATEGORIES:
                    errors.append(f"{path}:{line_no}: invalid primary_category")
                category_counts[row["primary_category"]] += 1
                split_category[split][row["primary_category"]] += 1

                rc = row["requirement_categories"]
                if not isinstance(rc, list) or not rc or any(not isinstance(x, str) or x not in CATEGORIES for x in rc):
                    errors.append(f"{path}:{line_no}: invalid requirement_categories")
                elif row["primary_category"] not in rc:
                    errors.append(f"{path}:{line_no}: primary category absent from requirement_categories")

                labels = row["intent_labels"]
                if not isinstance(labels, list) or not labels or any(not isinstance(x, str) or x not in INTENTS for x in labels):
                    errors.append(f"{path}:{line_no}: invalid intent_labels")
                else:
                    intent_counts.update(labels)
                    split_intent[split].update(labels)

                if row["requirement_type"] not in REQ_TYPES:
                    errors.append(f"{path}:{line_no}: invalid requirement_type")
                if row["polarity"] not in {"positive", "negative", "neutral"}:
                    errors.append(f"{path}:{line_no}: invalid polarity")
                if row["modality"] not in {"mandatory", "optional", "desired"}:
                    errors.append(f"{path}:{line_no}: invalid modality")

                for field in ("conditions", "constraints", "entities", "missing_information"):
                    value = row[field]
                    if not isinstance(value, list) or any(not isinstance(x, str) for x in value):
                        errors.append(f"{path}:{line_no}: invalid {field} array")

                nested = (
                    ("ambiguity", "is_ambiguous", "type"),
                    ("dependency", "has_dependency", "depends_on"),
                    ("contradiction", "has_contradiction", "conflicting_requirement_ids"),
                )
                for field, boolean_field, list_field in nested:
                    value = row[field]
                    if (not isinstance(value, dict) or type(value.get(boolean_field)) is not bool
                            or not isinstance(value.get(list_field), list)
                            or any(not isinstance(x, str) for x in value[list_field])):
                        errors.append(f"{path}:{line_no}: invalid {field} object")

                evidence = row["evidence"]
                if not isinstance(evidence, list) or not evidence:
                    errors.append(f"{path}:{line_no}: missing evidence")
                else:
                    for item in evidence:
                        if not isinstance(item, dict):
                            errors.append(f"{path}:{line_no}: evidence is not an object")
                            continue
                        start, end, quote = item.get("start"), item.get("end"), item.get("text")
                        if (type(start) is not int or type(end) is not int or not isinstance(quote, str)
                                or start < 0 or end <= start or end > len(text) or text[start:end] != quote):
                            errors.append(f"{path}:{line_no}: invalid evidence offsets")

                if row["provenance"] != "synthetic" or row["annotation_status"] != "candidate":
                    errors.append(f"{path}:{line_no}: expected synthetic candidate provenance")
                if not isinstance(row["source_group_id"], str) or not row["source_group_id"]:
                    errors.append(f"{path}:{line_no}: invalid source_group_id")
                if not isinstance(row["variation_type"], str) or not row["variation_type"]:
                    errors.append(f"{path}:{line_no}: invalid variation_type")

                gid = row["source_group_id"]
                meta = groups.setdefault(gid, {"splits": set(), "languages": set(), "categories": set(), "intents": set()})
                meta["splits"].add(split)
                meta["languages"].add(row["language"])
                meta["categories"].add(row["primary_category"])
                meta["intents"].add(tuple(labels) if isinstance(labels, list) else ())

    leaks = [gid for gid, meta in groups.items() if len(meta["splits"]) > 1]
    for gid, meta in groups.items():
        if meta["languages"] != {"english", "hinglish"}:
            errors.append(f"source group missing bilingual pair: {gid}")
        if len(meta["categories"]) != 1 or len(meta["intents"]) != 1:
            errors.append(f"source group has inconsistent labels: {gid}")

    if total != 20000:
        errors.append(f"expected 20000 rows, found {total}")
    if lang_counts != Counter({"english": 10000, "hinglish": 10000}):
        errors.append(f"language counts not balanced: {dict(lang_counts)}")
    if leaks:
        errors.append(f"source-group split leakage: {len(leaks)}")
    if set(intent_counts) != INTENTS:
        errors.append("not all controlled intent labels present")
    if set(category_counts) != CATEGORIES:
        errors.append("not all requirement categories present")
    if set(split_intent["train"]) != INTENTS:
        errors.append("training split does not contain all intent labels")
    if set(split_category["train"]) != CATEGORIES:
        errors.append("training split does not contain all requirement categories")

    return {
        "validation_passed": not errors,
        "rows": total,
        "required_fields": sorted(REQUIRED),
        "unique_ids": len(ids),
        "unique_normalized_texts": len(normalized_texts),
        "language_counts": dict(lang_counts),
        "split_counts": dict(counts),
        "source_groups": len(groups),
        "source_group_split_leaks": len(leaks),
        "intent_label_count": len(intent_counts),
        "intent_min_support": min(intent_counts.values()) if intent_counts else 0,
        "intent_max_support": max(intent_counts.values()) if intent_counts else 0,
        "training_intent_label_count": len(split_intent["train"]),
        "training_category_count": len(split_category["train"]),
        "provenance": "synthetic",
        "annotation_status": "candidate",
        "errors": errors[:100],
        "error_count": len(errors),
    }

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=".")
    parser.add_argument("--report", default="eval/training_schema_audit.json")
    args = parser.parse_args()
    result = audit(Path(args.root))
    out = Path(args.report)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["validation_passed"] else 1)
