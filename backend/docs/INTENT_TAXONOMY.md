# BriefReady controlled intent taxonomy

This is the canonical vocabulary for the `intent_labels` multi-label task.
Every candidate and reviewed record must use one or more labels from this list.
Labels describe the action or purpose expressed by the client, not merely the
project domain or the requirement category.

| Label | Meaning |
|---|---|
| `add_or_change_feature` | Request a new feature or change an existing capability. |\n| `remove_or_disable_feature` | Remove, disable or deprecate an existing capability. |\n| `clarify_requirement` | Clarify an incomplete, vague or uncertain requirement. |\n| `define_acceptance_criteria` | Specify measurable conditions for accepting a deliverable. |\n| `define_business_goal` | Specify a business objective or desired outcome. |\n| `define_business_rule` | Specify a business policy, rule or operating condition. |\n| `define_budget_or_pricing` | Specify budget, price, monetization or cost constraints. |\n| `define_schedule_or_deadline` | Specify a delivery date, schedule or deadline. |\n| `define_scope_or_constraint` | Define the project boundary or a general constraint. |\n| `state_exclusion` | Explicitly exclude a feature, technology, user or activity. |\n| `specify_conditional_behavior` | Specify behavior that applies only under stated conditions. |\n| `design_ui_or_interaction` | Specify layout, styling, navigation or user interaction. |\n| `improve_accessibility` | Specify accessibility or inclusive usability improvements. |\n| `manage_content_or_media` | Manage text, images, video or other user content. |\n| `define_authentication_or_authorization` | Specify identity verification, roles or access permissions. |\n| `protect_security` | Specify security controls, threat prevention or secure operation. |\n| `protect_privacy_or_data` | Specify privacy, consent, personal-data protection or retention. |\n| `integrate_external_service` | Connect an external product, service or platform. |\n| `define_api_or_webhook` | Specify API contracts, endpoints, events or webhooks. |\n| `manage_data_or_storage` | Specify data models, databases, storage or synchronization. |\n| `import_or_export_data` | Import, export, download or transfer data. |\n| `automate_workflow` | Automate a sequence of tasks or business processes. |\n| `configure_notifications` | Specify alerts, messages or notification delivery. |\n| `define_approval_or_escalation` | Specify approvals, reviews, escalation or authorization workflows. |\n| `configure_payment_or_checkout` | Specify payments, billing, checkout, refunds or transactions. |\n| `define_reporting_or_analytics` | Specify reports, dashboards, metrics or analytics. |\n| `specify_performance` | Specify speed, latency, throughput or response-time targets. |\n| `specify_scalability_or_availability` | Specify load capacity, scaling, uptime or availability. |\n| `define_reliability_or_recovery` | Specify backups, fault tolerance or disaster recovery. |\n| `specify_technology_or_platform` | Choose or constrain languages, frameworks or platforms. |\n| `configure_deployment_or_infrastructure` | Specify hosting, environments, deployment or infrastructure. |\n| `define_compliance_or_audit` | Specify regulatory compliance, auditability or record keeping. |\n| `handle_errors_or_exceptions` | Specify error handling, retries or exceptional conditions. |\n| `express_dependency` | Identify a prerequisite, dependency or blocker. |\n| `resolve_requirement_conflict` | Identify or resolve inconsistent requirements. |\n| `compare_or_evaluate_options` | Compare alternatives or request an evaluation. |\n
## Annotation rules

1. Select one to three labels that are directly supported by the client's text.
2. Use the most specific applicable label; do not add loosely related labels.
3. Do not invent synonyms, project-specific labels or one-off labels.
4. Use `clarify_requirement` when the intent is to clarify what the client means;
   use `define_acceptance_criteria` for measurable completion conditions.
5. Use `express_dependency` for prerequisites and `resolve_requirement_conflict`
   for incompatible requirements.
6. If multiple actions are explicitly requested, multiple labels are acceptable.
7. Human reviewers may correct a label, but must not introduce a new label without
   a deliberate taxonomy revision and corresponding code/test update.

The taxonomy is versioned with the training code. Changes require updating the
generator schema, validator, fixtures, documentation and retraining plan together.
