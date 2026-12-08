#!/usr/bin/env python3
"""Build a deterministic, offline, synthetic BriefReady requirements corpus.

No network access, Gemini, external API, pretrained model, or downloaded corpus is used.
All rows remain synthetic/candidate and require human review before production use.
"""
from __future__ import annotations
import argparse, hashlib, json, random, re
from collections import Counter, defaultdict
from pathlib import Path

SEED = 20261206
TARGET = 20_000

PROJECTS = {
    "website": ("customer website", "customer website"),
    "web_app": ("operations web app", "operations web app"),
    "mobile_app": ("customer mobile app", "customer mobile app"),
    "ecommerce": ("online store", "online store"),
    "saas": ("subscription platform", "subscription platform"),
    "video": ("video publishing portal", "video publishing portal"),
    "design": ("design workspace", "design workspace"),
    "api": ("partner API", "partner API"),
    "data_platform": ("analytics platform", "analytics platform"),
    "internal_tool": ("internal operations dashboard", "internal operations dashboard"),
    "marketplace": ("seller marketplace", "seller marketplace"),
    "other": ("client service portal", "client service portal"),
}

# Intent -> primary category assignment. Three intent families represent each
# of the twelve requirement categories, giving a balanced 60 source groups/category.
PRIMARY_CATEGORY = {
    "add_or_change_feature": "ui_ux_requirements",
    "design_ui_or_interaction": "ui_ux_requirements",
    "manage_content_or_media": "ui_ux_requirements",
    "automate_workflow": "functional_requirements",
    "configure_notifications": "functional_requirements",
    "configure_payment_or_checkout": "functional_requirements",
    "improve_accessibility": "non_functional_requirements",
    "define_acceptance_criteria": "non_functional_requirements",
    "define_compliance_or_audit": "non_functional_requirements",
    "define_api_or_webhook": "technical_requirements",
    "specify_technology_or_platform": "technical_requirements",
    "configure_deployment_or_infrastructure": "technical_requirements",
    "define_business_goal": "business_requirements",
    "define_business_rule": "contradictions_conflicts",
    "define_budget_or_pricing": "business_requirements",
    "define_schedule_or_deadline": "business_requirements",
    "define_authentication_or_authorization": "security_privacy",
    "protect_security": "security_privacy",
    "protect_privacy_or_data": "security_privacy",
    "clarify_requirement": "ambiguous_requirements",
    "specify_conditional_behavior": "ambiguous_requirements",
    "compare_or_evaluate_options": "ambiguous_requirements",
    "express_dependency": "missing_information_dependencies",
    "define_approval_or_escalation": "missing_information_dependencies",
    "integrate_external_service": "missing_information_dependencies",
    "resolve_requirement_conflict": "contradictions_conflicts",
    "handle_errors_or_exceptions": "contradictions_conflicts",
    "state_exclusion": "negation_conditions_constraints",
    "remove_or_disable_feature": "negation_conditions_constraints",
    "define_scope_or_constraint": "negation_conditions_constraints",
    "specify_performance": "performance_scalability_reliability",
    "specify_scalability_or_availability": "performance_scalability_reliability",
    "define_reliability_or_recovery": "performance_scalability_reliability",
    "manage_data_or_storage": "data_integration_workflows",
    "import_or_export_data": "data_integration_workflows",
    "define_reporting_or_analytics": "data_integration_workflows",
}

# Each config is deliberately hand-authored: paired English/Hinglish action forms,
# representative objects, and domain/project context. Four action phrasings per task
# are not required because templates, objects, contexts, constraints and registers vary.
CONFIG = {
"add_or_change_feature": {
 "en":["add {obj} to the customer journey","introduce {obj} in the main experience","make {obj} available to signed-in users"],
 "hi":["customer journey mein {obj} add karna","main experience mein {obj} introduce karna","signed-in users ke liye {obj} available karna"],
 "objects":["a saved-search option","a delivery-preference control","a guided onboarding step","a bulk-action menu","a product comparison panel","a customer feedback form","a self-service help panel","a status-filter control"],
 "domains":["ui_ux","content","commerce","workflow"], "projects":["website","web_app","mobile_app","ecommerce","marketplace","saas"]},
"remove_or_disable_feature": {
 "en":["disable {obj}","remove {obj} from the first release","turn off {obj} for standard users"],
 "hi":["{obj} disable karna","first release se {obj} remove karna","standard users ke liye {obj} off karna"],
 "objects":["guest checkout","public profile visibility","automatic account deletion","the legacy sign-in option","cash-on-delivery selection","unused dashboard widgets","anonymous file sharing","the old coupon rule"],
 "domains":["commerce","authentication","workflow"], "projects":["website","web_app","mobile_app","ecommerce","marketplace"]},
"clarify_requirement": {
 "en":["clarify the expected behavior of {obj}","confirm the exact rule for {obj}","specify who is responsible for {obj}"],
 "hi":["{obj} ka expected behavior clear karna","{obj} ka exact rule confirm karna","{obj} ke liye responsibility kiski hai ye specify karna"],
 "objects":["a completed order","an inactive account","a failed refund","an approved document","a cancelled booking","a pending invitation","a returned item","a delayed notification"],
 "domains":["workflow","commerce","booking","communication","other"], "projects":["website","web_app","mobile_app","ecommerce","saas","marketplace","internal_tool"]},
"define_acceptance_criteria": {
 "en":["set measurable acceptance criteria for {obj}","define a clear completion condition for {obj}","specify how the team will verify {obj}"],
 "hi":["{obj} ke liye measurable acceptance criteria define karna","{obj} ke liye clear completion condition set karna","team {obj} ko kaise verify karegi ye specify karna"],
 "objects":["the onboarding flow","the checkout redesign","the reporting dashboard","the account-recovery process","the API integration","the accessibility update","the deployment workflow","the search experience"],
 "domains":["workflow","performance","ui_ux","integrations","deployment"], "projects":["website","web_app","mobile_app","saas","api","internal_tool"]},
"define_business_goal": {
 "en":["set a measurable business goal for {obj}","define the outcome expected from {obj}","state the business result that {obj} should deliver"],
 "hi":["{obj} ke liye measurable business goal set karna","{obj} se expected business outcome define karna","{obj} se kaunsa business result chahiye ye clear karna"],
 "objects":["the customer portal","the seller onboarding flow","the subscription checkout","the support workspace","the lead-management process","the loyalty programme","the booking journey","the content platform"],
 "domains":["commerce","crm","booking","analytics","workflow"], "projects":["saas","ecommerce","marketplace","internal_tool","website","mobile_app"]},
"define_business_rule": {
 "en":["replace conflicting operating rules for {obj} with one policy","define one source of truth for the rules governing {obj}","reconcile the competing business rules for {obj}"],
 "hi":["{obj} ke conflicting operating rules ko ek policy mein resolve karna","{obj} ke rules ke liye ek source of truth define karna","{obj} ke competing business rules ko reconcile karna"],
 "objects":["refund eligibility","seller commission","order cancellation","subscription renewal","discount approval","booking changes","customer verification","payout release"],
 "domains":["commerce","payments","booking","workflow","other"], "projects":["ecommerce","marketplace","saas","internal_tool","web_app"]},
"define_budget_or_pricing": {
 "en":["set a budget cap for {obj}","define transparent pricing for {obj}","specify the billing model and price limits for {obj}"],
 "hi":["{obj} ke liye budget cap set karna","{obj} ki transparent pricing define karna","{obj} ka billing model aur price limit specify karna"],
 "objects":["the initial release","monthly subscriptions","seller commissions","transaction processing","cloud hosting","premium support","video storage","third-party integrations"],
 "domains":["commerce","payments","analytics","deployment"], "projects":["saas","ecommerce","marketplace","video","data_platform","website"]},
"define_schedule_or_deadline": {
 "en":["confirm the delivery deadline for {obj}","set a realistic rollout schedule for {obj}","specify the review dates and milestone plan for {obj}"],
 "hi":["{obj} ki delivery deadline confirm karna","{obj} ka realistic rollout schedule set karna","{obj} ke review dates aur milestone plan specify karna"],
 "objects":["the mobile release","the API migration","the checkout update","the content handover","the security review","the pilot launch","the data import","the client approval"],
 "domains":["workflow","deployment","booking","other"], "projects":["website","web_app","mobile_app","saas","api","internal_tool"]},
"define_scope_or_constraint": {
 "en":["limit the scope of {obj}","define what is included and excluded in {obj}","set a boundary that prevents {obj} from expanding beyond the agreed release"],
 "hi":["{obj} ka scope limit karna","{obj} mein kya included aur excluded hai ye define karna","{obj} ko agreed release se bahar expand hone se rokne ke liye boundary set karna"],
 "objects":["the first release","the admin dashboard","the payment workflow","the reporting module","the customer portal","the integration layer","the mobile experience","the migration project"],
 "domains":["workflow","deployment","commerce","other"], "projects":["web_app","saas","internal_tool","api","ecommerce","mobile_app"]},
"state_exclusion": {
 "en":["exclude {obj} from the first release","keep {obj} outside the approved scope","explicitly prohibit {obj} in the workflow"],
 "hi":["first release se {obj} exclude karna","{obj} ko approved scope ke bahar rakhna","workflow mein {obj} ko clearly prohibit karna"],
 "objects":["third-party tracking scripts","public access to private records","automatic wallet transfers","unverified file uploads","cash-on-delivery for restricted items","shared administrator passwords","silent data collection","unapproved external plugins"],
 "domains":["security","privacy","commerce","workflow"], "projects":["website","web_app","mobile_app","ecommerce","saas","api"]},
"specify_conditional_behavior": {
 "en":["define what happens to {obj} when the stated condition is met","specify the fallback behavior for {obj} if the primary step fails","make the rule for {obj} conditional on verified status"],
 "hi":["condition true hone par {obj} ke saath kya hoga ye define karna","primary step fail hone par {obj} ka fallback behavior specify karna","{obj} ka rule verified status par conditional rakhna"],
 "objects":["a pending payment","an expired session","a cancelled booking","a failed upload","a delayed webhook","a low-stock item","an unverified account","a rejected approval"],
 "domains":["workflow","payments","booking","integrations","authentication"], "projects":["web_app","mobile_app","ecommerce","marketplace","api","saas"]},
"design_ui_or_interaction": {
 "en":["redesign {obj} for a clearer user journey","simplify the interaction in {obj}","rework the layout and navigation of {obj}"],
 "hi":["clear user journey ke liye {obj} redesign karna","{obj} ka interaction simple banana","{obj} ka layout aur navigation rework karna"],
 "objects":["the checkout screen","the account settings page","the dashboard navigation","the booking form","the product detail page","the mobile menu","the search-results layout","the profile editor"],
 "domains":["ui_ux","content","commerce","booking"], "projects":["website","web_app","mobile_app","ecommerce","design","marketplace"]},
"improve_accessibility": {
 "en":["make {obj} usable with keyboard-only navigation","improve contrast and screen-reader support in {obj}","add accessible labels and focus states to {obj}"],
 "hi":["{obj} ko keyboard-only navigation ke saath usable banana","{obj} mein contrast aur screen-reader support improve karna","{obj} mein accessible labels aur focus states add karna"],
 "objects":["the customer registration form","the main navigation","the payment dialog","the data table","the video controls","the error messages","the mobile menu","the account settings page"],
 "domains":["ui_ux","content","media"], "projects":["website","web_app","mobile_app","video","design"]},
"manage_content_or_media": {
 "en":["allow editors to organise and publish {obj}","add version history for {obj}","let authorised staff review and update {obj}"],
 "hi":["editors ko {obj} organise aur publish karne dena","{obj} ke liye version history add karna","authorised staff ko {obj} review aur update karne dena"],
 "objects":["product descriptions","help articles","campaign images","training videos","landing-page sections","seller announcements","support templates","uploaded documents"],
 "domains":["content","media","crm"], "projects":["website","video","saas","marketplace","design","internal_tool"]},
"define_authentication_or_authorization": {
 "en":["require role-based access for {obj}","add multi-factor verification to {obj}","separate administrator and customer permissions for {obj}"],
 "hi":["{obj} ke liye role-based access require karna","{obj} mein multi-factor verification add karna","{obj} ke administrator aur customer permissions separate karna"],
 "objects":["the administrator console","the partner API","the account recovery flow","the finance dashboard","the staff portal","the customer profile","the deployment controls","the document workspace"],
 "domains":["authentication","security"], "projects":["website","web_app","mobile_app","saas","api","internal_tool"]},
"protect_security": {
 "en":["protect {obj} against unauthorised access","add rate limits and audit controls around {obj}","validate and secure every request reaching {obj}"],
 "hi":["{obj} ko unauthorised access se protect karna","{obj} ke around rate limits aur audit controls add karna","{obj} tak aane wali har request validate aur secure karna"],
 "objects":["the public API","the file-upload endpoint","the administrator session","the payment callback","the password-reset route","the internal dashboard","the webhook receiver","the search service"],
 "domains":["security","authentication","integrations"], "projects":["api","web_app","saas","data_platform","internal_tool"]},
"protect_privacy_or_data": {
 "en":["minimise personal data collected by {obj}","define retention and deletion rules for {obj}","mask sensitive fields before {obj} is stored or exported"],
 "hi":["{obj} se collect hone wala personal data minimise karna","{obj} ke liye retention aur deletion rules define karna","{obj} store ya export hone se pehle sensitive fields mask karna"],
 "objects":["the registration form","customer support records","analytics events","uploaded identity documents","payment metadata","user activity logs","profile information","exported reports"],
 "domains":["privacy","data","security"], "projects":["website","web_app","mobile_app","saas","data_platform","internal_tool"]},
"integrate_external_service": {
 "en":["connect {obj} to the approved external provider","integrate {obj} with the partner service using a documented contract","verify the provider credentials before enabling {obj}"],
 "hi":["{obj} ko approved external provider se connect karna","documented contract ke through {obj} ko partner service se integrate karna","{obj} enable karne se pehle provider credentials verify karna"],
 "objects":["the shipping-rate lookup","the tax calculation service","the identity-verification flow","the payment gateway","the CRM contact sync","the messaging provider","the map lookup","the accounting export"],
 "domains":["integrations","payments","data","communication"], "projects":["api","saas","marketplace","ecommerce","data_platform","web_app"]},
"define_api_or_webhook": {
 "en":["expose a documented API for {obj}","send a signed webhook whenever {obj} changes","define versioned request and response contracts for {obj}"],
 "hi":["{obj} ke liye documented API expose karna","{obj} change hone par signed webhook bhejna","{obj} ke versioned request aur response contracts define karna"],
 "objects":["order status updates","customer profile changes","inventory adjustments","payment confirmations","booking events","report exports","account provisioning","document approvals"],
 "domains":["integrations","data","workflow"], "projects":["api","web_app","saas","marketplace","data_platform"]},
"manage_data_or_storage": {
 "en":["store {obj} with a versioned schema","synchronise {obj} across the approved services","define retention and indexing rules for {obj}"],
 "hi":["{obj} ko versioned schema ke saath store karna","{obj} ko approved services ke beech synchronise karna","{obj} ke retention aur indexing rules define karna"],
 "objects":["customer records","inventory changes","transaction events","support attachments","product catalogues","audit events","subscription history","analytics snapshots"],
 "domains":["data","analytics","integrations"], "projects":["data_platform","internal_tool","saas","ecommerce","api"]},
"import_or_export_data": {
 "en":["export {obj} with validated CSV columns","import {obj} while preserving existing identifiers","provide a controlled download for {obj}"],
 "hi":["validated CSV columns ke saath {obj} export karna","existing identifiers preserve karte hue {obj} import karna","{obj} ke liye controlled download dena"],
 "objects":["monthly transaction records","product catalogue updates","customer contact lists","booking history","inventory snapshots","support tickets","analytics summaries","supplier records"],
 "domains":["data","analytics","commerce"], "projects":["data_platform","internal_tool","ecommerce","saas","marketplace"]},
"automate_workflow": {
 "en":["automate {obj} after the required trigger occurs","run {obj} without manual hand-offs","create a repeatable workflow for {obj}"],
 "hi":["required trigger ke baad {obj} automate karna","manual hand-off ke bina {obj} run karna","{obj} ke liye repeatable workflow banana"],
 "objects":["the invoice approval","the order fulfilment step","the lead assignment process","the daily reconciliation","the account review","the stock-reorder check","the onboarding checklist","the report delivery"],
 "domains":["workflow","crm","commerce","analytics"], "projects":["internal_tool","saas","marketplace","ecommerce","web_app"]},
"configure_notifications": {
 "en":["send a notification when {obj} changes","configure reminders for {obj}","route alerts about {obj} to the responsible team"],
 "hi":["{obj} change hone par notification bhejna","{obj} ke liye reminders configure karna","{obj} ke alerts responsible team tak route karna"],
 "objects":["a booking status","a payment failure","an overdue approval","a stock threshold","a new support ticket","a document review","a subscription renewal","a failed integration"],
 "domains":["communication","workflow"], "projects":["mobile_app","web_app","saas","marketplace","ecommerce"]},
"define_approval_or_escalation": {
 "en":["require reviewer approval before {obj}","escalate {obj} to the named owner when the deadline passes","record who approved {obj} and when"],
 "hi":["{obj} se pehle reviewer approval require karna","deadline pass hone par {obj} ko named owner tak escalate karna","{obj} ko kisne aur kab approve kiya ye record karna"],
 "objects":["a supplier payout","a refund above the configured limit","a production deployment","a high-value order","a policy change","a new administrator account","a data export","a customer complaint closure"],
 "domains":["workflow","crm","payments"], "projects":["internal_tool","saas","marketplace","ecommerce","web_app"]},
"configure_payment_or_checkout": {
 "en":["validate payment details before {obj}","support a traceable refund flow for {obj}","apply the approved payment rules to {obj}"],
 "hi":["{obj} se pehle payment details validate karna","{obj} ke liye traceable refund flow support karna","{obj} par approved payment rules apply karna"],
 "objects":["the customer checkout","a subscription renewal","a marketplace order","a partial refund","a failed payment retry","a seller payout","a discount redemption","a saved payment method"],
 "domains":["payments","commerce"], "projects":["ecommerce","marketplace","mobile_app","saas","web_app"]},
"define_reporting_or_analytics": {
 "en":["generate a report for {obj}","track the key events associated with {obj}","provide a dashboard showing trends in {obj}"],
 "hi":["{obj} ke liye report generate karna","{obj} se related key events track karna","{obj} ke trends dikhane wala dashboard dena"],
 "objects":["checkout conversion","support response times","seller fulfilment","subscription churn","inventory movement","API failures","content engagement","booking cancellations"],
 "domains":["analytics","data","crm"], "projects":["data_platform","internal_tool","saas","ecommerce","marketplace"]},
"specify_performance": {
 "en":["keep {obj} response time below the agreed threshold","set a measurable latency target for {obj}","ensure {obj} completes within the stated time budget"],
 "hi":["{obj} ka response time agreed threshold se neeche rakhna","{obj} ke liye measurable latency target set karna","{obj} ko stated time budget ke andar complete karna"],
 "objects":["the search endpoint","the checkout page","the analytics query","the mobile dashboard","the product listing","the report export","the login request","the partner API"],
 "domains":["performance"], "projects":["website","web_app","mobile_app","api","saas","data_platform"]},
"specify_scalability_or_availability": {
 "en":["support {obj} during the forecast peak traffic","keep {obj} available during planned load spikes","define the capacity target for {obj}"],
 "hi":["forecast peak traffic ke dauran {obj} support karna","planned load spikes ke waqt {obj} available rakhna","{obj} ke liye capacity target define karna"],
 "objects":["the public API","the order-processing service","the seller dashboard","the media upload service","the search index","the booking workflow","the notification worker","the subscription platform"],
 "domains":["performance","deployment"], "projects":["api","saas","marketplace","ecommerce","data_platform","web_app"]},
"define_reliability_or_recovery": {
 "en":["back up {obj} and test the restore procedure","define recovery objectives for {obj}","keep {obj} usable when one dependency becomes unavailable"],
 "hi":["{obj} ka backup lena aur restore procedure test karna","{obj} ke recovery objectives define karna","ek dependency unavailable hone par bhi {obj} usable rakhna"],
 "objects":["the transaction database","the customer document store","the reporting pipeline","the order service","the identity service","the media library","the audit log","the booking records"],
 "domains":["performance","deployment","data"], "projects":["data_platform","saas","api","internal_tool","ecommerce"]},
"specify_technology_or_platform": {
 "en":["standardise the approved technology for {obj}","use the selected framework for {obj}","document the runtime and platform requirements for {obj}"],
 "hi":["{obj} ke liye approved technology standardise karna","{obj} ke liye selected framework use karna","{obj} ke runtime aur platform requirements document karna"],
 "objects":["the backend service","the mobile client","the analytics worker","the API gateway","the data-processing job","the admin interface","the authentication module","the deployment toolchain"],
 "domains":["deployment","integrations","data"], "projects":["api","web_app","mobile_app","data_platform","internal_tool","saas"]},
"configure_deployment_or_infrastructure": {
 "en":["deploy {obj} in a separate staging environment","configure an automated release path for {obj}","separate production secrets from the configuration used by {obj}"],
 "hi":["{obj} ko separate staging environment mein deploy karna","{obj} ke liye automated release path configure karna","production secrets ko {obj} ki normal configuration se separate rakhna"],
 "objects":["the API service","the reporting worker","the web application","the background queue","the database migration","the media processor","the authentication service","the scheduled job"],
 "domains":["deployment","performance"], "projects":["api","web_app","saas","data_platform","internal_tool"]},
"define_compliance_or_audit": {
 "en":["record an auditable history for {obj}","apply the required retention controls to {obj}","make {obj} verifiable against the agreed compliance checklist"],
 "hi":["{obj} ka auditable history record karna","{obj} par required retention controls apply karna","{obj} ko agreed compliance checklist ke against verifiable banana"],
 "objects":["administrator actions","customer consent changes","financial adjustments","data exports","access reviews","document approvals","retention events","production releases"],
 "domains":["security","privacy","data"], "projects":["saas","internal_tool","data_platform","ecommerce","web_app"]},
"handle_errors_or_exceptions": {
 "en":["define one consistent fallback for {obj}","handle the conflicting failure states in {obj}","prevent a retry in {obj} from applying the same change twice"],
 "hi":["{obj} ke liye ek consistent fallback define karna","{obj} ke conflicting failure states handle karna","{obj} mein retry se same change do baar apply hone se rokna"],
 "objects":["a payment timeout","a duplicate webhook","a partially completed import","a failed booking confirmation","a stale inventory update","a cancelled background job","a rejected approval","a database connection failure"],
 "domains":["workflow","integrations","payments","data"], "projects":["api","web_app","saas","ecommerce","data_platform","internal_tool"]},
"express_dependency": {
 "en":["identify the prerequisite needed before {obj}","record the external dependency blocking {obj}","wait for the required input before starting {obj}"],
 "hi":["{obj} se pehle required prerequisite identify karna","{obj} ko block karne wali external dependency record karna","{obj} start karne se pehle required input ka wait karna"],
 "objects":["the production deployment","the payment integration","the data migration","the legal review","the client content handover","the identity-provider setup","the final acceptance test","the reporting release"],
 "domains":["workflow","deployment","integrations"], "projects":["api","saas","web_app","internal_tool","data_platform"]},
"resolve_requirement_conflict": {
 "en":["resolve the conflict between the requirements for {obj}","choose one authoritative rule when {obj} has competing instructions","document which requirement takes precedence for {obj}"],
 "hi":["{obj} ke requirements ke beech conflict resolve karna","{obj} ke competing instructions mein ek authoritative rule choose karna","{obj} ke liye kaunsi requirement precedence legi ye document karna"],
 "objects":["refund timing","account visibility","order cancellation","data retention","administrator access","booking changes","payment retries","release approval"],
 "domains":["workflow","commerce","privacy","authentication"], "projects":["saas","marketplace","ecommerce","internal_tool","web_app"]},
"compare_or_evaluate_options": {
 "en":["compare the available options for {obj}","evaluate the trade-offs between approaches to {obj}","clarify which option best satisfies the constraints for {obj}"],
 "hi":["{obj} ke available options compare karna","{obj} ke approaches ke trade-offs evaluate karna","{obj} ke constraints ko kaunsa option best satisfy karta hai ye clear karna"],
 "objects":["the navigation redesign","the hosting setup","the payment provider","the search approach","the data storage format","the onboarding flow","the reporting tool","the authentication method"],
 "domains":["other","ui_ux","deployment","payments","data"], "projects":["website","web_app","mobile_app","saas","design","api","internal_tool"]},
}

CATEGORY_REQUIREMENT_TYPE = {
 "functional_requirements":"functional", "non_functional_requirements":"non_functional",
 "technical_requirements":"technical", "business_requirements":"business",
 "ui_ux_requirements":"ui_ux", "security_privacy":"security_privacy",
 "ambiguous_requirements":"unknown", "missing_information_dependencies":"unknown",
 "contradictions_conflicts":"unknown", "negation_conditions_constraints":"functional",
 "performance_scalability_reliability":"non_functional", "data_integration_workflows":"data_integration",
}

GOALS = {
 "english":[
  "This should let users complete the task without manual follow-up.",
  "The team needs a traceable result at every step.",
  "The same rule should apply across web and mobile clients.",
  "Customers should receive clear feedback when the state changes.",
  "Operations should be able to investigate the result later.",
  "The implementation must remain understandable to the support team.",
  "The outcome should be verifiable during acceptance testing.",
  "Existing customers should not lose their current workflow.",
 ],
 "hinglish":[
  "Isse users bina manual follow-up ke task complete kar sakein.",
  "Team ko har step par traceable result chahiye.",
  "Same rule web aur mobile clients dono par apply hona chahiye.",
  "State change hone par customers ko clear feedback milna chahiye.",
  "Operations team baad mein result investigate kar sake.",
  "Implementation support team ke liye understandable rehni chahiye.",
  "Acceptance testing ke dauran outcome verify ho paana chahiye.",
  "Existing customers ka current workflow break nahi hona chahiye.",
 ],
}
CONSTRAINTS = {
 "english":[
  "Keep the current API contract stable.",
  "Do not expose personal information in logs.",
  "Avoid adding another paid dependency.",
  "Preserve an audit record for administrators.",
  "Keep the behavior compatible with older devices.",
  "Do not change unrelated user journeys.",
  "Retain existing identifiers during the change.",
  "Make the failure state visible instead of silently ignoring it.",
 ],
 "hinglish":[
  "Current API contract stable rehna chahiye.",
  "Logs mein personal information expose nahi honi chahiye.",
  "Ek aur paid dependency add nahi karni.",
  "Administrators ke liye audit record preserve karna.",
  "Older devices ke saath behavior compatible rehna chahiye.",
  "Unrelated user journeys change nahi honi chahiye.",
  "Change ke dauran existing identifiers preserve karna.",
  "Failure state visible honi chahiye, silently ignore nahi karna.",
 ],
}
MODALITY_MARKERS = {
 "english": {
  "mandatory":["This is required for the first release.","Treat this as a release blocker.","It must be included before launch."],
  "optional":["This is optional for the first release.","It can be deferred if the schedule is tight.","Treat this as a nice-to-have."],
  "desired":["Ideally, include this when practical.","This is preferred but not blocking.","It would be beneficial to include this."],
 },
 "hinglish": {
  "mandatory":["Ye first release ke liye zaroori hai.","Launch se pehle isko include karna hi hai.","Is requirement ko release blocker treat karo."],
  "optional":["Ye first release ke liye optional hai.","Schedule tight ho toh isko baad mein defer kar sakte hain.","Isko nice-to-have treat karna."],
  "desired":["Possible ho toh isko include karna achha rahega.","Ye preferred hai, lekin blocker nahi.","Isko include karna beneficial rahega."],
 },
}

PATTERNS = {
 "english":[
  "For {project}, please {action}. {detail}",
  "We need to {action} for {project}. {detail}",
  "The brief for {project} requires us to {action}. {detail}",
  "Before the next release, {action} for {project}. {detail}",
  "A key requirement for {project} is to {action}. {detail}",
  "The client has requested that we {action} for {project}. {detail}",
  "Please add this to the scope of {project}: {action}. {detail}",
  "For the planned rollout of {project}, the team should {action}. {detail}",
  "We cannot close the brief for {project} until we {action}. {detail}",
  "The implementation plan for {project} includes this change: {action}. {detail}",
  "In the first milestone for {project}, {action}. {detail}",
  "Could the team {action} in {project}? {detail}",
  "The product owner wants us to {action} for {project}. {detail}",
  "Keep this requirement in the {project} backlog: {action}. {detail}",
  "As part of the next iteration, {action} for {project}. {detail}",
  "The requested outcome for {project} is to {action}. {detail}",
  "For {project}, the team must {action}. {detail}",
  "One important change in {project} is to {action}. {detail}",
  "Please make sure the next build can {action} in {project}. {detail}",
  "The brief is not complete until we {action} for {project}. {detail}",
 ],
 "hinglish":[
  "{project} ke liye {action_hi}. {detail_hi}",
  "Humein {project} mein {action_hi}. {detail_hi}",
  "{project} ke brief ke mutabik {action_hi}. {detail_hi}",
  "Next release se pehle {project} mein {action_hi}. {detail_hi}",
  "Project owner ki requirement hai: {project} mein {action_hi}. {detail_hi}",
  "Client ne kaha hai ki {project} mein {action_hi}. {detail_hi}",
  "Is task ko {project} ke scope mein rakho: {action_hi}. {detail_hi}",
  "Planned rollout ke liye {project} mein {action_hi}. {detail_hi}",
  "Brief tab tak close nahi hoga jab tak {project} mein {action_hi}. {detail_hi}",
  "Implementation plan mein {project} ke liye ye change hai: {action_hi}. {detail_hi}",
  "First milestone mein {project} ke andar {action_hi}. {detail_hi}",
  "Is requirement ke liye {project} mein {action_hi}. {detail_hi}",
  "Product owner chahta hai ki {project} mein {action_hi}. {detail_hi}",
  "Next iteration ke backlog mein ye item add karo: {project} mein {action_hi}. {detail_hi}",
  "Is change ke liye {project} mein {action_hi}. {detail_hi}",
  "{project} ke liye expected outcome hai: {action_hi}. {detail_hi}",
  "{project} mein team ko {action_hi}. {detail_hi}",
  "Ek important change hai: {project} mein {action_hi}. {detail_hi}",
  "Please ensure karo ki next build mein {project} par {action_hi}. {detail_hi}",
  "Brief tabhi complete hoga jab {project} mein {action_hi}. {detail_hi}",
 ],
}

NEGATIVE_INTENTS = {"remove_or_disable_feature", "state_exclusion"}
NEUTRAL_INTENTS = {"clarify_requirement", "define_business_rule", "define_acceptance_criteria", "define_schedule_or_deadline", "resolve_requirement_conflict", "compare_or_evaluate_options"}
AMBIGUOUS_INTENTS = {"clarify_requirement", "compare_or_evaluate_options"}
DEPENDENCY_INTENTS = {"express_dependency", "define_approval_or_escalation", "integrate_external_service"}
CONTRADICTION_INTENTS = {"resolve_requirement_conflict", "define_business_rule", "handle_errors_or_exceptions"}


def allocate_language_counts(total: int, n_groups: int, rng: random.Random) -> list[int]:
    base, remainder = divmod(total, n_groups)
    counts = [base] * n_groups
    picks = list(range(n_groups))
    rng.shuffle(picks)
    for i in picks[:remainder]:
        counts[i] += 1
    return counts


def build_text(intent: str, cfg: dict, language: str, pattern_ix: int, style_ix: int,
               row_ix: int, rng: random.Random) -> tuple[str, str, str, str, str, str, str]:
    action_ix = rng.randrange(len(cfg["en"]))
    obj = rng.choice(cfg["objects"])
    action_en = cfg["en"][action_ix].format(obj=obj)
    obj_hi = re.sub(r"^(?:the|a|an)\s+", "", obj, flags=re.IGNORECASE)
    action_hi = cfg["hi"][action_ix].format(obj=obj_hi)
    project_domain = rng.choice(cfg["projects"])
    project = PROJECTS[project_domain][0 if language == "english" else 1]
    goal = rng.choice(GOALS[language])
    constraint = rng.choice(CONSTRAINTS[language])
    modality = ("mandatory", "optional", "desired")[(row_ix + pattern_ix + style_ix) % 3]
    modality_marker = rng.choice(MODALITY_MARKERS[language][modality])
    detail = goal if (row_ix + style_ix) % 2 == 0 else constraint
    template_ix = pattern_ix * 4 + style_ix
    if language == "english":
        template = PATTERNS[language][template_ix]
        text = template.format(project=project, action=action_en, detail=detail)
        evidence_text = action_en
        detail_text = detail
    else:
        template = PATTERNS[language][template_ix]
        text = template.format(project=project, action_hi=action_hi + " hai", detail_hi=detail)
        evidence_text = action_hi + " hai"
        detail_text = detail
    text = re.sub(r"\s+", " ", text + " " + modality_marker).strip()
    return text, evidence_text, project, project_domain, obj, detail_text, modality


def make_annotation(intent: str, category: str, text: str, evidence_text: str,
                    project: str, project_domain: str, obj: str, language: str,
                    detail_text: str, modality: str, group_id: str,
                    record_id: int, domain: str) -> dict:
    start = text.find(evidence_text)
    if start < 0:
        raise ValueError(f"evidence action not found for {intent}: {evidence_text}")
    evidence = [{"text": evidence_text, "start": start, "end": start + len(evidence_text)}]

    is_ambiguous = intent in AMBIGUOUS_INTENTS
    has_dependency = intent in DEPENDENCY_INTENTS
    has_contradiction = intent in CONTRADICTION_INTENTS
    conditions = (
        ["a stated condition is met"] if language == "english" else ["condition true hoti hai"]
    ) if intent == "specify_conditional_behavior" else []
    constraints = [detail_text] if detail_text in CONSTRAINTS[language] else []
    missing = []
    if intent == "clarify_requirement":
        missing = ["The exact expected behavior needs confirmation."] if language == "english" else ["Exact expected behavior confirm karna baaki hai."]
    elif intent == "express_dependency":
        missing = ["The prerequisite or external input is not yet available."] if language == "english" else ["Prerequisite ya external input abhi available nahi hai."]
    elif intent == "define_schedule_or_deadline":
        missing = ["The final delivery date needs confirmation."] if language == "english" else ["Final delivery date confirm karni baaki hai."]
    elif intent == "integrate_external_service":
        missing = ["Provider access details must be supplied."] if language == "english" else ["Provider access details milna zaroori hai."]

    depends_on = []
    if has_dependency:
        depends_on = ["provider_credentials_or_owner_approval"]
    conflicts = ["requirement_a", "requirement_b"] if has_contradiction else []
    polarity = "negative" if intent in NEGATIVE_INTENTS else ("neutral" if intent in NEUTRAL_INTENTS else "positive")
    req_type = CATEGORY_REQUIREMENT_TYPE[category]

    return {
        "id": f"BR-OFF-{record_id:06d}",
        "text": text,
        "language": language,
        "domain": domain,
        "project_domain": project_domain,
        "primary_category": category,
        "intent_labels": [intent],
        "requirement_categories": [category],
        "requirement_type": req_type,
        "polarity": polarity,
        "modality": modality,
        "conditions": conditions,
        "constraints": constraints,
        "entities": [project, obj],
        "ambiguity": {
            "is_ambiguous": is_ambiguous,
            "type": ["underspecified_behavior"] if is_ambiguous else [],
            "reason": "The client requests clarification or comparison." if is_ambiguous and language == "english" else ("Client clarification ya comparison maang raha hai." if is_ambiguous else ""),
        },
        "dependency": {"has_dependency": has_dependency, "depends_on": depends_on},
        "contradiction": {"has_contradiction": has_contradiction, "conflicting_requirement_ids": conflicts},
        "missing_information": missing,
        "evidence": evidence,
        "source_group_id": group_id,
        "variation_type": "offline_compositional_template",
        "provenance": "synthetic",
        "annotation_status": "candidate",
    }


def split_grouped(rows: list[dict], seed: int = 42) -> dict[str, list[dict]]:
    """Split complete template families within each intent, preserving groups."""
    grouped: dict[str, list[dict]] = defaultdict(list)
    group_intent: dict[str, str] = {}
    for row in rows:
        group = row["source_group_id"]
        intents = row.get("intent_labels", [])
        if len(intents) != 1:
            raise ValueError(f"Each template family must have exactly one intent: {group}")
        grouped[group].append(row)
        group_intent[group] = intents[0]
    by_intent: dict[str, list[str]] = defaultdict(list)
    for group, intent in group_intent.items():
        by_intent[intent].append(group)
    rng = random.Random(seed)
    out = {"train": [], "validation": [], "test": []}
    for intent in sorted(by_intent):
        groups = by_intent[intent]
        rng.shuffle(groups)
        n = len(groups)
        if n != 20:
            raise ValueError(f"Expected 20 source groups for {intent}, found {n}")
        n_train, n_val = 14, 3
        for split, subset in (
            ("train", groups[:n_train]),
            ("validation", groups[n_train:n_train+n_val]),
            ("test", groups[n_train+n_val:]),
        ):
            for group in subset:
                for row in grouped[group]:
                    row_copy = dict(row)
                    row_copy["split"] = split
                    out[split].append(row_copy)
    for split in out:
        out[split].sort(key=lambda r: r["id"])
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", type=int, default=TARGET)
    parser.add_argument("--output", default="data/offline_candidates_v1.jsonl")
    parser.add_argument("--splits-dir", default="splits")
    args = parser.parse_args()
    if args.target != TARGET:
        raise SystemExit(f"This checked-in balanced allocation is designed for exactly {TARGET} records.")
    if set(CONFIG) != set(PRIMARY_CATEGORY):
        raise SystemExit("Intent configuration and primary category mapping do not match.")
    if len(CONFIG) != 36:
        raise SystemExit(f"Expected 36 intent labels, found {len(CONFIG)}")

    rng = random.Random(SEED)
    sorted_intents = sorted(CONFIG)
    label_targets = {intent: (556 if ix < 20 else 555) for ix, intent in enumerate(sorted_intents)}
    odd_intents = [intent for intent in sorted_intents if label_targets[intent] == 555]
    en_extra = set(odd_intents[:8])
    language_targets = {}
    for intent in sorted_intents:
        total = label_targets[intent]
        if total == 556:
            language_targets[intent] = {"english": 278, "hinglish": 278}
        elif intent in en_extra:
            language_targets[intent] = {"english": 278, "hinglish": 277}
        else:
            language_targets[intent] = {"english": 277, "hinglish": 278}

    rows: list[dict] = []
    seen_texts = set()
    record_id = 1
    group_counts = Counter()
    category_counts = Counter()
    language_counts = Counter()
    intent_counts = Counter()
    group_language_counts: dict[str, Counter] = defaultdict(Counter)

    for intent in sorted_intents:
        cfg = CONFIG[intent]
        cat = PRIMARY_CATEGORY[intent]
        # Allocate each language quota over 20 isolated template-family groups.
        en_alloc = allocate_language_counts(language_targets[intent]["english"], 20, rng)
        hi_alloc = allocate_language_counts(language_targets[intent]["hinglish"], 20, rng)
        family_ix = 0
        for pattern_ix in range(5):
            for style_ix in range(4):
                group_id = f"BRV1-{intent}-{pattern_ix}-{style_ix}"
                target_by_lang = {"english": en_alloc[family_ix], "hinglish": hi_alloc[family_ix]}
                family_ix += 1
                group_counts[cat] += 1
                for language in ("english", "hinglish"):
                    for local_ix in range(target_by_lang[language]):
                        accepted = False
                        for attempt in range(200):
                            text, evidence_text, project, project_domain, obj, detail_text, modality = build_text(
                                intent, cfg, language, pattern_ix, style_ix,
                                local_ix + attempt * 7, rng
                            )
                            normalized = re.sub(r"\s+", " ", text.casefold()).strip()
                            if normalized not in seen_texts:
                                seen_texts.add(normalized)
                                accepted = True
                                break
                        if not accepted:
                            raise RuntimeError(f"Could not create unique sample for {intent}/{group_id}/{language}")
                        domain = rng.choice(cfg["domains"])
                        row = make_annotation(
                            intent, cat, text, evidence_text, project, project_domain,
                            obj, language, detail_text, modality, group_id, record_id, domain
                        )
                        rows.append(row)
                        record_id += 1
                        category_counts[cat] += 1
                        language_counts[language] += 1
                        intent_counts[intent] += 1
                        group_language_counts[group_id][language] += 1

    if len(rows) != args.target:
        raise RuntimeError(f"Expected {args.target} records, generated {len(rows)}")
    if len(seen_texts) != len(rows):
        raise RuntimeError("Duplicate normalized text detected")
    if language_counts != Counter({"english": 10000, "hinglish": 10000}):
        raise RuntimeError(f"Language balance mismatch: {language_counts}")

    # All records are candidate synthetic data. No row is marked reviewed/final.
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    splits = split_grouped(rows, seed=42)
    split_dir = Path(args.splits_dir)
    split_dir.mkdir(parents=True, exist_ok=True)
    for split, split_rows in splits.items():
        with (split_dir / f"{split}.jsonl").open("w", encoding="utf-8") as fh:
            for row in split_rows:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    overlaps = set()
    groups_by_split = {
        name: {r["source_group_id"] for r in split_rows}
        for name, split_rows in splits.items()
    }
    overlaps |= groups_by_split["train"] & groups_by_split["validation"]
    overlaps |= groups_by_split["train"] & groups_by_split["test"]
    overlaps |= groups_by_split["validation"] & groups_by_split["test"]
    if overlaps:
        raise RuntimeError(f"Source-group leakage found: {len(overlaps)}")

    report = {
        "status": "created",
        "records": len(rows),
        "unique_texts": len(seen_texts),
        "languages": dict(language_counts),
        "primary_categories": dict(sorted(category_counts.items())),
        "intent_labels": len(intent_counts),
        "intent_min_count": min(intent_counts.values()),
        "intent_max_count": max(intent_counts.values()),
        "groups": sum(group_counts.values()),
        "groups_by_primary_category": dict(sorted(group_counts.items())),
        "splits": {k: len(v) for k, v in splits.items()},
        "source_group_overlaps": len(overlaps),
        "provenance": "synthetic",
        "annotation_status": "candidate",
        "external_api_calls": 0,
        "gemini_api_calls": 0,
        "output": str(out_path),
        "splits_dir": str(split_dir),
    }
    Path("eval/dataset_build_report.json").parent.mkdir(parents=True, exist_ok=True)
    Path("eval/dataset_build_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
