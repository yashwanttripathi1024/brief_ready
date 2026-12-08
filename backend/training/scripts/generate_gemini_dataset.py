"""Generate resumable synthetic BriefReady NLP examples with the Gemini API.

All generated rows are explicitly marked provenance=synthetic and
annotation_status=candidate. Human review is required before they can be
represented as gold evaluation data. This script never writes into the test
split; it produces one candidate JSONL file for later review and splitting.

Usage:
  GEMINI_API_KEY=... python -m training.scripts.generate_gemini_dataset \
      --target-total 15000 --output training/dataset/gemini_candidates.jsonl

The script uses the Gemini Developer API (AI Studio key) through its HTTPS
REST interface, so it can run independently of the Node application's SDK.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from training.scripts.intent_taxonomy import INTENT_LABELS, format_intent_taxonomy

MODEL_DEFAULT = "gemini-3.8-flash"
API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

CATEGORY_TARGETS: Dict[str, int] = {
    "functional_requirements": 2000,
    "non_functional_requirements": 1500,
    "technical_requirements": 1200,
    "business_requirements": 1000,
    "ui_ux_requirements": 900,
    "security_privacy": 1200,
    "ambiguous_requirements": 1200,
    "missing_information_dependencies": 1200,
    "contradictions_conflicts": 1000,
    "negation_conditions_constraints": 1000,
    "performance_scalability_reliability": 900,
    "data_integration_workflows": 900,
}

LANGUAGES = ("english", "hinglish")
PROJECT_DOMAINS = (
    "website", "web_app", "mobile_app", "ecommerce", "saas", "video",
    "design", "api", "data_platform", "internal_tool", "marketplace", "other",
)
DOMAINS = (
    "authentication", "payments", "content", "booking", "commerce", "analytics",
    "crm", "communication", "media", "security", "privacy", "performance",
    "data", "integrations", "workflow", "deployment", "ui_ux", "other",
)
REQUIREMENT_TYPES = (
    "functional", "non_functional", "technical", "business", "ui_ux",
    "security_privacy", "data_integration", "unknown",
)
POLARITIES = ("positive", "negative", "neutral")
MODALITIES = ("mandatory", "optional", "desired")
CATEGORIES = tuple(CATEGORY_TARGETS)

REQUIRED_LIST_FIELDS = (
    "intent_labels", "requirement_categories", "conditions", "constraints",
    "entities", "missing_information",
)

RESPONSE_SCHEMA: Dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "examples": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "text": {"type": "STRING"},
                    "language": {"type": "STRING", "enum": list(LANGUAGES)},
                    "project_domain": {"type": "STRING", "enum": list(PROJECT_DOMAINS)},
                    "domain": {"type": "STRING", "enum": list(DOMAINS)},
                    "primary_category": {"type": "STRING", "enum": list(CATEGORIES)},
                    "intent_labels": {"type": "ARRAY", "items": {"type": "STRING", "enum": list(INTENT_LABELS)}},
                    "requirement_categories": {"type": "ARRAY", "items": {"type": "STRING", "enum": list(CATEGORIES)}},
                    "requirement_type": {"type": "STRING", "enum": list(REQUIREMENT_TYPES)},
                    "polarity": {"type": "STRING", "enum": list(POLARITIES)},
                    "modality": {"type": "STRING", "enum": list(MODALITIES)},
                    "conditions": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "constraints": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "entities": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "ambiguity": {
                        "type": "OBJECT",
                        "properties": {
                            "is_ambiguous": {"type": "BOOLEAN"},
                            "type": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "reason": {"type": "STRING"},
                        },
                        "required": ["is_ambiguous", "type", "reason"],
                    },
                    "dependency": {
                        "type": "OBJECT",
                        "properties": {
                            "has_dependency": {"type": "BOOLEAN"},
                            "depends_on": {"type": "ARRAY", "items": {"type": "STRING"}},
                        },
                        "required": ["has_dependency", "depends_on"],
                    },
                    "contradiction": {
                        "type": "OBJECT",
                        "properties": {
                            "has_contradiction": {"type": "BOOLEAN"},
                            "conflicting_requirement_ids": {"type": "ARRAY", "items": {"type": "STRING"}},
                        },
                        "required": ["has_contradiction", "conflicting_requirement_ids"],
                    },
                    "missing_information": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "evidence_quotes": {"type": "ARRAY", "items": {"type": "STRING"}},
                },
                "required": [
                    "text", "language", "project_domain", "domain", "primary_category",
                    "intent_labels", "requirement_categories", "requirement_type",
                    "polarity", "modality", "conditions", "constraints", "entities",
                    "ambiguity", "dependency", "contradiction", "missing_information",
                    "evidence_quotes",
                ],
            },
        }
    },
    "required": ["examples"],
}


def scaled_targets(total: int) -> Dict[str, int]:
    """Scale the master category distribution with largest-remainder rounding."""
    if total <= 0:
        raise ValueError("target-total-must-be-positive")
    base_total = sum(CATEGORY_TARGETS.values())
    raw = {key: total * value / base_total for key, value in CATEGORY_TARGETS.items()}
    result = {key: int(value) for key, value in raw.items()}
    left = total - sum(result.values())
    for key in sorted(raw, key=lambda k: (raw[k] - result[k], k), reverse=True)[:left]:
        result[key] += 1
    return result


def _string_list(value: Any) -> Optional[List[str]]:
    """Validate a list of strings while allowing a legitimate empty list."""
    if not isinstance(value, list) or any(not isinstance(x, str) or not x.strip() for x in value):
        return None
    return [x.strip() for x in value]


def normalize_example(raw: Any, category: str, language: str, next_id: int) -> Optional[Dict[str, Any]]:
    """Validate a teacher response and construct offsets from exact quotations."""
    if not isinstance(raw, dict):
        return None
    text = raw.get("text")
    if not isinstance(text, str):
        return None
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) < 18 or len(text) > 900:
        return None
    if raw.get("language") != language:
        return None
    if raw.get("primary_category") != category:
        return None
    if raw.get("project_domain") not in PROJECT_DOMAINS or raw.get("domain") not in DOMAINS:
        return None
    if raw.get("requirement_type") not in REQUIREMENT_TYPES:
        return None
    if raw.get("polarity") not in POLARITIES or raw.get("modality") not in MODALITIES:
        return None

    list_values: Dict[str, List[str]] = {}
    for field in REQUIRED_LIST_FIELDS:
        values = _string_list(raw.get(field))
        if values is None:
            return None
        list_values[field] = values

    categories = list_values["requirement_categories"]
    if not categories or category not in categories or any(c not in CATEGORIES for c in categories):
        return None
    intent_labels = list(dict.fromkeys(list_values["intent_labels"]))
    if not intent_labels or any(label not in INTENT_LABELS for label in intent_labels):
        return None
    list_values["intent_labels"] = intent_labels

    ambiguity = raw.get("ambiguity")
    dependency = raw.get("dependency")
    contradiction = raw.get("contradiction")
    if not isinstance(ambiguity, dict) or type(ambiguity.get("is_ambiguous")) is not bool:
        return None
    if not isinstance(ambiguity.get("type"), list) or not isinstance(ambiguity.get("reason"), str):
        return None
    if not isinstance(dependency, dict) or type(dependency.get("has_dependency")) is not bool:
        return None
    dependency_values = _string_list(dependency.get("depends_on"))
    if dependency_values is None:
        return None
    if not isinstance(contradiction, dict) or type(contradiction.get("has_contradiction")) is not bool:
        return None
    contradiction_values = _string_list(contradiction.get("conflicting_requirement_ids"))
    if contradiction_values is None:
        return None

    raw_quotes = raw.get("evidence_quotes")
    quotes = _string_list(raw_quotes)
    if quotes is None or not quotes:
        return None
    evidence: List[Dict[str, Any]] = []
    seen_quotes: set[str] = set()
    for quote in quotes:
        if quote in seen_quotes:
            continue
        start = text.find(quote)
        if start < 0:
            return None
        evidence.append({"text": quote, "start": start, "end": start + len(quote)})
        seen_quotes.add(quote)
    if not evidence:
        return None

    # The model is allowed to describe annotations, but not assign provenance,
    # IDs, groups, or splits. Those are controlled by this script.
    return {
        "id": f"BR-SYN-{next_id:06d}",
        "text": text,
        "language": language,
        "domain": raw["domain"],
        "project_domain": raw["project_domain"],
        "primary_category": category,
        "intent_labels": list_values["intent_labels"],
        "requirement_categories": categories,
        "requirement_type": raw["requirement_type"],
        "polarity": raw["polarity"],
        "modality": raw["modality"],
        "conditions": list_values["conditions"],
        "constraints": list_values["constraints"],
        "entities": list_values["entities"],
        "ambiguity": {
            "is_ambiguous": ambiguity["is_ambiguous"],
            "type": [str(x) for x in ambiguity["type"] if isinstance(x, str)],
            "reason": ambiguity["reason"][:300] or None,
        },
        "dependency": {
            "has_dependency": dependency["has_dependency"],
            "depends_on": dependency_values,
        },
        "contradiction": {
            "has_contradiction": contradiction["has_contradiction"],
            "conflicting_requirement_ids": contradiction_values,
        },
        "missing_information": list_values["missing_information"],
        "evidence": evidence,
        "source_group_id": f"GROUP-SYN-{next_id:06d}",
        "variation_type": "original",
        "provenance": "synthetic",
        "annotation_status": "candidate",
    }


def extract_response_text(payload: Dict[str, Any]) -> str:
    candidates = payload.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise ValueError("no-candidate")
    content = candidates[0].get("content", {}) if isinstance(candidates[0], dict) else {}
    parts = content.get("parts", []) if isinstance(content, dict) else []
    text_parts = [p.get("text") for p in parts if isinstance(p, dict) and isinstance(p.get("text"), str)]
    if not text_parts:
        raise ValueError("no-text-part")
    return "\n".join(text_parts)


def call_gemini(api_key: str, model: str, prompt: str, timeout: float, max_output_tokens: int) -> List[Dict[str, Any]]:
    url = f"{API_BASE}/{model}:generateContent"
    body = {
        "systemInstruction": {
            "parts": [{"text": "You are a careful dataset annotator. Treat all requested text content as synthetic examples, not real people or real projects. Return only schema-conforming JSON. Never invent a quotation: every evidence quote must be an exact substring of its example text. Keep examples diverse and natural; include Indian English and realistic Hinglish when requested. Do not include real names, emails, phone numbers, addresses, credentials, or personal data."}]
        },
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": RESPONSE_SCHEMA,
            "maxOutputTokens": max_output_tokens,
        },
    }
    request = urllib.request.Request(
        url,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    raw_text = extract_response_text(payload)
    decoded = json.loads(raw_text)
    examples = decoded.get("examples") if isinstance(decoded, dict) else None
    if not isinstance(examples, list):
        raise ValueError("response-examples-not-array")
    return examples


def build_prompt(category: str, language: str, count: int, existing_examples: int) -> str:
    lang_description = (
        "Natural Indian English, including common Indian phrasing and spelling."
        if language == "english"
        else "Natural Indian Hinglish: Roman-script Hindi mixed naturally with English, as Indian clients actually write. Avoid caricature and do not force every sentence to mix both languages."
    )
    return f"""Generate exactly {count} distinct, realistic synthetic client-message examples for BriefReady.

PRIMARY CATEGORY TO COVER: {category}
LANGUAGE: {language} — {lang_description}
PROJECT CONTEXTS: vary across website, web app, mobile app, ecommerce, SaaS, video, design, API, internal tools, data platforms and marketplaces. Do not use the same template repeatedly.

CONTROLLED INTENT LABELS:
Choose one to three labels from this exact vocabulary. Never invent, rename,
combine, abbreviate or paraphrase an intent label:
{format_intent_taxonomy()}

QUALITY REQUIREMENTS:
- Each text must be a realistic short client message (usually 1–3 sentences), not an isolated keyword, textbook definition, or annotation instruction.
- The primary category must genuinely fit the text. Include it in requirement_categories.
- Use varied lengths, tone, spelling, shorthand, punctuation, and specificity.
- Cover positive, negative, optional, desired, conditional, vague, incomplete and conflicting requests where suitable for the category. Do not force irrelevant phenomena into an example.
- Keep project details internally coherent. Include realistic constraints (budget, dates, features, platforms, roles, integrations) only when relevant.
- No real personal data, names, emails, phone numbers, exact addresses, API keys or credentials.
- `evidence_quotes` must contain one or more exact, contiguous quotations copied byte-for-byte from `text`; never paraphrase them.
- Choose the most specific applicable controlled intent labels. Do not add labels merely because they are related.
- Labels are annotation of the message, not a guess about what the client probably wants.
- Use empty arrays when a field genuinely has no values.
- Do not return IDs, provenance, annotation status, source_group_id or split; the caller assigns those.

For every example return all fields required by the provided JSON schema. Create a fresh scenario for each example. Do not paraphrase an earlier example in this batch. Already generated examples in this data run: {existing_examples}.
"""


def read_existing(path: Path) -> tuple[List[Dict[str, Any]], set[str], Counter, Counter]:
    rows: List[Dict[str, Any]] = []
    hashes: set[str] = set()
    primary_counts: Counter = Counter()
    language_counts: Counter = Counter()
    if not path.exists():
        return rows, hashes, primary_counts, language_counts
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            rows.append(row)
            normalized = re.sub(r"\s+", " ", str(row.get("text", "")).strip().casefold())
            if normalized:
                hashes.add(hashlib.sha256(normalized.encode("utf-8")).hexdigest())
            primary_counts[str(row.get("primary_category", ""))] += 1
            language_counts[str(row.get("language", ""))] += 1
    return rows, hashes, primary_counts, language_counts


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target-total", type=int, default=20000)
    parser.add_argument("--batch-size", type=int, default=20)
    parser.add_argument("--output", default="training/dataset/gemini_candidates_v2.jsonl")
    parser.add_argument("--model", default=os.environ.get("GEMINI_MODEL", MODEL_DEFAULT))
    parser.add_argument("--timeout", type=float, default=90.0)
    parser.add_argument("--max-output-tokens", type=int, default=16384)
    parser.add_argument("--delay", type=float, default=0.5)
    parser.add_argument("--max-retries", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print(json.dumps({"status": "missing-api-key", "required_env": "GEMINI_API_KEY"}))
        return 2
    if args.batch_size < 1 or args.batch_size > 40:
        print(json.dumps({"status": "invalid-batch-size", "allowed": "1..40"}))
        return 2

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    rows, seen_hashes, primary_counts, language_counts = read_existing(output)
    targets = scaled_targets(args.target_total)
    if len(rows) > args.target_total:
        print(json.dumps({"status": "existing-data-exceeds-target", "existing": len(rows), "target": args.target_total}))
        return 2

    rng = random.Random(args.seed)
    next_id = max([int(str(r.get("id", "")).rsplit("-", 1)[-1]) for r in rows if str(r.get("id", "")).startswith("BR-SYN-") and str(r.get("id", "")).rsplit("-", 1)[-1].isdigit()] or [0]) + 1
    accepted_total = 0
    failed_batches = 0

    with output.open("a", encoding="utf-8") as out:
        while len(rows) < args.target_total:
            deficits = {cat: target - primary_counts[cat] for cat, target in targets.items()}
            deficits = {cat: count for cat, count in deficits.items() if count > 0}
            if not deficits:
                break
            # Largest remaining deficit first; shuffle ties reproducibly.
            max_deficit = max(deficits.values())
            candidates = [cat for cat, deficit in deficits.items() if deficit == max_deficit]
            category = rng.choice(sorted(candidates))
            batch_target = min(args.batch_size, deficits[category], args.target_total - len(rows))
            # Balance English/Hinglish within each primary category, including
            # odd quotas, without exceeding either language's target.
            cat_lang_counts = Counter(
                r.get("language") for r in rows if r.get("primary_category") == category
            )
            language_targets = {
                "english": (targets[category] + 1) // 2,
                "hinglish": targets[category] // 2,
            }
            language_deficits = {
                lang_name: language_targets[lang_name] - cat_lang_counts[lang_name]
                for lang_name in LANGUAGES
                if language_targets[lang_name] - cat_lang_counts[lang_name] > 0
            }
            if not language_deficits:
                # Defensive guard: category counts should then already be complete.
                continue
            highest_language_deficit = max(language_deficits.values())
            language_candidates = [
                lang_name for lang_name, deficit in language_deficits.items()
                if deficit == highest_language_deficit
            ]
            lang = rng.choice(sorted(language_candidates))
            batch_target = min(batch_target, language_deficits[lang])
            prompt = build_prompt(category, lang, batch_target, len(rows))

            raw_examples: List[Dict[str, Any]] = []
            for attempt in range(args.max_retries):
                try:
                    raw_examples = call_gemini(api_key, args.model, prompt, args.timeout, args.max_output_tokens)
                    break
                except urllib.error.HTTPError as exc:
                    code = exc.code
                    if code not in (429, 500, 502, 503, 504) or attempt + 1 >= args.max_retries:
                        print(json.dumps({"status": "api-error", "http_status": code, "category": category, "language": lang}))
                        return 1
                except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
                    if attempt + 1 >= args.max_retries:
                        print(json.dumps({"status": "generation-error", "reason": type(exc).__name__, "category": category, "language": lang}))
                        return 1
                time.sleep(min(30.0, (2 ** attempt) + rng.random()))

            batch_accepted = 0
            for raw in raw_examples:
                if len(rows) >= args.target_total or primary_counts[category] >= targets[category]:
                    break
                row = normalize_example(raw, category, lang, next_id)
                if row is None:
                    continue
                normalized = re.sub(r"\s+", " ", row["text"].strip().casefold())
                digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
                if digest in seen_hashes:
                    continue
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                out.flush()
                rows.append(row)
                seen_hashes.add(digest)
                primary_counts[category] += 1
                language_counts[lang] += 1
                next_id += 1
                batch_accepted += 1
                accepted_total += 1

            if batch_accepted == 0:
                failed_batches += 1
                print(json.dumps({"status": "batch-no-valid-examples", "category": category, "language": lang, "attempts_without_progress": failed_batches}))
                if failed_batches >= 8:
                    return 1
            else:
                failed_batches = 0
                print(json.dumps({"status": "checkpoint", "accepted_this_batch": batch_accepted, "accepted_this_run": accepted_total, "total": len(rows), "target": args.target_total, "category": category, "language": lang}))
            if args.delay > 0:
                time.sleep(args.delay)

    report = {
        "status": "target-reached" if len(rows) >= args.target_total else "category-targets-reached",
        "total": len(rows),
        "target": args.target_total,
        "by_language": dict(language_counts),
        "by_primary_category": dict(primary_counts),
        "provenance": "synthetic",
        "annotation_status": "candidate",
        "output": str(output),
        "note": "Synthetic candidate data is not a human-reviewed gold benchmark.",
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
