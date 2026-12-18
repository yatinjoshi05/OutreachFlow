# Data Flow

1. **Prospect Intake (`POST /api/prospects`)**:
   - Inserts a prospect row into SQLite (`prospects`) with `status = 'new'`.
   - User-supplied fields (`name`, `role`, `company`, `website`) are preserved as user-supplied metadata, never promoted to independently verified facts.
2. **Multi-Page Company Research (`POST /api/prospects/:id/research`)**:
   - `researchWebsite()` validates `http:`/`https:`, blocks private/loopback/metadata IPs and DNS rebinding, follows up to 3 redirects, and inspects the homepage plus up to 2 same-origin subpages (`/about`, `/product`, `/pricing`, etc.).
   - Persists `source_urls`, `observed_facts`, `inferred_signals`, and `evidence_status` into `research_notes`.
3. **AI Personalization (`POST /api/prospects/:id/draft`)**:
   - `context.ts` builds the isolated prompt payload.
   - `ai.ts` requests structured JSON (`subject`, `body`, `personalization_rationale`, `claim_evidence_map`) and saves the draft to `email_drafts` with `status = 'pending_review'`.
4. **Validation & Human Approval (`POST /api/drafts/:id/validate`, `approve`, `reject`)**:
   - `validator.ts` inspects draft text and research freshness.
   - Reviewer decisions and inline edits are recorded in `approval_events`.
5. **Delivery & CRM Sync (`POST /api/drafts/:id/send`, `POST /api/prospects/:id/hubspot-sync`)**:
   - Checks `suppression_list` and idempotency, dispatches via `N8N_WEBHOOK_URL` or `sendViaGmail()`, logs `delivery_events` / `workflow_runs`, and optionally upserts the contact in HubSpot CRM v3.
