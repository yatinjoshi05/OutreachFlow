# OutreachFlow

**Human-in-the-Loop GTM Outbound Automation Platform**

![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Status](https://img.shields.io/badge/Status-Demo--Ready%20MVP-indigo)

OutreachFlow solves a core B2B outbound problem: automated outreach tools often send generic or hallucinated emails without verifying company context or requiring human sign-off. OutreachFlow enforces a structured, auditable pipeline:

**Prospect Intake → SSRF-Safe Multi-Page Research → Grounded AI Personalization → Claim-by-Claim Evidence Mapping → Quality Validation → Mandatory Human Approval → Gmail / n8n Delivery → HubSpot CRM Sync**

> **Project Scope**: OutreachFlow is a **demonstration-ready single-user MVP**, not a hardened multi-tenant production SaaS. See [Current Project Status](#15-current-project-status) and [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) for transparent boundaries.

---

## 2. System Architecture Overview

![OutreachFlow System Architecture Overview](./docs/architecture/outreachflow_system_architecture.png)

Explore the interactive HTML architecture diagrams generated with [Archify](https://github.com/tt-a1i/archify) in [`docs/architecture/`](./docs/architecture/README.md).

---

## 3. The Problem

Outbound GTM teams face five recurring operational bottlenecks:

1. **Manual Prospect Research**: Reps spend repetitive time checking company homepages, product pages, and positioning before writing a single message.
2. **Generic AI Outreach**: Unstructured LLM prompts produce shallow templates that fail to reflect real company context.
3. **Unsupported Claims & Hallucinations**: AI models frequently invent initiatives, job titles, or priorities when source evidence is missing or conflated with internal notes.
4. **Disconnected Revenue Workflows**: Research notes, email drafting, approval, delivery, and CRM updates often live across fragmented tools.
5. **Lack of Approval & Accountability**: Automated sequences can fire unreviewed or duplicate emails without a clear audit trail.

---

## 4. The Solution

OutreachFlow turns outbound execution into an evidence-backed, human-controlled pipeline:

```text
Prospect → Research → AI Personalization → Evidence Validation → Human Approval → Delivery → CRM Sync
```

Every factual claim in an AI-generated draft is mapped to a verified `source_url`, explicitly tagged as a `supplied_prospect_field`, or marked as a `hypothesis` — and outbound delivery is strictly blocked (`HTTP 409`) until a human reviewer approves the message.

---

## 5. Core Features

- **Prospect Pipeline & `[DEMO]` Mode**: Add prospects manually or load clearly labelled `[DEMO]` sample prospects without affecting existing records.
- **SSRF-Safe Multi-Page Company Research** (`backend/src/services/research.ts`): Inspects `http:`/`https:` homepages and accessible same-origin subpages (`/about`, `/product`, `/pricing`, etc.) while blocking private/loopback/metadata IPs and DNS rebinding.
- **Three-Way Context Isolation** (`backend/src/services/context.ts`): Strictly separates Prospect Context, Product Context, and Internal System Context so engineering/API details never leak into customer-facing drafts.
- **Grounded AI Personalization & Claim Evidence Map** (`backend/src/services/ai.ts`): Uses NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`) with structured JSON output (`subject`, `body`, `personalization_rationale`, `claim_evidence_map`), plus an optional OpenAI fallback (`openai.ts`).
- **Pre-Approval Quality Validator** (`backend/src/services/validator.ts`): Blocks unresolved placeholders (`[Your Name]`, `[Company Name]`, `[Insert]`), internal terms (`NVIDIA`, `OAuth`, `SQLite`), and conflicting company names before approval.
- **Human Approval Gate & Fail-Closed Delivery** (`backend/src/services/pipeline.ts`): Logs approvals/rejections to `approval_events`, enforces `HTTP 409` idempotency and `suppression_list` guards, and never marks failed webhook/provider attempts as `sent`.
- **Gmail OAuth2, n8n Webhook & HubSpot CRM Sync**: Dispatches approved emails to allowlisted test recipients via Gmail OAuth2 (`gmail.ts`) or n8n Cloud Webhook, and performs duplicate-safe contact upserts in HubSpot CRM v3 (`hubspot.ts`).

---

## 6. End-to-End GTM Workflow

![OutreachFlow End-to-End GTM Workflow](./docs/architecture/outreachflow_gtm_workflow.png)

---

## Interactive Architecture Suite (Powered by Archify 3.2.0)

Every architectural view in this project has been compiled, verified, and audited using the [Archify 3.2.0](https://github.com/tt-a1i/archify) engine, passing all 4 gates (**validate**, **deliver**, **check**, and headless **browser-check**) with **0 errors and 0 diagnostics**.

👉 **[Launch the Unified Interactive Architecture Hub](https://yatinjoshi05.github.io/OutreachFlow/)**  
*(Live Interactive Web Application — Deployed on GitHub Pages; repository entrypoint: [`docs/architecture/index.html`](./docs/architecture/index.html))*

| View | Artifact | Type | Description |
| :--- | :--- | :--- | :--- |
| **Master Map** | [outreachflow-master.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-master.html) | `architecture` | Complete system topology across React UI, Node API, SQLite, and external providers. |
| **View A** | [outreachflow-workflow.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-workflow.html) | `workflow` | End-to-end GTM workflow from prospect intake to approval, delivery, and HubSpot sync. |
| **View B** | [outreachflow-dataflow.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-dataflow.html) | `dataflow` | AI research and evidence lineage separating user-supplied fields, observed facts, and claims. |
| **View C** | [outreachflow-lifecycle.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-lifecycle.html) | `lifecycle` | Approval and delivery lifecycle with 409 gates, idempotency, and failure handling. |
| **View D** | [outreachflow-integrations.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-integrations.html) | `integration` | External service connections for NVIDIA NIM, OpenAI fallback, Gmail OAuth2, n8n, HubSpot, and SQLite. |
| **View E** | [outreachflow-security.html](https://yatinjoshi05.github.io/OutreachFlow/outreachflow-security.html) | `security` | Implemented SSRF/DNS/context/approval boundaries and disclosed single-user MVP limitations. |

All diagrams are generated directly from the verified OutreachFlow codebase (`frontend/`, `backend/`, `database/`, `n8n/`). Editable Archify source specifications and gate receipts are stored in [`docs/architecture/source/`](./docs/architecture/source/) and [`docs/architecture/README.md`](./docs/architecture/README.md).

---

## 7. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, `lucide-react` |
| **Backend** | Node.js 24 (native TypeScript type-stripping, `node:http`, `node:test`, zero runtime npm dependencies) |
| **Database** | SQLite via Node.js 24 built-in `node:sqlite` (`database/schema.sql`) |
| **External Integrations** | NVIDIA NIM (`integrate.api.nvidia.com/v1`), OpenAI (optional fallback), Gmail API v1 (OAuth 2.0), n8n Cloud Webhook, HubSpot CRM v3 |

---

## 8. How It Works

1. **Intake**: A prospect is created with user-supplied fields (`name`, `role`, `company`, `website`).
2. **Research**: `researchWebsite()` validates public DNS/IPs, fetches the homepage and up to 2 subpages, and saves `observed_facts`, `inferred_signals`, `source_urls`, and `evidence_status`.
3. **Drafting**: `generateEmailWithAI()` builds an isolated prompt and generates a structured email draft plus `claim_evidence_map`.
4. **Validation & Review**: The reviewer inspects the **Claim-by-Claim Evidence Map** in Step 3, edits if needed, and clicks **Approve Draft** (or **Reject**).
5. **Dispatch & Sync**: `sendDraft()` verifies approval, suppression status, and idempotency, dispatches via n8n or Gmail OAuth2, logs `delivery_events`, and optionally syncs the contact to HubSpot.

---

## 9. Demo Walkthrough

- **5-Minute Walkthrough**: See [docs/DEMO_SCRIPT.md](./docs/DEMO_SCRIPT.md).
- **Workflow Diagram**: [workflow.svg](./docs/architecture/workflow.svg) ([Interactive HTML](./docs/architecture/workflow.html)).

---

## 10. Installation and Local Setup (Windows PowerShell)

### Prerequisites
- **Node.js 24+** (`node -v`) — required for built-in `node:sqlite` and native `.ts` execution.
- **Git**

### Clone & Install

```powershell
git clone https://github.com/yatinjoshi05/OutreachFlow.git
cd OutreachFlow

# Install frontend dependencies
cd frontend
npm.cmd ci
cd ..
```

*(The `backend/` uses Node.js 24 built-in modules and requires no external `npm install`.)*

### Configure Environment

Copy `.env.example` and set environment variables in your shell session (never commit `.env`):

```powershell
Copy-Item .env.example .env
# Load variables into your PowerShell session before starting backend
```

### Start Backend (`http://127.0.0.1:4000`)

```powershell
cd backend
npm.cmd start
```

### Start Frontend (`http://127.0.0.1:5173/`)

```powershell
cd frontend
npm.cmd run dev
```

### Run Tests & Production Build

```powershell
# Backend syntax checks & test suite
cd backend
npm.cmd run build
npm.cmd test

# Frontend TypeScript check & production build
cd ..\frontend
npm.cmd run build
```

---

## 11. Environment Variables

See [`.env.example`](./.env.example) for the complete template:

- `PORT`: Backend HTTP port (default `4000`).
- `AI_PROVIDER`: `nvidia` (primary) or `openai` (fallback).
- `NVIDIA_API_KEY`, `NVIDIA_BASE_URL`, `NVIDIA_MODEL`: NVIDIA NIM credentials and model (`nvidia/nemotron-3.5-bolt-e4b`).
- `OPENAI_API_KEY`, `OPENAI_MODEL`: Optional OpenAI fallback configuration.
- `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_SENDER_EMAIL`: Gmail OAuth 2.0 credentials.
- `OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS`: Comma-separated recipient allowlist enforced during test/demo delivery.
- `HUBSPOT_ACCESS_TOKEN`: Optional HubSpot CRM v3 private app / service key.
- `N8N_WEBHOOK_URL`: Optional n8n workflow webhook endpoint.

---

## 12. Integrations

- **NVIDIA NIM**: Primary LLM provider using OpenAI-compatible chat completions with structured JSON parsing.
- **Gmail OAuth 2.0**: Sends approved messages only to `OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS` and records `provider_message_id` and `accepted_by_provider`.
- **n8n Cloud**: Importable workflow blueprint at [`n8n/outreachflow-mvp.workflow.json`](./n8n/outreachflow-mvp.workflow.json). Note: n8n Cloud Trial workspaces support live webhook triggers, while n8n Public API keys require a paid plan.
- **HubSpot CRM v3**: Optional duplicate-safe contact search and upsert by email (`docs/INTEGRATIONS.md`).

---

## 13. Testing

- **Backend Test Suite** (`cd backend; npm.cmd test`): **47/47 tests passing (0 failed)** across 5 test suites (`pipeline.test.ts`, `research_openai.test.ts`, `integrations.test.ts`, `ai_provider.test.ts`, `quality_isolation.test.ts`).
- **Frontend Production Build** (`cd frontend; npm.cmd run build`): `tsc -b && vite build` passes cleanly with 0 TypeScript or bundler errors.
- See [docs/TESTING.md](./docs/TESTING.md) and [docs/ACCEPTANCE_REPORT.md](./docs/ACCEPTANCE_REPORT.md) for detailed test evidence.

---

## 14. Security

Implemented safeguards include:
- SSRF private/loopback/metadata IP blocking, DNS resolution checks, max 3 redirects, `8s` timeout, and `256 KB` response cap.
- Three-way context isolation (`context.ts`) and pre-approval leak/placeholder validation (`validator.ts`).
- Mandatory human approval (`HTTP 409` guard), idempotency protection, and recipient `suppression_list`.
- Environment-variable-only credential injection (no secrets committed in source or bundle).

See [docs/SECURITY.md](./docs/SECURITY.md) for full details.

---

## 15. Current Project Status

**OutreachFlow is a demonstration-ready single-user MVP.** It is **not** a hardened multi-tenant production SaaS.

Disclosed limitations ([docs/LIMITATIONS.md](./docs/LIMITATIONS.md)):
- No multi-user authentication, session management, or tenant isolation.
- Wildcard CORS (`*`) enabled for local development.
- `POST /api/events/provider` webhook callback lacks HMAC/shared-secret signature verification.
- Missing HTTP security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`) and rate limiting.
- Gmail reply checking is on-demand (`POST /api/prospects/:id/check-replies`); real-time Gmail Pub/Sub push webhooks are not configured.
- Local single-file SQLite (`node:sqlite`) persistence.

---

## 16. Roadmap

**Completed MVP Features**
- [x] SSRF-safe multi-page company research with `source_urls`
- [x] Provider-independent AI personalization (NVIDIA NIM + OpenAI fallback)
- [x] Three-way context isolation & `claim_evidence_map`
- [x] Pre-approval placeholder/leak validator & mandatory human approval gate
- [x] Gmail OAuth2 allowlisted send, n8n webhook, HubSpot contact upsert, and CI workflow

**Potential Future Improvements**
- [ ] Multi-user authentication, RBAC, and tenant isolation
- [ ] HMAC-signed provider webhooks and strict CORS / security headers
- [ ] Automated Gmail Pub/Sub bounce/reply ingestion
- [ ] Postgres migration path for multi-instance deployment

---

## 17. Author

Built by **Yatin Joshi** — BBA graduate focused on GTM Engineering, Revenue Operations, and practical B2B workflow automation.

- **Portfolio:** [https://portfolio-rho-ivory-43.vercel.app/](https://portfolio-rho-ivory-43.vercel.app/)
- **GitHub:** [https://github.com/yatinjoshi05](https://github.com/yatinjoshi05)
- **LinkedIn:** [https://www.linkedin.com/in/yatin-joshi-86a814363/](https://www.linkedin.com/in/yatin-joshi-86a814363/)
