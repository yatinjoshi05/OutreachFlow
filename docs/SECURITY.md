# Security Architecture & Controls

## Implemented Controls

1. **SSRF & DNS Rebinding Guard (`backend/src/services/research.ts`)**:
   - Restricts protocols to `http:` and `https:`.
   - Blocks loopback (`127.0.0.0/8`, `::1`), private RFC1918 ranges, link-local / cloud metadata (`169.254.169.254`), and resolves DNS prior to fetch.
   - Caps redirects at 3 hops (each re-validated), timeout at `8s`, and body size at `256 KB`.
2. **Three-Way Context Isolation (`backend/src/services/context.ts`)**:
   - Separates prospect context, customer-facing product context, and internal engineering/system context.
3. **Pre-Approval Quality Validator (`backend/src/services/validator.ts`)**:
   - Blocks unresolved template placeholders (`[Your Name]`, `[Company Name]`, `[Insert]`) and internal infrastructure leaks (`NVIDIA`, `OAuth2`, `SQLite`, `webhook`) before approval.
4. **Delivery Safeguards (`backend/src/services/pipeline.ts`)**:
   - Enforces `status === 'approved'` (`HTTP 409` otherwise), idempotency checks, `suppression_list`, and `OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS`.
   - Never marks failed webhook/provider attempts as `sent`.

## Disclosed MVP Security Limitations

See [LIMITATIONS.md](./LIMITATIONS.md) for the full list of unresolved production-readiness gaps (no multi-user auth, wildcard CORS, unauthenticated `POST /api/events/provider`, missing security headers/rate limiting).
