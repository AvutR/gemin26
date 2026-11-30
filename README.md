# Voice-first civic grievances

A Round 2 prototype for Tamil Nadu. Residents can speak or type a complaint, review the suggested routing, and follow its progress through a simulated officer queue.

## Quick start

Install Node.js 22 or newer and run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and select **Try a sample complaint** to start without a microphone. This setup requires no API key, environment file, or external database. The app stores demo data locally in `.data/` and uses a simulated dispatch queue.

### Docker with PostgreSQL

```sh
docker compose up --build
```

Open the same address. Compose starts the app and PostgreSQL with local demo credentials and persists data in Docker volumes. The PostGIS container uses amd64 emulation on Apple Silicon. For optional configuration, see [.env.example](.env.example).

## Try the complete workflow

1. In **Citizen demo**, choose Tamil, Hindi or English. Choose **Tap to speak**, consent, and record. Keep the recording and edit or type its transcript if browser recognition is unavailable. **Try a sample complaint** provides a branch-over-wires scenario in the selected language.
2. Add a district and a landmark, or grant location permission. Add an attachment if useful. Review the routing and safety guidance, then **Submit to demo queue**.
3. Select **Officer demo** in the role menu. Open the new report, review the original statement and audio, and assign it. Set it to **In progress**, then **Resolved** with a public message.
4. Switch back to **Citizen demo**. Open **My complaints** and confirm the resolution, or reopen the report. The same browser retains the citizen session during role changes.
5. **Admin demo** can configure a jurisdiction-specific route or choose a manual/portal handoff. Configured escalation requires an official timeline source. It is exposed as an action once the configured deadline has passed.

## Data and integrations

- The role picker grants demo access in the current browser. Use sample data. Set `DEMO_MODE=false` to disable both simulated staff access and simulated dispatch. Production staff authentication and authorization must be configured before handling real reports.
- Media files use AES-256-GCM and authenticated API reads. By default files expire after 30 days and are removed during a later request-driven sweep. Metadata and report timelines persist. Map sharing is opt-in for citizen GPS data, with approximate coordinates on the citizen map.
- Tamil and English recording can populate category, district, location and duration from spoken details. The resident reviews suggestions and can use **Fill from transcript** after editing or entering text. Unstated or ambiguous district details stay blank. Browser speech availability depends on the browser and device. The no-key path includes recording, playback, browser recognition where available, editable text and local field extraction.
- The registry is a demo routing suggestion. The Tamil Nadu grievance portal is an external handoff, and downloads are plain-text complaint packets. Every demo ID and acknowledgement stays internal. The app does not send email or dispatch to a government API.
- Issues are compared using category, distance or normalized location, and text overlap. The map plots latitude and longitude without third-party tiles. PostGIS is available in Compose, while this prototype runs proximity calculations in TypeScript.
- The prototype handles processing in request handlers, timeline updates in the database transaction, and eligibility for reminders/escalation on read. A durable job queue and out-of-band notifications are future integration work.

## Verification

```sh
npm test
npm run build
```

With the app already running without a key, run `npm run smoke` in another terminal. It creates a sample report and tests draft editing, idempotent dispatch, media isolation, officer updates, resolution confirmation and reopening. Set `APP_URL` for a different address.

## Tamil and English transcription

For cloud transcription, create a local `.env` with `AI_API_KEY` set and run `docker compose up --build`. For `npm run dev`, use `.env.local` instead. Keep the key out of Git. The default `AI_TRANSCRIBE_MODEL` is `gpt-transcribe`.

Choose Tamil or English, open the microphone, grant recording consent, and select the optional cloud processing checkbox. Speak naturally and include the location and duration if known. When recording stops, the app transcribes the complete audio and fills blank form fields. It preserves the audio and any manual transcript edits. If the cloud request fails, the app uses the live browser transcript when available. The browser may use its own speech service. The sample complaint exercises form filling without a key or microphone.
