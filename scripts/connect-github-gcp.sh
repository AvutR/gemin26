#!/usr/bin/env bash
set -euo pipefail

project=${1:?Usage: bash scripts/connect-github-gcp.sh PROJECT_ID [REGION]}
region=${2:-asia-south1}
repo=AvutR/wispr26
repository_id=1475242692
pool=routenote-ci
provider=github-main
account="routenote-deploy@$project.iam.gserviceaccount.com"

for cli in gcloud gh; do
  command -v "$cli" >/dev/null || { echo "Install and authenticate $cli first." >&2; exit 1; }
done
gh auth status --hostname github.com
gcloud run services describe routenote --project "$project" --region "$region" --format='value(status.url)' ||
  { echo 'Deploy RouteNote once before connecting GitHub.' >&2; exit 1; }
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project "$project" --quiet

if ! gcloud iam service-accounts describe "$account" --project "$project" >/dev/null 2>&1; then
  gcloud iam service-accounts create routenote-deploy --display-name 'RouteNote GitHub deployment' --project "$project" --quiet
fi
if ! gcloud iam workload-identity-pools describe "$pool" --location global --project "$project" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" --display-name 'RouteNote CI' --location global --project "$project" --quiet
fi

condition="assertion.repository_id=='$repository_id' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='$repo/.github/workflows/cloud-run.yml@refs/heads/main' && (assertion.event_name=='push' || assertion.event_name=='workflow_dispatch')"
provider_command=(create-oidc)
if gcloud iam workload-identity-pools providers describe "$provider" --workload-identity-pool "$pool" --location global --project "$project" >/dev/null 2>&1; then
  provider_command=(update-oidc)
fi
gcloud iam workload-identity-pools providers "${provider_command[@]}" "$provider" \
  --workload-identity-pool "$pool" --location global --project "$project" \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
  --attribute-condition "$condition" --quiet

gcloud iam service-accounts add-iam-policy-binding "$account" --project "$project" \
  --role roles/iam.workloadIdentityUser --member "principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$repository_id" --quiet >/dev/null
for role in roles/run.sourceDeveloper roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$project" --role "$role" --member "serviceAccount:$account" --condition=None --quiet >/dev/null
done
for name in routenote-build routenote-runtime; do
  gcloud iam service-accounts add-iam-policy-binding "$name@$project.iam.gserviceaccount.com" --project "$project" \
    --role roles/iam.serviceAccountUser --member "serviceAccount:$account" --quiet >/dev/null
done

gh variable set GCP_PROJECT --repo "$repo" --body "$project"
gh variable set GCP_REGION --repo "$repo" --body "$region"
gh variable set GCP_DEPLOY_ACCOUNT --repo "$repo" --body "$account"
gh variable set GCP_WIF_PROVIDER --repo "$repo" --body "projects/$number/locations/global/workloadIdentityPools/$pool/providers/$provider"
echo "GitHub deployment configured. Allow IAM to propagate, then run the workflow from the Actions tab or push to main."
