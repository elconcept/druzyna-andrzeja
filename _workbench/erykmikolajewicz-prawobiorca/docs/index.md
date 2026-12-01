# Prawobiorca documentation

## What is Prawobiorca?

Prawobiorca helps students find legal acts, manage cases and draft DOCX applications with AI. Search by description to find an act, then open it to search its provisions. Find published application templates by name or use AI-assisted search. The backend services and Vue frontend share one repository.

---

## What will you find in this documentation?

- [Application logic](app_logic.md) covers user roles, searches, cases and document generation.
- [AI / LLM service](ai.md) covers models, templates and DOCX generation.
- [Workflow](workflow.md) explains branches and commit conventions.
- [CI/CD](ci_cd.md) covers checks, releases, deployment and pipeline maintenance.
- [Architecture](architecture/architecture.md) describes the system, repository and deployment environments.
- [Backend](architecture/backend.md) covers services, background jobs, API conventions and Clean Architecture.
- [Frontend](architecture/frontend.md) covers the Vue stack, layout and development commands.
- [Testing](tests/tests.md) explains test conventions and links to the [manual E2E scenario](tests/manual_e2e_test.md).

---

## Working on documentation

Write documentation in English under `docs/`. Copy Polish UI labels, legal examples and code identifiers exactly. Add new pages to `zensical.toml` and update links when you change headings.

From the repository root, install the tools and start the preview.

```bash
uv sync --locked
uv run zensical serve --dev-addr 127.0.0.1:8001
```

Open [http://127.0.0.1:8001](http://127.0.0.1:8001). The preview reloads as you edit the documentation.
Port `8001` lets it run alongside the backend on port `8000`. Stop it with `Ctrl+C`.

Before submitting changes, run the same strict build as CI.

```bash
uv run zensical build --clean --strict
```

Zensical writes the site to `site/`. Git ignores this directory. The [Docs workflow](ci_cd.md#documentation-docsyml) checks relevant PRs and publishes after a push to `main`.

---

## Need Support?

For questions about the project, email eryk.mikolajewicz@gmail.com.
