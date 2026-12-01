# Library Overview

This page explains why selected libraries were chosen and compares the alternatives, for example the choice of the Postgres driver. Choices of services, such as Postgres itself, are explained in [external services](external_services.md). See `pyproject.toml` for library versions, and document the reason for using an older major version.

---

## Required dependencies

Include these libraries in production releases.

### Alembic

Alembic manages [SQLAlchemy](#sqlalchemyasyncio) migrations. The application image includes it so the same image can run `alembic upgrade head`. Tests also use it to create tables and schemas.

---

### asyncpg

The [FastAPI](#fastapi) app uses async Postgres connections. The team chose `asyncpg` for its benchmark performance because the app reads the database frequently. `psycopg3` was also considered: its sync and async APIs could simplify operations such as `alembic` migrations, but performance mattered more. [SQLAlchemy](#sqlalchemyasyncio) keeps a future driver change manageable.

Each connection belongs to the event loop that created it. Application code and [integration tests](../tests/integration.md#isolation-and-database-lifecycle) must share a loop.

---

### bcrypt

`bcrypt` hashes passwords and resists brute-force guessing. The team chose it for security and ease of use. With `hashlib`, the team would have to manage salts to protect against precomputed attacks. The team also considered `passlib` with `argon2` for stronger protection but judged the extra hashing time unnecessary for login.

---

### email-validator

Pydantic uses this optional dependency to validate email addresses.

---

### fastapi

FastAPI supports async request handling, Pydantic validation, Swagger documentation and dependency injection for tests.

The team considered Flask, which needed more plugins and had weaker async support. Django included HTML hosting and a more rigid ORM than these REST services needed.

---

### granian

This Rust HTTP server supports HTTP/2. The team chose it for performance, though Python servers such as hypercorn are easier to debug.

---

### httpx2

The app uses this asynchronous Python HTTP client to call the embedding service.

---

### pgvector

Adds vector support to Postgres.

---

### pydantic-settings

The app centralizes configuration and validates setting types and values with Pydantic. Pydantic is already a dependency, so the added footprint is small. The team did not evaluate alternatives in depth.

---

### pyjwt

PyJWT issues and verifies signed session access tokens. This reference Python implementation has no transitive dependencies. It supports `encode` and `decode` with an explicit list of allowed algorithms.

- `python-jose` covers JWE, JWK and JWS, more than the app needs for symmetric HS256 tokens. Maintenance activity also favored PyJWT.
- `authlib` includes a full OAuth2/OIDC framework. The app issues its own first-party tokens.
- Signing directly with `hmac` and `hashlib` would leave claim validation, constant-time comparison and cryptographic maintenance to the team.

---

### python-multipart

Handles file uploads in [FastAPI](#fastapi).

---

### sqlalchemy\[asyncio\]

SQLAlchemy is a widely used, mature Python ORM with built-in connection pooling and extensive documentation. It takes time to learn, especially where the docs cover both legacy (1.4) and modern (2.x) usage.

The team also considered [Tortoise ORM](https://tortoise.github.io/){target=_blank}, a simpler, less widely used ORM with native async support.

---

### taskiq

Taskiq runs extraction, chunking and embedding in a background worker so requests can return promptly. Its native async support and FastAPI-style dependency injection fit the application. Celery is an established alternative and needs more configuration for asyncio.

The [PostgreSQL broker](backend.md#32-asynchronous-job-processing-with-taskiq) in `apps/core/src/core_service/infrastructure/tasks/broker.py` uses the existing database. The team rejected `taskiq-pg` and `taskiq-postgres` because they rely on `NOTIFY`: jobs could remain undelivered after worker downtime or a crash. The previous list-based Redis broker (`taskiq-redis`) required another stateful service and lost in-flight work on a worker crash.

## Storage Dependencies

### aiobotocore

One native async S3 adapter serves RustFS on-premises and Google Cloud Storage through its S3 interoperability API. Using `google-cloud-storage` would require a sync wrapper and a second adapter. `aiobotocore` uses `botocore` to sign S3 requests and generate presigned URLs.

## Dev/Test Dependencies

Install these libraries for development, testing or debugging. Production runs without them.

---

### complexipy
Calculates the cognitive complexity of Python functions. Used to keep functions readable, see [Coding Rules](coding_rules.md#code-complexity).

---

### granian\[reload\]
An extension of [Granian](#granian) that enables automatic reload when code changes. Used by
`apps/core/scripts/dev.py`, started with `just dev` from the repository root.

---

### zensical
Builds the documentation website.

---

### pytest
Runs Python tests with features beyond the standard `unittest` module. The team did not evaluate other test frameworks.

---

### pytest-asyncio
A [Pytest](#pytest) plugin that runs asynchronous tests and fixtures on an asyncio event loop.
Tests and application code share an event loop so they can use the same asynchronous database connections.
See [Integration tests](../tests/integration.md#isolation-and-database-lifecycle) for the rationale and configuration.

---

### ruff
Lints and formats Python and detects issues such as unused imports.

---

### testcontainers\[postgres\]
Starts database containers for integration tests. Docker has official support. Podman can emulate the Docker API.
