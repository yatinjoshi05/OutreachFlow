# System Design

OutreachFlow is designed around **strict pipeline gating** and **evidence provenance** rather than fire-and-forget automation.

## Core Design Decisions

1. **Zero-Dependency Backend Runtime (Node.js 24)**:
   - Uses native `node:http`, `node:sqlite`, and native TypeScript type-stripping (`node src/index.ts`).
   - Reduces supply-chain surface area and simplifies local setup.
2. **Three-Way Context Isolation (`backend/src/services/context.ts`)**:
   - Separates **Prospect Context** (verified research + sanitized fields), **Product Context** (OutreachFlow capabilities), and **Internal System Context** (API providers, OAuth, DB notes).
   - Prevents internal stack/debugging details from leaking into customer-facing drafts.
3. **Fail-Closed Quality & Delivery Gates (`validator.ts`, `pipeline.ts`)**:
   - `approveDraft()` blocks unresolved placeholders (`[Your Name]`, `[Company Name]`, etc.), internal terms (`NVIDIA`, `OAuth`, `SQLite`), and conflicting company claims.
   - `sendDraft()` enforces `status === 'approved'`, checks `suppression_list`, prevents duplicate concurrent/repeat sends (`409`), and never marks a failed webhook/provider attempt as `sent`.
4. **Provider-Independent AI Adapter (`ai.ts`, `openai.ts`)**:
   - Abstracts model invocation behind `generateEmailWithAI()` so NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`) and OpenAI (`gpt-4o-mini`) share identical structured JSON contracts.
