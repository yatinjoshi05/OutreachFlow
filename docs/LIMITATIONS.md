# Known Limitations & MVP Scope

OutreachFlow is a **demonstration-ready single-user MVP**, not a hardened multi-tenant production SaaS.

## Architectural & Security Limitations

1. **No Multi-User Authentication or RBAC**: Designed for local single-user operation (`127.0.0.1`); API endpoints do not enforce user sessions or tenant isolation.
2. **Wildcard CORS Policy**: The local HTTP server currently sets permissive CORS headers for local development.
3. **Unauthenticated Provider Event Callback**: `POST /api/events/provider` does not yet verify HMAC signatures or shared webhook secrets.
4. **Missing HTTP Hardening & Rate Limiting**: No `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, or per-IP rate limiting middleware.
5. **On-Demand Reply Checking Only**: Gmail reply inspection runs via `POST /api/prospects/:id/check-replies`; automated Gmail Pub/Sub push webhooks for real-time bounces/replies are not configured.
6. **Local SQLite Storage**: `node:sqlite` (`database/outreachflow.db`) is suitable for single-node demos, not horizontal scaling.
7. **n8n Trial Plan Constraint**: n8n Cloud Trial workspaces support live webhook triggers, while programmatic n8n Public API keys require a paid plan.
