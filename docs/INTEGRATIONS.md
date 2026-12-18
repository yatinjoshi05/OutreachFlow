# External Integrations

| Integration | Module | Auth Mechanism | Notes & Constraints |
| :--- | :--- | :--- | :--- |
| **NVIDIA NIM** | `backend/src/services/ai.ts` | `NVIDIA_API_KEY` | Primary AI provider (`https://integrate.api.nvidia.com/v1`, model `nvidia/nemotron-3.5-bolt-e4b`). |
| **OpenAI** | `backend/src/services/openai.ts` | `OPENAI_API_KEY` | Optional fallback (`AI_PROVIDER=openai`, `gpt-4o-mini`). |
| **Gmail API v1** | `backend/src/services/gmail.ts` | OAuth 2.0 Refresh Token | Enforces `OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS` allowlist; records `provider_message_id` and `accepted_by_provider`. |
| **n8n Cloud** | `backend/src/services/pipeline.ts` | `N8N_WEBHOOK_URL` | Importable blueprint in `n8n/outreachflow-mvp.workflow.json`. Trial workspaces support webhooks (Public API keys locked on Trial). |
| **HubSpot CRM v3** | `backend/src/services/hubspot.ts` | `HUBSPOT_ACCESS_TOKEN` | Optional contact search & duplicate-safe upsert by email (`api.hubapi.com`). |

All credentials are read from environment variables and never stored in source control.
