#!/usr/bin/env python3
"""Create a small independently phrased, hand-authored offline challenge set."""
import json
from pathlib import Path
from build_offline_dataset import PRIMARY_CATEGORY, CONFIG

# One English and one natural Roman-Hinglish message per intent. These are authored
# independently from the large compositional template bank and are not used to train.
MESSAGES = {
"add_or_change_feature": (
"Customers should be able to save a frequently used filter and restore it on their next visit.",
"Users apna frequently used filter save karke next visit par wapas apply kar sakein."),
"remove_or_disable_feature": (
"Anonymous visitors must no longer be allowed to complete an order.",
"Bina account wale visitors ko order complete karne ki permission nahi deni."),
"clarify_requirement": (
"We still need an exact definition of what counts as a completed booking.",
"Booking ko completed kab maana jayega, iska exact meaning abhi clear karna hai."),
"define_acceptance_criteria": (
"Do not sign off the release until every agreed checkout test passes.",
"Jab tak agreed checkout tests pass na hon, release ko sign-off mat karna."),
"define_business_goal": (
"The new portal is expected to reduce support-assisted enquiries during the first quarter.",
"Naye portal ka goal first quarter mein support par aane wali enquiries kam karna hai."),
"define_business_rule": (
"When two refund policies disagree, the approved finance policy must take precedence.",
"Agar do refund policies disagree karti hain, toh approved finance policy ko priority deni hai."),
"define_budget_or_pricing": (
"Keep the recurring cloud bill within the monthly amount approved by finance.",
"Cloud ka recurring bill finance ke approved monthly amount ke andar rakhna."),
"define_schedule_or_deadline": (
"The pilot needs to be ready before the date agreed with the client.",
"Client ke saath jo date agree hui hai, usse pehle pilot ready hona chahiye."),
"define_scope_or_constraint": (
"Phase one covers seller onboarding and order tracking; other modules are out of scope.",
"Phase one mein sirf seller onboarding aur order tracking aayega; baaki modules scope ke bahar hain."),
"state_exclusion": (
"Do not collect a device location unless the user has explicitly opted in.",
"User ki clear permission ke bina device location collect nahi karni."),
"specify_conditional_behavior": (
"If a charge remains pending, keep the order on hold until the provider confirms its state.",
"Agar charge pending rahe, toh provider se status confirm hone tak order hold par rakhna."),
"design_ui_or_interaction": (
"Put the most common actions in a simpler navigation and reduce the number of steps in the form.",
"Common actions ko simple navigation mein rakho aur form ke steps kam karo."),
"improve_accessibility": (
"Every interactive control needs a visible keyboard focus and a meaningful accessible name.",
"Har interactive control par keyboard focus clearly dikhna chahiye aur accessible label meaningful hona chahiye."),
"manage_content_or_media": (
"Editors need to schedule an article, revise it later, and restore an earlier version.",
"Editors article schedule kar sakein, baad mein revise karein aur purana version restore kar sakein."),
"define_authentication_or_authorization": (
"A support agent must not be able to open finance records unless their role grants that access.",
"Support agent finance records tabhi khol sake jab uske role mein uski permission ho."),
"protect_security": (
"Repeated failed sign-ins should be throttled and recorded for security review.",
"Bar-bar failed sign-in attempts ko throttle karke security review ke liye log karna."),
"protect_privacy_or_data": (
"Remove personal details when the approved retention period has expired.",
"Approved retention period khatam hone par personal details delete kar dena."),
"integrate_external_service": (
"Orders should synchronise with the courier partner once its connection credentials are approved.",
"Connection credentials approve hone ke baad orders courier partner ke saath sync hone chahiye."),
"define_api_or_webhook": (
"Partners need a versioned endpoint and an event callback whenever an order changes state.",
"Order ka state change ho toh partners ko versioned endpoint aur event callback milna chahiye."),
"manage_data_or_storage": (
"Store transaction history with stable identifiers so records remain traceable after updates.",
"Transaction history ko stable IDs ke saath store karo taaki updates ke baad bhi records trace ho sakein."),
"import_or_export_data": (
"Operators should download a validated report and upload corrected rows without losing record IDs.",
"Operators validated report download karein aur corrected rows upload karein bina record IDs lose kiye."),
"automate_workflow": (
"Once an order is approved, create the shipment task automatically instead of asking staff to re-enter it.",
"Order approve hote hi shipment task automatic create karo, staff se details dobara mat bharwao."),
"configure_notifications": (
"Notify the assigned reviewer when an approval has been waiting beyond its expected window.",
"Approval expected time se zyada pending rahe toh assigned reviewer ko notify karna."),
"define_approval_or_escalation": (
"A refund above the configured limit requires a supervisor's sign-off before it is released.",
"Configured limit se bada refund release karne se pehle supervisor ka sign-off zaroori hai."),
"configure_payment_or_checkout": (
"Reject a payment attempt when the gateway cannot verify the transaction result.",
"Gateway transaction result verify na kar paye toh payment attempt reject karna."),
"define_reporting_or_analytics": (
"Show weekly completion rates and failure trends together on the operations dashboard.",
"Operations dashboard par weekly completion rate aur failure trends saath mein dikhana."),
"specify_performance": (
"A normal search request should return results in under two seconds.",
"Normal search request ka result do seconds se kam mein aana chahiye."),
"specify_scalability_or_availability": (
"The service must remain reachable during the traffic spike expected for the sale event.",
"Sale event ke expected traffic spike ke time service available rehni chahiye."),
"define_reliability_or_recovery": (
"After an outage, transaction records must be recoverable from a verified backup.",
"Outage ke baad transaction records verified backup se recover ho paane chahiye."),
"specify_technology_or_platform": (
"The backend must use the runtime version supported by the deployment environment.",
"Backend ko wahi runtime version use karna hai jo deployment environment support karta hai."),
"configure_deployment_or_infrastructure": (
"Keep staging and production secrets separate and promote releases through an automated pipeline.",
"Staging aur production secrets separate rakho aur release automated pipeline se promote karo."),
"define_compliance_or_audit": (
"For each sensitive change, retain the identity of the approver and the time of approval.",
"Har sensitive change ke liye approver ki identity aur approval ka time record rakhna."),
"handle_errors_or_exceptions": (
"A duplicated payment callback must not create a second charge or a duplicate order.",
"Duplicate payment callback se second charge ya duplicate order create nahi hona chahiye."),
"express_dependency": (
"The migration cannot begin until the client provides the final field mapping.",
"Client final field mapping de tabhi migration start ho sakti hai."),
"resolve_requirement_conflict": (
"When two sections of the brief disagree, follow the latest requirement approved by the owner.",
"Brief ke do sections disagree karein toh owner ki latest approved requirement follow karna."),
"compare_or_evaluate_options": (
"Compare the storage approaches by recurring cost, maintenance effort, and recovery time.",
"Storage options ko recurring cost, maintenance effort aur recovery time ke basis par compare karo."),
}

out=Path("eval/offline_challenge.jsonl")
out.parent.mkdir(parents=True,exist_ok=True)
rows=[]; n=1
for intent in sorted(MESSAGES):
    en,hi=MESSAGES[intent]
    category=PRIMARY_CATEGORY[intent]
    for language,text in (("english",en),("hinglish",hi)):
        rows.append({
          "id":f"BR-CH-{n:04d}","text":text,"language":language,
          "domain":CONFIG[intent]["domains"][0],"project_domain":CONFIG[intent]["projects"][0],
          "primary_category":category,"requirement_categories":[category],"intent_labels":[intent],
          "source_group_id":f"CHALLENGE-{intent}","provenance":"synthetic_human_authored_challenge",
          "annotation_status":"candidate","split":"challenge"
        }); n+=1
with out.open('w',encoding='utf-8') as f:
    for r in rows:f.write(json.dumps(r,ensure_ascii=False)+'\n')
print(f"Wrote {len(rows)} hand-authored challenge messages: {out}")
