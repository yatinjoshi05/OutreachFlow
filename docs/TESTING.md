# Testing

## Backend Test Suite

```powershell
cd backend
npm.cmd run build
npm.cmd test
```

- Uses Node.js 24 built-in `node:test` runner across 5 test files (`pipeline.test.ts`, `research_openai.test.ts`, `integrations.test.ts`, `ai_provider.test.ts`, `quality_isolation.test.ts`).
- Covers:
  - `GET /api/prospects/:id` detail endpoint (`404` / invalid ID handling)
  - `GET /api/activity` contract (`approval_events`, `workflow_runs`, `delivery_events`)
  - SSRF private IP / localhost / metadata / DNS rebinding / redirect guards
  - Three-way context isolation and internal term scrubbing
  - Pre-approval placeholder, conflict, and outdated-source validation
  - `409` unapproved send, duplicate send, and suppression-list enforcement
  - Failed webhook handling (`status = 'failed'`, never `sent`)

## Frontend TypeScript & Production Build

```powershell
cd frontend
npm.cmd ci
npm.cmd run build
```

Runs `tsc -b` strict TypeScript checking and `vite build`.
