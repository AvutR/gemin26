# RouteNote

**One job for a deskless FMCG route rep:** after a shop visit, log one shelf stockout and a follow-up. Capture the outlet, product, replenishment quantity and follow-up window. Review the draft, then save it to the prototype CRM. The CRM is the visit log inside RouteNote.

## Run without keys

```sh
docker compose up --build
```

Open http://localhost:3000. The app requires no `.env` file and keeps local visits in a Docker volume. Choose a Tanglish or Hinglish scenario. Listen to the noisy clip, complete the manual form, then try the preset rehearsal draft. The rehearsal checks the interface and save flow. It does not measure AI accuracy or count toward voice savings.

For a Node.js 22+ run, use `npm ci` and `npm run dev`. With the app running, `npm run smoke` verifies both fixtures, visit writes, validation, retry behavior and browser-session isolation. It creates test visits in its own session. Run `npm test` for unit tests.

## Deploy to Google Cloud

[![Open in Cloud Shell](https://gstatic.com/cloudssh/images/open-btn.png)](https://ssh.cloud.google.com/cloudshell/open?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2FAvutR%2Fwispr26&cloudshell_tutorial=docs%2Fcloud-shell.md)

Use a billing-enabled project you own or administer. In Cloud Shell, run one command and enter the project ID at the prompt.

```sh
bash scripts/deploy-gcp.sh --preview
```

Open **Web Preview** on port **8080** once the proxy starts. From a local terminal, sign in with `gcloud auth login` and open http://localhost:8080 instead. To deploy without opening a proxy, run `bash scripts/deploy-gcp.sh PROJECT_ID`. The optional second argument sets the Cloud Run region and the location of a newly created Firestore database. It defaults to `asia-south1`. An existing Native mode default database is reused in its current location.

The script checks billing, enables the APIs, creates separate build and runtime service accounts, assigns their roles, and deploys from source through Cloud Build and Artifact Registry. It keeps Cloud Run private. The active account needs Cloud Run Invoker access to use the preview. For an invited reviewer, grant that access on the service. [Cloud Shell quick launch](https://docs.cloud.google.com/shell/docs/open-in-cloud-shell) · [Cloud Run source deployment](https://docs.cloud.google.com/run/docs/deploying-source-code)

```sh
gcloud run services add-iam-policy-binding routenote --project PROJECT_ID --region asia-south1 \
  --member user:REVIEWER_EMAIL --role roles/run.invoker
```

With the proxy running, run `CHECK_CLOUD=1 APP_URL=http://localhost:8080 npm run smoke` in a second terminal. It sends both bundled MP3 files to Vertex AI, checks the four proposed fields per clip, and verifies that Firestore can save and retrieve visits. On a disposable pilot queue, add `CHECK_WORK_QUEUE=1` to also verify stockout closure and confirm that Gemini leaves a replenishment request open. This adds a synthetic ticket. A separate human trial is required for timing evidence.

Cloud Run serves the app over HTTPS and uses its managed service identity. Gemini 3.5 Flash on Vertex AI reads a short audio clip directly and returns a schema-constrained transcript and draft. Firestore stores confirmed fields, timings and corrections. The app does not store audio or transcripts in Firestore. The Vertex global endpoint processes audio, so use synthetic data or approved, consented rep summaries for the pilot. The latest 100 fixture attempts are available per browser. Export the CSV before clearing cookies or switching devices. [Cloud Run identity](https://docs.cloud.google.com/run/docs/securing/service-identity) · [Gemini audio input](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/audio-understanding) · [Firestore Native mode](https://docs.cloud.google.com/firestore/native/docs/manage-databases)

## Automatically deploy from GitHub

GitHub Actions runs the unit tests and the key-free Docker smoke test for pull requests and pushes to `main`. After a one-time connection, successful pushes to `main` also update the existing Cloud Run service while preserving settings such as IAM access, shared queue mode, and minimum instances.

First deploy the service using the command above. Then sign in to `gh` as an administrator of this repository and connect the project once:

```sh
bash scripts/connect-github-gcp.sh PROJECT_ID asia-south1
```

The script configures Workload Identity Federation for this repository and the deployment workflow on `main`, grants deployment permissions to a dedicated service account, and sets the GitHub Actions variables. It needs permission to manage project IAM and GitHub repository variables. The workflow uses short-lived credentials. After IAM has propagated, use **Run workflow** in GitHub Actions or push to `main` to deploy. [Google Cloud Workload Identity Federation](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)

## Run the cloud demo

For a scheduled live demo, optionally add `--warm` to the deploy command. This keeps one Cloud Run instance warm and incurs idle charges. Redeploy without `--warm` afterwards to restore scale to zero. Keep passing `--shared-queue` if the deployment uses the shared queue.

Use `/api/health` for the Cloud Run startup check and `/api/health?check=storage` through the private service or proxy to check the runtime identity and Firestore read access. The storage check does not invoke Gemini or expose records. The live smoke test separately verifies Gemini and Firestore writes. [Cloud Run startup checks](https://docs.cloud.google.com/run/docs/configuring/healthchecks)

The service emits structured events to Cloud Logging. Use this query in Logs Explorer to inspect voice latency, token usage and failed calls. Logs exclude audio, transcripts, and outlet or product names. [Cloud Run logging](https://docs.cloud.google.com/run/docs/logging) · [Vertex AI usage metadata](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/GenerateContentResponse)

```text
resource.type="cloud_run_revision"
resource.labels.service_name="routenote"
(jsonPayload.event="voice.extracted" OR severity>=ERROR)
```

## Run a distributor pilot

Start with **Own visit**. Reps can speak or type an outlet and SKU, including pack size. Previously saved names are available as suggestions when entering a visit. The queue orders open reports by follow-up date and shows what's due and how many units are still outstanding. After checking delivery, select **Log replenishment**. A rep can explicitly confirm the full quantity or use a short Gemini voice note to propose that confirmation. Promised, unclear and partial deliveries stay open unless a rep manually confirms full delivery. Choose an exact follow-up date, or use the Today and Tomorrow shortcuts. Search by outlet or SKU and switch between due, open, and replenished views. **Export current queue as CSV** sends the rows visible in that view to a file for dispatch. RouteNote does not create purchase orders or send messages.

A failed stockout save can be retried with the same ID and, when browser storage is available, recovered after reload on the same browser. Initial sign-in, Gemini and synchronization require connectivity. Use the manual form if voice is unavailable.

For a single distributor on a dedicated private Cloud Run service, deploy with `bash scripts/deploy-gcp.sh PROJECT_ID --shared-queue`. Include `--shared-queue` on future deploys to keep that queue visible. All authorized users can view and update the shared queue. Earlier personal entries and fixture runs stay browser-scoped. For phone access, enable Cloud Run Identity-Aware Proxy in the Console and grant test reps access before sharing the service URL. Keep the Cloud Shell proxy for the IAM-only rehearsal. [Cloud Run IAP setup](https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run)

For a paid pilot, start with one supervisor and one route. Agree on the current on-time replenishment rate and manual logging time using the distributor’s own spreadsheet or call process. The scorecard tracks stockouts due in the last 14 completed India calendar days. Overdue open stockouts count in the denominator and only confirmations by the due date count as on time. Median turnaround measures report-to-confirmation for closed stockouts in that cohort. Export the underlying rows so the supervisor can audit the result and compare with the existing process.

## Demo and ROI pilot

For the live walkthrough, show one stockout from start to finish. Play the noisy Tanglish fixture to demonstrate extraction and review. Then use **Own visit** to save an operational stockout, open it in the queue, and record a delivery update. Show that a partial delivery keeps the stockout open; confirm only after a full delivery. Finish on the queue and CSV. Use the paired comparison for the entry-time experiment and the replenishment scorecard for operational value.

1. **Show the frontline job.** A distributor rep leaves a noisy shop. A lime soda facing is empty. The rep has to log the exact SKU and replenishment quantity before moving to the next outlet.
2. **Compare the same task in both modes.** On Cloud Run, pick one clip and start the comparison. Play it in both modes. In manual mode complete the four fields yourself. In voice mode extract the draft, review the code-switched transcript, fix any incorrect or missing fields and save. The visit log shows the follow-up.
3. **Collect a baseline.** Recruit at least 10 route reps and assign one counterbalanced paired trial per language per rep where feasible. Use Tamil-speaking reps for Tanglish and Hindi-speaking reps for Hinglish. Alternate which mode goes first across participants and record order. Use the same phone and audio for both modes. Keep synthetic fixture results separate from field evidence. For field evidence, repeat the protocol using consented, representative notes recorded in the actual work setting and score against a facilitator's reference before reporting results. Record abandoned attempts, retries and reasons separately.
4. **Report results.** The app times start to Save click, including listening, model wait and review. Export the CSV to report manual and voice medians, paired savings, completed and correct counts, draft corrections and fallback rate. Count an incorrect voice result as a quality failure even when it looks fast. The dashboard uses only correct, matched manual and live voice pairs and can show negative savings. A proposed pilot gate is at least 25% median paired time reduction with at least 90% correct completed voice entries. These are targets, and no savings are claimed before the trial.

The two bundled MP3 fixtures use synthetic speech and added pink noise. The Tanglish clip asks for 24 units of Lime Soda 250 ml at Sri Murugan Stores with follow-up tomorrow. The Hinglish clip asks for 12 units of Orange Drink 500 ml at Gupta Kirana with follow-up in two days. For a new live note, select **Own visit**, record or upload audio, review the draft and save it. Own visits are excluded from fixture scoring.
