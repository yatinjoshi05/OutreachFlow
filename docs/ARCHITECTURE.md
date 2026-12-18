# OutreachFlow Architecture

## 1. System Architecture Diagram

```mermaid
flowchart TD
    UI["React 19 + Vite Dashboard\n(127.0.0.1:5173)"] -->|"/api/* proxy"| API["Node.js 24 REST API\n(127.0.0.1:4000)"]

    API --> DB[("SQLite (node:sqlite)\noutreachflow.db")]
    API --> RES["research.ts\nSSRF-Safe HTTP Fetcher"]
    API --> AI["ai.ts\nProvider-Independent AI"]
    API --> GMAIL["gmail.ts\nGmail OAuth2 API"]
    API --> HS["hubspot.ts\nHubSpot CRM v3"]
    API --> N8N["n8n Cloud Webhook\n(N8N_WEBHOOK_URL)"]

    RES -->|"http/https (public IPs only)"| WEB["Prospect Website"]
    AI -->|"AI_PROVIDER=nvidia"| NIM["NVIDIA NIM API\nintegrate.api.nvidia.com/v1"]
    AI -.->|"AI_PROVIDER=openai (fallback)"| OAI["OpenAI API"]
    GMAIL -->|"OAuth2 + allowlist"| GAPI["gmail.googleapis.com"]
    HS -->|"Service Key upsert"| HAPI["api.hubapi.com"]
    N8N -->|"POST webhook"| N8NC["n8n Cloud Workflow"]
```

---

## 2. Core Pipeline & State Machine

1. **Prospect Creation (`POST /api/prospects`)**: Stores prospect in `prospects` with `status = 'new'` (supports `[DEMO]` sample prospects via the UI **Load Demo Sample** control).
2. **Company Research (`POST /api/prospects/:id/research`)**: `researchWebsite()` validates protocol (`http`/`https`), blocks private/loopback/link-local/metadata IPs & DNS rebinding, follows up to 3 safe redirects, inspects the homepage plus accessible public subpages, extracts HTML metadata/text, and stores `observed_facts`, `inferred_signals`, `source_urls`, and `evidence_status` in `research_notes`.
3. **AI Personalization (`POST /api/prospects/:id/draft`)**: `generateEmailWithAI()` applies 3-way context isolation (`context.ts`) and calls NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`) with structured JSON output (`subject`, `body`, `personalization_rationale`, `claim_evidence_map`), storing `model`, `claim_evidence_map`, and `generated_at` in `email_drafts` (`status = 'pending_review'`).
4. **Human Approval Gate & Quality Validator (`POST /api/drafts/:id/validate`, `approve`, `reject`)**: `validator.ts` blocks unresolved placeholders, internal system leaks, conflicting company info, and unsupported claims before approval. `approve` / `reject` records reviewer decision and inline edits in `approval_events`. Sending unapproved drafts is rejected with HTTP `409`.
5. **Delivery (`POST /api/drafts/:id/send`)**: Checks `suppression_list` (`409` if suppressed) and idempotency (`409` if `sending`/`sent`), transitions `approved/failed -> queued -> sending`, and dispatches via `N8N_WEBHOOK_URL` (if set) or `sendViaGmail()` (`OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS` enforced). Failures set `status = 'failed'` and return `502` — never `sent`.
6. **CRM & Activity (`POST /api/prospects/:id/hubspot-sync`, `GET /api/activity`)**: `syncContactToHubSpot()` searches by email and creates or updates the HubSpot contact without duplicates. `GET /api/activity` returns `approval_events`, `workflow_runs`, and `delivery_events`.
