"""Controlled intent taxonomy shared by generation and validation."""

INTENT_TAXONOMY = {
    "add_or_change_feature": "Request a new feature or change an existing capability.",
    "remove_or_disable_feature": "Remove, disable or deprecate an existing capability.",
    "clarify_requirement": "Clarify an incomplete, vague or uncertain requirement.",
    "define_acceptance_criteria": "Specify measurable conditions for accepting a deliverable.",
    "define_business_goal": "Specify a business objective or desired outcome.",
    "define_business_rule": "Specify a business policy, rule or operating condition.",
    "define_budget_or_pricing": "Specify budget, price, monetization or cost constraints.",
    "define_schedule_or_deadline": "Specify a delivery date, schedule or deadline.",
    "define_scope_or_constraint": "Define the project boundary or a general constraint.",
    "state_exclusion": "Explicitly exclude a feature, technology, user or activity.",
    "specify_conditional_behavior": "Specify behavior that applies only under stated conditions.",
    "design_ui_or_interaction": "Specify layout, styling, navigation or user interaction.",
    "improve_accessibility": "Specify accessibility or inclusive usability improvements.",
    "manage_content_or_media": "Manage text, images, video or other user content.",
    "define_authentication_or_authorization": "Specify identity verification, roles or access permissions.",
    "protect_security": "Specify security controls, threat prevention or secure operation.",
    "protect_privacy_or_data": "Specify privacy, consent, personal-data protection or retention.",
    "integrate_external_service": "Connect an external product, service or platform.",
    "define_api_or_webhook": "Specify API contracts, endpoints, events or webhooks.",
    "manage_data_or_storage": "Specify data models, databases, storage or synchronization.",
    "import_or_export_data": "Import, export, download or transfer data.",
    "automate_workflow": "Automate a sequence of tasks or business processes.",
    "configure_notifications": "Specify alerts, messages or notification delivery.",
    "define_approval_or_escalation": "Specify approvals, reviews, escalation or authorization workflows.",
    "configure_payment_or_checkout": "Specify payments, billing, checkout, refunds or transactions.",
    "define_reporting_or_analytics": "Specify reports, dashboards, metrics or analytics.",
    "specify_performance": "Specify speed, latency, throughput or response-time targets.",
    "specify_scalability_or_availability": "Specify load capacity, scaling, uptime or availability.",
    "define_reliability_or_recovery": "Specify backups, fault tolerance or disaster recovery.",
    "specify_technology_or_platform": "Choose or constrain languages, frameworks or platforms.",
    "configure_deployment_or_infrastructure": "Specify hosting, environments, deployment or infrastructure.",
    "define_compliance_or_audit": "Specify regulatory compliance, auditability or record keeping.",
    "handle_errors_or_exceptions": "Specify error handling, retries or exceptional conditions.",
    "express_dependency": "Identify a prerequisite, dependency or blocker.",
    "resolve_requirement_conflict": "Identify or resolve inconsistent requirements.",
    "compare_or_evaluate_options": "Compare alternatives or request an evaluation.",
}

INTENT_LABELS = tuple(INTENT_TAXONOMY.keys())

def format_intent_taxonomy() -> str:
    return "\\n".join(
        f"- {label}: {description}"
        for label, description in INTENT_TAXONOMY.items()
    )
