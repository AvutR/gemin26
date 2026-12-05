# Deploy RouteNote on Google Cloud

## Deploy and preview

Use a billing-enabled project you own, or one where you have permission to manage APIs, service accounts, IAM, Firestore and Cloud Run. Run this from the cloned repository and enter the project ID when prompted.

```bash
bash scripts/deploy-gcp.sh --preview
```

The first run provisions the services and builds the container. If a new IAM grant is still propagating, rerun the same command after a minute. It reuses the existing Firestore database and service accounts.
For a scheduled demonstration, add `--warm` to keep one Cloud Run instance warm. Redeploy without it after the demo to avoid ongoing idle charges.

## Open the app

Once the proxy starts, select **Web Preview** in Cloud Shell and open port **8080**. Start with the Tanglish or Hinglish clip and use **Extract CRM draft** for live Vertex AI. Leave the proxy running while previewing. Closing it ends the browser session’s connection, while Cloud Run stays deployed.
