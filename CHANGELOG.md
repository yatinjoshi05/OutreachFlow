# Changelog

## v0.1.0 — Demonstration-Ready MVP

### Added
- React 19 + Vite + TypeScript dashboard (`127.0.0.1:5173`) with `[DEMO]` sample mode and live integration status pills.
- Node.js 24 REST API (`127.0.0.1:4000`) and SQLite persistence (`node:sqlite`).
- SSRF-safe multi-page company research (`research.ts`) with private IP/DNS rebinding protection and `source_urls` attribution.
- Provider-independent AI personalization (`ai.ts`) with NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`) and optional OpenAI fallback (`openai.ts`).
- Three-way context isolation (`context.ts`), `claim_evidence_map` attribution, and pre-approval quality validator (`validator.ts`).
- Mandatory human approval gate (`HTTP 409` on unapproved/duplicate/suppressed sends) and fail-closed `failed` state handling.
- Gmail OAuth2 delivery (`OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS`), n8n Cloud webhook trigger, and HubSpot CRM v3 contact upsert.
- Archify-generated interactive architecture diagrams and GitHub Actions CI workflow.
