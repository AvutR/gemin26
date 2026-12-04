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

With the proxy running, run `CHECK_CLOUD=1 APP_URL=http://localhost:8080 npm run smoke` in a second terminal. It sends both bundled MP3 files to Vertex AI, checks the four proposed fields per clip, and verifies that Firestore can save and retrieve visits. A separate human trial is required for timing evidence.

Cloud Run serves the app over HTTPS and uses its managed service identity. Gemini 3.5 Flash on Vertex AI reads a short audio clip directly and returns a schema-constrained transcript and draft. Firestore stores confirmed fields, timings and corrections. The app does not store audio or transcripts in Firestore. The Vertex global endpoint processes audio, so use synthetic data or approved, consented rep summaries for the pilot. The app uses a browser-scoped visit log, with the latest 100 saved attempts available per browser. Export the CSV before clearing cookies or switching devices. [Cloud Run identity](https://docs.cloud.google.com/run/docs/securing/service-identity) · [Gemini audio input](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/audio-understanding) · [Firestore Native mode](https://docs.cloud.google.com/firestore/native/docs/manage-databases)

## Demo and ROI pilot

1. **Show the frontline job.** A distributor rep leaves a noisy shop. A lime soda facing is empty. The rep has to log the exact SKU and replenishment quantity before moving to the next outlet.
2. **Compare the same task in both modes.** On Cloud Run, pick one clip and start the comparison. Play it in both modes. In manual mode complete the four fields yourself. In voice mode extract the draft, review the code-switched transcript, fix any incorrect or missing fields and save. The visit log shows the follow-up.
3. **Collect a baseline.** Recruit at least 10 route reps and assign one counterbalanced paired trial per language per rep where feasible. Use Tamil-speaking reps for Tanglish and Hindi-speaking reps for Hinglish. Alternate which mode goes first across participants and record order. Use the same phone and audio for both modes. Keep synthetic fixture results separate from field evidence. For field evidence, repeat the protocol using consented, representative notes recorded in the actual work setting and score against a facilitator's reference before reporting results. Record abandoned attempts, retries and reasons separately.
4. **Report results.** The app times start to Save click, including listening, model wait and review. Export the CSV to report manual and voice medians, paired savings, completed and correct counts, draft corrections and fallback rate. Count an incorrect voice result as a quality failure even when it looks fast. The dashboard uses only correct, matched manual and live voice pairs and can show negative savings. A proposed pilot gate is at least 25% median paired time reduction with at least 90% correct completed voice entries. These are targets, and no savings are claimed before the trial.

The two bundled MP3 fixtures use synthetic speech and added pink noise. The Tanglish clip asks for 24 units of Lime Soda 250 ml at Sri Murugan Stores with follow-up tomorrow. The Hinglish clip asks for 12 units of Orange Drink 500 ml at Gupta Kirana with follow-up in two days. For a new live note, select **Own visit**, record or upload audio, review the draft and save it. Own visits are excluded from fixture scoring.
