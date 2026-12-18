# Architecture Diagrams (Generated with Archify)

All diagrams in this directory were generated from source-backed specifications in [`source/`](./source/) using [Archify](https://github.com/tt-a1i/archify).

| Diagram | Interactive HTML | Static SVG | Source | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **System Architecture** | [system-architecture.html](./system-architecture.html) | [system-architecture.svg](./system-architecture.svg) | [system-architecture.json](./source/system-architecture.json) | Frontend, REST API, SQLite, Research, AI, and external integrations |
| **End-to-End GTM Workflow** | [workflow.html](./workflow.html) | [workflow.svg](./workflow.svg) | [workflow.json](./source/workflow.json) | Prospect intake through human approval, delivery, and CRM sync |
| **AI Research & Personalization** | [ai-pipeline.html](./ai-pipeline.html) | [ai-pipeline.svg](./ai-pipeline.svg) | [ai-pipeline.json](./source/ai-pipeline.json) | SSRF fetcher, 3-way context isolation, evidence map, and validator |
| **Approval & Delivery Flow** | [delivery-flow.html](./delivery-flow.html) | [delivery-flow.svg](./delivery-flow.svg) | [delivery-flow.json](./source/delivery-flow.json) | Approval gate (`409`), idempotency, Gmail/n8n dispatch, and `failed` handling |
| **External Integrations** | [integrations.html](./integrations.html) | [integrations.svg](./integrations.svg) | [integrations.json](./source/integrations.json) | NVIDIA NIM, OpenAI fallback, Gmail OAuth2, n8n Cloud, and HubSpot |
| **Security & Trust Boundaries** | [security-boundaries.html](./security-boundaries.html) | [security-boundaries.svg](./security-boundaries.svg) | [security-boundaries.json](./source/security-boundaries.json) | Implemented SSRF/context/approval guards and disclosed MVP limitations |
