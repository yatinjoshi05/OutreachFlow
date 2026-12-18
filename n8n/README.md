# OutreachFlow n8n Workflow Blueprint

This directory contains the importable n8n workflow blueprint for **OutreachFlow MVP** (`outreachflow-mvp.workflow.json`).

## Workflow Stages
1. **Webhook Trigger** (`POST /webhook/outreachflow-pipeline`): Receives a prospect payload or trigger event.
2. **Fetch Prospect** (`GET http://127.0.0.1:4000/api/prospects`): Loads current prospects from the OutreachFlow API.
3. **Research Enrichment** (`POST /api/prospects/:id/research`): Generates structured `research_notes` (`summary`, `pain_points`, `talking_points`).
4. **Draft Generation** (`POST /api/prospects/:id/draft`): Creates a personalized `email_drafts` record in `pending_review` state.
5. **Human Approval Wait** (`Wait` node with webhook callback): Pauses execution until a human reviewer approves the draft.
6. **Dispatch Email** (`POST /api/drafts/:id/send`): Dispatches the approved draft and logs a `workflow_runs` entry (enforcing `409 Conflict` if not approved).

## How to Import into n8n
1. Open your n8n instance and click **Add workflow** → **Import from File**.
2. Select `outreachflow/n8n/outreachflow-mvp.workflow.json`.
3. If your OutreachFlow backend runs on a host/port other than `http://127.0.0.1:4000`, update the URLs in the HTTP Request nodes.
4. Activate the workflow and copy the **Production Webhook URL** from the **Webhook Trigger** node.

## Connecting `N8N_WEBHOOK_URL` to the Backend
When `N8N_WEBHOOK_URL` is set in the backend environment, `POST /api/drafts/:id/send` forwards `{ prospect, draft }` to your n8n webhook and records `mode: "n8n_webhook"` in `workflow_runs`. When unset, the backend logs `mode: "local_dispatch"`.

Example (PowerShell):
```powershell
$env:N8N_WEBHOOK_URL = "http://localhost:5678/webhook/outreachflow-pipeline"
npm start
```
