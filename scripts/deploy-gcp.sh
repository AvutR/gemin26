#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo 'Usage: bash scripts/deploy-gcp.sh [PROJECT_ID] [REGION] [--preview] [--shared-queue] [--warm]'
}

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

preview=false
shared_queue=false
min_instances=0
positionals=()
for argument in "$@"; do
  case "$argument" in
    --preview) preview=true ;;
    --shared-queue) shared_queue=true ;;
    --warm) min_instances=1 ;;
    -h|--help) usage; exit 0 ;;
    -*) usage >&2; die "Unknown option: $argument" ;;
    *) positionals+=("$argument") ;;
  esac
done
if (( ${#positionals[@]} > 2 )); then usage >&2; exit 1; fi

command -v gcloud >/dev/null || die 'Open Google Cloud Shell or install the Google Cloud CLI and run gcloud auth login.'
cd "$(dirname "$0")/.."

project=${positionals[0]:-}
region=${positionals[1]:-asia-south1}
service=routenote
account=$(gcloud auth list --filter='status:ACTIVE' --format='value(account)')
[[ -n "$account" ]] || die 'Sign into Cloud Shell or run gcloud auth login first.'

if [[ -z "$project" ]]; then
  configured_project=$(gcloud config get-value project 2>/dev/null)
  [[ "$configured_project" != '(unset)' ]] || configured_project=''
  [[ -t 0 ]] || die 'Pass the billing-enabled project ID as the first argument.'
  read -r -p "Billing-enabled GCP project ID ${configured_project:+[$configured_project] }: " project
  project=${project:-$configured_project}
fi
[[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || die 'Enter a valid Google Cloud project ID.'
[[ "$region" =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || die 'Enter a Google Cloud region such as asia-south1.'

billing=$(gcloud billing projects describe "$project" --format='value(billingEnabled)') ||
  die "Could not check billing for $project. Confirm the project ID and your project permissions."
[[ "$billing" == True || "$billing" == true ]] ||
  die "Link a billing account to $project at https://console.cloud.google.com/billing/linkedaccount?project=$project and rerun."

echo "Preparing RouteNote in $project ($region) as $account."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com aiplatform.googleapis.com firestore.googleapis.com \
  iam.googleapis.com --project "$project" --quiet

database_type=$(gcloud firestore databases list --project "$project" \
  --filter="name='projects/$project/databases/(default)'" --format='value(type)')
case "$database_type" in
  '') gcloud firestore databases create --project "$project" --database='(default)' \
        --location "$region" --type=firestore-native --quiet ;;
  FIRESTORE_NATIVE) echo 'Reusing the existing Firestore Native database.' ;;
  *) die 'The default Firestore database is in a different mode. Use a dedicated pilot project.' ;;
esac

runtime_account="routenote-runtime@$project.iam.gserviceaccount.com"
build_account="routenote-build@$project.iam.gserviceaccount.com"

ensure_service_account() {
  local name=$1 email=$2 label=$3
  local existing
  existing=$(gcloud iam service-accounts list --project "$project" --filter="email='$email'" --format='value(email)')
  if [[ -z "$existing" ]]; then
    gcloud iam service-accounts create "$name" --display-name "$label" --project "$project" --quiet
  fi
}

grant_role() {
  gcloud projects add-iam-policy-binding "$project" --member "serviceAccount:$1" \
    --role "$2" --condition=None --quiet >/dev/null
}

ensure_service_account routenote-runtime "$runtime_account" 'RouteNote Cloud Run runtime'
ensure_service_account routenote-build "$build_account" 'RouteNote Cloud Build'
grant_role "$build_account" roles/run.builder
grant_role "$runtime_account" roles/aiplatform.user
grant_role "$runtime_account" roles/datastore.user

echo 'Building and deploying a private Cloud Run service.'
deploy() {
  gcloud run deploy "$service" --source . --project "$project" --region "$region" \
    --build-service-account "projects/$project/serviceAccounts/$build_account" \
    --service-account "$runtime_account" --no-allow-unauthenticated --invoker-iam-check \
    --startup-probe=httpGet.path=/api/health,httpGet.port=3000,periodSeconds=2,timeoutSeconds=1,failureThreshold=30 \
    --min "$min_instances" --port 3000 --memory 512Mi --concurrency 8 --max-instances 2 --timeout 180s \
    --set-env-vars "GOOGLE_CLOUD_PROJECT=$project,VERTEX_LOCATION=global,VERTEX_MODEL=gemini-3.5-flash,VERTEX_LIVE_MODEL=gemini-3.8-live,VERTEX_LIVE_LOCATION=asia-south1,FIELD_SHARED_QUEUE=$shared_queue" --quiet
}

# New IAM bindings can take a short time to reach Cloud Build.
for attempt in 1 2 3; do
  if output=$(deploy 2>&1); then
    printf '%s\n' "$output"
    break
  fi
  printf '%s\n' "$output" >&2
  if (( attempt == 3 )) || ! grep -Eiq 'permission.denied|permission.*service account|service account.*permission' <<< "$output"; then
    die 'Cloud Run deployment failed. See the gcloud output above.'
  fi
  echo 'Waiting for IAM permissions to propagate before retrying.'
  sleep 30
done

url=$(gcloud run services describe "$service" --project "$project" --region "$region" --format='value(status.url)')
[[ -n "$url" ]] || die 'The service has no URL. Check the Cloud Run revision status before opening the preview.'

printf '\nPrivate service: %s\n' "$url"
if [[ "$preview" == true ]]; then
  echo 'Open Web Preview on port 8080 in Cloud Shell, or http://localhost:8080 on your machine.'
  exec gcloud run services proxy "$service" --project "$project" --region "$region" --port 8080
fi
printf 'Preview: gcloud run services proxy %s --project %s --region %s --port 8080\n' "$service" "$project" "$region"
