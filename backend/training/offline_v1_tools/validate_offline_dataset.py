#!/usr/bin/env python3
"""Strict local validator for the offline BriefReady candidate corpus."""
from __future__ import annotations
import argparse, hashlib, json, re
from collections import Counter, defaultdict
from pathlib import Path

VALID_INTENTS = {
"add_or_change_feature","remove_or_disable_feature","clarify_requirement","define_acceptance_criteria",
"define_business_goal","define_business_rule","define_budget_or_pricing","define_schedule_or_deadline",
"define_scope_or_constraint","state_exclusion","specify_conditional_behavior","design_ui_or_interaction",
"improve_accessibility","manage_content_or_media","define_authentication_or_authorization","protect_security",
"protect_privacy_or_data","integrate_external_service","define_api_or_webhook","manage_data_or_storage",
"import_or_export_data","automate_workflow","configure_notifications","define_approval_or_escalation",
"configure_payment_or_checkout","define_reporting_or_analytics","specify_performance","specify_scalability_or_availability",
"define_reliability_or_recovery","specify_technology_or_platform","configure_deployment_or_infrastructure",
"define_compliance_or_audit","handle_errors_or_exceptions","express_dependency","resolve_requirement_conflict",
"compare_or_evaluate_options"}
VALID_CATEGORIES = {
"functional_requirements","non_functional_requirements","technical_requirements","business_requirements",
"ui_ux_requirements","security_privacy","ambiguous_requirements","missing_information_dependencies",
"contradictions_conflicts","negation_conditions_constraints","performance_scalability_reliability","data_integration_workflows"}
VALID_PROJECTS = {"website","web_app","mobile_app","ecommerce","saas","video","design","api","data_platform","internal_tool","marketplace","other"}
VALID_DOMAINS = {"authentication","payments","content","booking","commerce","analytics","crm","communication","media","security","privacy","performance","data","integrations","workflow","deployment","ui_ux","other"}
REQUIRED = {"id","text","language","domain","project_domain","primary_category","intent_labels","requirement_categories","requirement_type","polarity","modality","conditions","constraints","entities","ambiguity","dependency","contradiction","missing_information","evidence","source_group_id","variation_type","provenance","annotation_status","split"}

def validate(root: Path) -> dict:
    errors=[]; rows=[]; ids=set(); texts=set(); groups=defaultdict(list)
    language=Counter(); categories=Counter(); intents=Counter(); splits=Counter()
    for split in ("train","validation","test"):
        path=root/"splits"/f"{split}.jsonl"
        if not path.exists():
            errors.append(f"missing split: {path}"); continue
        with path.open(encoding="utf-8") as fh:
            for ln,line in enumerate(fh,1):
                if not line.strip(): continue
                try: r=json.loads(line)
                except Exception as exc:
                    errors.append(f"{path}:{ln}: invalid JSON: {exc}"); continue
                missing=REQUIRED-set(r)
                if missing: errors.append(f"{path}:{ln}: missing fields {sorted(missing)}"); continue
                rid=r["id"]; text=r["text"]; lang=r["language"]; cat=r["primary_category"]
                if rid in ids: errors.append(f"duplicate id: {rid}")
                ids.add(rid)
                norm=re.sub(r"\s+"," ",text.casefold()).strip()
                if norm in texts: errors.append(f"duplicate normalized text: {rid}")
                texts.add(norm)
                if not isinstance(text,str) or not text.strip(): errors.append(f"empty text: {rid}")
                if lang not in {"english","hinglish"}: errors.append(f"invalid language: {rid}")
                language[lang]+=1
                if cat not in VALID_CATEGORIES: errors.append(f"invalid primary category: {rid}")
                categories[cat]+=1
                labels=r["intent_labels"]
                if not isinstance(labels,list) or not labels or any(x not in VALID_INTENTS for x in labels): errors.append(f"invalid intent labels: {rid}")
                intents.update(labels if isinstance(labels,list) else [])
                rc=r["requirement_categories"]
                if not isinstance(rc,list) or not rc or cat not in rc or any(x not in VALID_CATEGORIES for x in rc): errors.append(f"invalid requirement categories: {rid}")
                if r["project_domain"] not in VALID_PROJECTS: errors.append(f"invalid project domain: {rid}")
                if r["domain"] not in VALID_DOMAINS: errors.append(f"invalid domain: {rid}")
                if r["polarity"] not in {"positive","negative","neutral"}: errors.append(f"invalid polarity: {rid}")
                if r["modality"] not in {"mandatory","optional","desired"}: errors.append(f"invalid modality: {rid}")
                if r["provenance"] != "synthetic" or r["annotation_status"] != "candidate": errors.append(f"candidate provenance/status changed: {rid}")
                if r["split"] != split: errors.append(f"split mismatch: {rid}")
                evs=r["evidence"]
                if not isinstance(evs,list) or not evs: errors.append(f"missing evidence: {rid}")
                else:
                    for ev in evs:
                        if not isinstance(ev,dict): errors.append(f"bad evidence object: {rid}"); continue
                        st,en,q=ev.get("start"),ev.get("end"),ev.get("text")
                        if type(st) is not int or type(en) is not int or not isinstance(q,str) or st<0 or en<=st or en>len(text) or text[st:en]!=q:
                            errors.append(f"bad evidence offsets: {rid}")
                gid=r["source_group_id"]
                groups[gid].append((split,labels[0] if isinstance(labels,list) and labels else None,cat,lang))
                splits[split]+=1
                rows.append(r)
    group_leaks=[]
    for gid,meta in groups.items():
        splitset={x[0] for x in meta}; labelset={x[1] for x in meta}; catset={x[2] for x in meta}; langs={x[3] for x in meta}
        if len(splitset)>1: group_leaks.append(gid)
        if len(labelset)>1 or len(catset)>1: errors.append(f"mixed labels/categories inside source group {gid}")
        if langs != {"english","hinglish"}: errors.append(f"source group missing language pair {gid}")
    if len(rows)!=20000: errors.append(f"expected 20000 rows, found {len(rows)}")
    if language != Counter({"english":10000,"hinglish":10000}): errors.append(f"language balance mismatch: {language}")
    if group_leaks: errors.append(f"source group leakage: {len(group_leaks)}")
    result={"validation_passed":not errors,"rows":len(rows),"unique_ids":len(ids),"unique_texts":len(texts),"languages":dict(language),"primary_categories":dict(sorted(categories.items())),"intent_labels":len(intents),"intent_counts":dict(sorted(intents.items())),"splits":dict(splits),"source_groups":len(groups),"source_group_leaks":len(group_leaks),"errors":errors[:100],"error_count":len(errors)}
    return result

if __name__=="__main__":
    ap=argparse.ArgumentParser(); ap.add_argument("--root",default="."); args=ap.parse_args()
    result=validate(Path(args.root)); print(json.dumps(result,indent=2,ensure_ascii=False))
    raise SystemExit(0 if result["validation_passed"] else 1)
