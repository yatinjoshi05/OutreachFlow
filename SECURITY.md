# Security Policy

OutreachFlow is a **demonstration-ready single-user MVP** intended for local evaluation (`127.0.0.1`).

- **Credential Handling**: Never commit `.env` files, API keys, OAuth refresh tokens, or SQLite databases containing personal records. Use `.env.example` as a template for local environment variables.
- **Disclosed Limitations**: See [docs/SECURITY.md](./docs/SECURITY.md) and [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) for implemented controls and known production-readiness gaps.
- **Reporting Issues**: Please open a GitHub issue for non-sensitive bugs or contact the repository maintainer directly for security concerns.
