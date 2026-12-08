# BriefReady controlled intent taxonomy (v1)

Every training record uses one or more labels from this fixed 36-label vocabulary. Labels represent the action/purpose expressed by the client, not an unrestricted topic name generated for each phrase.

| Intent label | Meaning |
|---|---|
| `add_or_change_feature` | Request a new feature or change an existing capability. |
| `remove_or_disable_feature` | Remove, disable or deprecate an existing capability. |
| `clarify_requirement` | Clarify an incomplete, vague or uncertain requirement. |
| `define_acceptance_criteria` | Specify measurable conditions for accepting a deliverable. |
| `define_business_goal` | Specify a business objective or desired outcome. |
| `define_business_rule` | Specify a business policy, rule or operating condition. |
| `define_budget_or_pricing` | Specify budget, price, monetization or cost constraints. |
| `define_schedule_or_deadline` | Specify a delivery date, schedule or deadline. |
| `define_scope_or_constraint` | Define the project boundary or a general constraint. |
| `state_exclusion` | Explicitly exclude a feature, technology, user or activity. |
| `specify_conditional_behavior` | Specify behavior that applies only under stated conditions. |
| `design_ui_or_interaction` | Specify layout, styling, navigation or user interaction. |
| `improve_accessibility` | Specify accessibility or inclusive usability improvements. |
| `manage_content_or_media` | Manage text, images, video or other user content. |
| `define_authentication_or_authorization` | Specify identity verification, roles or access permissions. |
| `protect_security` | Specify security controls, threat prevention or secure operation. |
| `protect_privacy_or_data` | Specify privacy, consent, personal-data protection or retention. |
| `integrate_external_service` | Connect an external product, service or platform. |
| `define_api_or_webhook` | Specify API contracts, endpoints, events or webhooks. |
| `manage_data_or_storage` | Specify data models, databases, storage or synchronization. |
| `import_or_export_data` | Import, export, download or transfer data. |
| `automate_workflow` | Automate a sequence of tasks or business processes. |
| `configure_notifications` | Specify alerts, messages or notification delivery. |
| `define_approval_or_escalation` | Specify approvals, reviews, escalation or authorization workflows. |
| `configure_payment_or_checkout` | Specify payments, billing, checkout, refunds or transactions. |
| `define_reporting_or_analytics` | Specify reports, dashboards, metrics or analytics. |
| `specify_performance` | Specify speed, latency, throughput or response-time targets. |
| `specify_scalability_or_availability` | Specify load capacity, scaling, uptime or availability. |
| `define_reliability_or_recovery` | Specify backups, fault tolerance or disaster recovery. |
| `specify_technology_or_platform` | Choose or constrain languages, frameworks or platforms. |
| `configure_deployment_or_infrastructure` | Specify hosting, environments, deployment or infrastructure. |
| `define_compliance_or_audit` | Specify regulatory compliance, auditability or record keeping. |
| `handle_errors_or_exceptions` | Specify error handling, retries or exceptional conditions. |
| `express_dependency` | Identify a prerequisite, dependency or blocker. |
| `resolve_requirement_conflict` | Identify or resolve inconsistent requirements. |
| `compare_or_evaluate_options` | Compare alternatives or request an evaluation. |

## Annotation policy

1. Select only labels supported by the message text.
2. Prefer the most specific label; do not invent synonyms or project-specific classes.
3. A real brief can express multiple intents. The initial offline corpus uses one primary intent per row for a clean supervised baseline.
4. `primary_category` is one of the 12 controlled requirement categories. `requirement_categories` is a list and can contain additional supported categories as the corpus is reviewed and expanded.
5. Synthetic examples remain `provenance=synthetic` and `annotation_status=candidate`. Only a human reviewer may promote a row to `reviewed` or `final`.
6. Any taxonomy change must update the generator, validator, tests, and model together.
