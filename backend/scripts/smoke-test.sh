#!/usr/bin/env bash
set -euo pipefail

API_BASE_URL="${API_BASE_URL:-http://127.0.0.1:8080}"

check_json() {
  local url="$1"
  local label="$2"
  local body
  body="$(curl --fail --silent --show-error --max-time 8 "$url")"
  printf '\n%s\n%s\n' "========== $label ==========" "$body"
}

check_json "$API_BASE_URL/health" "LIVENESS"
check_json "$API_BASE_URL/ready" "READINESS"
check_json "$API_BASE_URL/api/meta" "PROVIDER CONFIGURATION"

printf '\nSmoke checks passed. No Gemini analysis request was sent.\n'
