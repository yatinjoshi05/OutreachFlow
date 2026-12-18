# Contributing to OutreachFlow

Thank you for your interest in OutreachFlow!

## Local Development Setup

1. Clone the repository and copy `.env.example` into your local environment configuration.
2. Install frontend dependencies:
   ```powershell
   cd frontend
   npm.cmd ci
   ```
3. Run backend checks and tests (Node.js 24+, zero external npm runtime dependencies):
   ```powershell
   cd backend
   npm.cmd run build
   npm.cmd test
   ```
4. Build the frontend:
   ```powershell
   cd frontend
   npm.cmd run build
   ```

## Pull Request Guidelines

- Keep all secrets, `.env` files, and local `.db` files out of commits.
- Ensure `backend` (`npm run build && npm test`) and `frontend` (`npm run build`) pass before opening a PR.
- Preserve context isolation and human-in-the-loop approval safeguards.
