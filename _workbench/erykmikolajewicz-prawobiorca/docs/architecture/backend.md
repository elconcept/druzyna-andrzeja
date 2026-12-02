# Backend

## 1. Introduction

The API and Taskiq worker share the Python code in `apps/core`. `apps/extraction` parses PDFs, `apps/embedding` serves the embedding model, and OVMS or Vertex AI serves the LLM. See the [system overview](architecture.md) for layout and deployments and the [frontend guide](frontend.md) for the Vue app.

---

## 2. Services and Communication

`core` owns business logic. Separate services handle extraction, embeddings and LLM inference.

```mermaid
flowchart TD
    Browser["Browser"]
    Ingress["nginx / Ingress"]
    Frontend["web<br/>(Vue SPA served by nginx)"]
    Core["core<br/>(Auth, Cases, Files, Search Engine)"]
    Worker["Taskiq Worker<br/>(File Preparator / Chunking / Indexing,<br/>Application Generation)"]
    Embeddings["embedding<br/>(OpenVINO Model Server)"]
    Extraction["extraction"]
    LLM["llm"]
    DB[("PostgreSQL + pgvector<br/>(Metadata, Chunks, Task Queue)")]
    Storage[("Object Storage<br/>RustFS (on-premise) / GCS (cloud)")]

    Browser --> Ingress
    Ingress -->|"/"| Frontend
    Ingress -->|"/api"| Core
    Core -->|Dispatches Task| DB
    Core -->|Generates Query Embed| Embeddings
    Core -->|Vector & Relational DB| DB
    Core -->|"Generates presigned upload/download URL"| Storage
    Browser -->|"Uploads/downloads file directly<br/>(presigned URL, bypasses Core)"| Storage
    DB -->|Consumes Task| Worker
    Worker -->|Batch Embed| Embeddings
    Worker -->|extract text| Extraction
    Worker -->|Drafts application| LLM
    Worker -->|"Reads / writes file bytes"| Storage
```

### 2.1. `core` (Main API & Taskiq Worker)

**API.** FastAPI handles authentication, authorization, profiles, cases (*Sprawy*) and document metadata such as filenames, upload status and permissions. It issues S3 presigned POST and GET URLs so the browser transfers files directly with object storage. For synchronous search, the API requests one query vector from `embedding` and compares it in PostgreSQL with `pgvector`. AI assistants use the [MCP server and OAuth](#36-mcp-server-and-oauth) at `/api/mcp`.

**Document preparation.** Confirming an upload marks the document in progress and inserts its Taskiq job into PostgreSQL in one transaction. The worker reads the file from storage, sends it to `extraction` and recovers articles or paragraphs and their chapter breadcrumbs from the text. It splits units into chunks, requests batch vectors from `embedding` and saves vectors and status directly in PostgreSQL. See [legal document parsing](legal_documents_parsing.md).

If `extraction` or `embedding` is unavailable, the worker retries up to 3 times. After the last failure it marks the document failed and the user can retry. A document that crashes the worker 3 times also fails.

**Application generation.** The API saves the application (*wniosek*) as `IN_PROGRESS` and queues its job in one transaction. It returns immediately and the frontend polls for status. The worker drafts the text with `llm`, renders a DOCX, saves it in object storage and marks the application generated. It retries up to 3 times if `llm` is unavailable. The last failure or exceeding the delivery limit marks the application failed. See the [AI module](../ai.md).

### 2.2. `embedding`

OpenVINO Model Server (OVMS) serves the int8 Polish retrieval model `sdadas/mmlw-retrieval-roberta-large-v2` directly on CPU in every environment. Its stateless, OpenAI-compatible `/v3/embeddings` endpoint accepts single texts and batches. The image includes the OpenVINO export, so startup needs no model download, conversion or volume.

A separate service keeps tensor computation and model memory out of the API process. Query traffic and document ingestion can scale independently, including on high-CPU or GPU instances. On GCP, two Cloud Run services use the same image, scale to zero and use `--ingress=internal`. The separate batch instance keeps document ingestion from competing with user queries.

| Service | Caller and resources | Deployment |
| --- | --- | --- |
| `embedding` | `core` API, 2 CPUs and 2 inference threads. The first query after an idle period waits roughly 10–20 s for startup. | `scripts/cloud/deploy_embedding.sh` |
| `embedding-batch` | Taskiq worker only, 8 CPUs and 8 inference threads. Background jobs absorb the cold start. Billing covers request time. | `scripts/cloud/deploy_embedding_batch.sh`. The worker overrides `EMBEDDING_SERVICE_URL` and `EMBEDDING_SERVICE_BATCH_SIZE`. |

### 2.3. `extraction`

Docling analyzes PDF layout and returns structured JSON. The stateless image includes CPU-only PyTorch and the layout, TableFormer and RapidOCR models. It loads them before reporting healthy.

On GCP, `scripts/cloud/deploy_extraction.sh` deploys the service to Cloud Run with `--ingress=internal`, restricting callers to the VPC. Only the Taskiq worker calls it, over HTTPS at `EXTRACTION_SERVICE_URL`. Cloud Run scales to zero and bills during requests. A cold start adds roughly 30 s to a background job. On-premises deployments keep one dedicated container running.

### 2.4. `llm`

The worker uses the OpenAI-compatible chat completions API to draft DOCX applications (*wnioski*) and generate regulation descriptions for semantic search. See the [AI module](../ai.md).

- On GCP, Vertex AI serves Gemini 3.5 Flash-Lite (`google/gemini-3.5-flash-lite`) in the `eu` multi-region. Processing stays in the EU and billing is per token. The worker uses its Workload Identity OAuth token (`LLM_SERVICE_USE_GOOGLE_AUTH=true`) without a separate LLM deployment.
- On the club's k3s server (`deploy/overlays/onprem`), OVMS serves Qwen 3.6 35B A3B (`OpenVINO/Qwen3.6-35B-A3B-int4-ov`, about 3B active parameters). On first start it downloads the model from Hugging Face into a persistent volume. Restarts reuse it.
- Locally, `apps/core/scripts/dev.py` and the kind cluster (`components/self-hosted`) serve the smaller, dense Qwen 3.5 9B (`OpenVINO/Qwen3.5-9B-int4-ov`).

Every environment runs OVMS on CPU (`--target_device=CPU`). Server processors usually have no integrated GPU or only a weak Xe-LP one. On an i7-13650HX, the CPU has about 3.4 times the peak compute of its 16 EU iGPU, and both share the same memory bandwidth. Int4 weights already use the CPU's INT8 instructions (AVX-VNNI) through dynamic quantization. Int8 weights processed prompts at the same speed and generated tokens 23% slower, using 3 GB more RAM.

---

## 3. Key Architectural Decisions & Patterns

### 3.1. Monolith for Core Business (`core`)

One codebase keeps documents and cases together. Separate domain entities and use cases from framework and infrastructure details such as database connections. These boundaries leave room to split modules if the team grows.

### 3.2. Asynchronous Job Processing with Taskiq

Taskiq integrates with FastAPI and async Python and serializes task arguments. The custom broker (`infrastructure/tasks/broker.py`) stores jobs in the main PostgreSQL database, so it needs no separate service.

- **Transactional dispatch**: the job is inserted into `task_messages` in the same transaction as its status change, so it exists only if that change is committed.
- **Wake-up**: `NOTIFY` wakes a worker immediately. Workers also poll every `TASK_POLL_INTERVAL_SECONDS` for jobs queued while no worker was listening.
- **Claiming**: a worker claims a row with `SELECT ... FOR UPDATE SKIP LOCKED` and a lease of `TASK_LEASE_SECONDS`, so concurrent workers never take the same job. It renews the lease every `TASK_HEARTBEAT_SECONDS`. If the worker crashes, the lease expires and the job is delivered again.
- **Acknowledgement**: the row is deleted only after the job has been executed.
- **Delayed retries**: for `ServiceUnavailable`, `SmartRetryMiddleware` resends the job with a `delay` label. The broker stores it with `locked_until`, so it is not claimed earlier.
- **Poison messages**: each delivery is counted and passed in the `delivery_attempt` label. Above the limit, the job marks the document or application failed instead of processing it.

### 3.3. Compute Decoupling (Embeddings & Extraction)

Dedicated services run CPU/GPU-intensive OCR and vector generation. This isolates the main API from indexing load.

### 3.4. Resource-Oriented API Paths

Use the first segment after `/api` for the resource, such as `/api/regulations`, `/api/cases`, `/api/organizations` or `/api/application-templates`. Keep child resources under their parent (`/api/cases/{caseId}/applications`). One ingress prefix can then route a module elsewhere.

- Pass visibility in the query or body, such as regulation `scope` (`PUBLIC` or `PRIVATE`). Keep roles and owners out of paths such as `/api/admin/...` or `/api/user/...`.
- Pass the `Caller` (user ID, privileges and client IP address) to the use case. It loads the owner and checks the policy in `domain/services`, such as `regulation_access.py`. The global handlers map `LoginRequired` and `AccessForbidden` from `domain/exceptions/access.py` to `401` and `403`. Requests for another user's private resource return `404` to conceal its existence.
- For organization filters, `get_organization_filter` in `framework/dependencies/organizations.py` parses `organizationId` and `suborganizationId` into `OrganizationFilter`.
- `GET /api/application-templates/published` serves signed-in users a reduced `PublishedApplicationTemplate` without AI instructions. Template management requires administrator access.

### 3.5. Usage Limits

[Application logic](../app_logic.md#24-usage-limits) gives the prices, budgets and thresholds. PostgreSQL shares counters across `core` replicas in all environments.

**Charging.** `PaidOperation`, `UsageTariff` and `resolve_budgets` (`domain/services/usage.py`) determine who pays. Requests with `Caller.mcp_client_id` draw from the shared monthly MCP budget. Direct administrator requests are free. Signed-in users draw from their account. Guests draw from both their IP budget and the shared guest budget.

Each `UsageBudget` has a `BudgetPeriod` (`DAILY` or `MONTHLY`). `get_budget_start` supplies the first day as the key in `usage_budgets`. `Retry-After` runs to the start of the next period. The use case calls `UsageCharger` (`application/services/usage.py`) when it incurs the cost, for example when template search embeds a query. `UsageLimitExceeded` returns `429`, `Retry-After` and either `ANONYMOUS_USAGE_LIMIT_EXCEEDED` or `ACCOUNT_USAGE_LIMIT_EXCEEDED`.

`UsageBudgetsRepository.spend` charges the budget row with one `INSERT ... ON CONFLICT DO UPDATE ... WHERE spent + price <= limit`. Concurrent requests cannot overspend. Both guest charges share a transaction, so a rejected shared charge rolls back the IP charge. The scheduling transaction charges for background work. If the worker marks a job failed, that transaction refunds the owner's account for the current day.

**Configuration.** `UsageCharger` reads the single `usage_tariff` row through `UsageTariffRepository` in the charging transaction. Administrators use `GET`/`PUT /api/usage-tariff` to read and update it. For a new operation, add a `PaidOperation` and a price column. Change `resolve_budgets` for a different payer or per-account limits. Per-token billing would need a `UsageCharger` method that accepts an amount.

**Login and registration.** `AttemptLimiter` (`application/services/attempts.py`) reserves capacity per key and fixed time window in `attempts`. A conditional upsert enforces the limit across replicas. `TooManyAttempts` returns `429` with `TOO_MANY_ATTEMPTS`. Login keys combine a hashed username with the IP address. The reservation commits before password verification, so verification holds no transaction or database lock. Pending requests count toward the limit. A successful login releases its reservation in the original window when the session transaction commits. Failed or interrupted requests keep their slots until the window ends. Registration reserves per IP until expiry.

**Client address.** `get_client_ip` (`framework/dependencies/client_address.py`) uses `X-Forwarded-For` with `APP_TRUSTED_PROXIES_COUNT` counted from the right. The count is 2 behind GKE Ingress, 1 behind the kind nginx gateway and 0 for a direct connection, so an address sent by the client is never trusted. IPv6 addresses are reduced to their `/64` network. `ApplicationSettings` (`APP_*`) holds attempt limits and proxy count.

At startup, the worker runs `DeleteExpiredLimits` to remove expired attempt windows and past budget periods, keeping the current month.

### 3.6. MCP Server and OAuth

The remote MCP server lets an administrator search and read acts from an AI assistant. Each tool uses the identity from the access token and follows the API's document access rules. See [application logic](../app_logic.md#37-mcp-clients-view).

* FastAPI delegates the exact transport and protected-resource metadata paths to the Starlette app in `framework/mcp/server.py` (official `mcp` SDK). The transport checks the host and any supplied origin against `OAUTH_PUBLIC_URL`. Stateless JSON responses let any `core` replica handle requests without SSE or sticky sessions. `init_mcp_server` starts its session manager in the `core` lifespan.
* `search_regulations` finds acts by topic and returns their IDs. Given an act ID, `get_regulation_details` returns its metadata and `search_regulation` finds relevant provisions. Both searches draw on the shared monthly MCP budget.
* `get_regulation_toc` returns a paginated list of headings, section IDs and available summaries in document order. `get_regulation_section` reads a full provision by section ID or citation (e.g. `Art. 108` or `§ 7`). If a citation occurs more than once, the tool returns the matching headings and IDs.
* **Authorization server in `core`**: OAuth 2.1 authorization code flow with PKCE (`S256` only), required by remote connectors of Claude:
  * `GET /.well-known/oauth-protected-resource/api/mcp` (served by the SDK) points to the authorization server, `GET /.well-known/oauth-authorization-server` (`framework/api/endpoints/well_known.py`) describes it. Both paths are routed to `core` by the ingress, next to `/api`. The public URL comes from `OAUTH_PUBLIC_URL`.
  * `GET /api/oauth/authorize` validates the client, the redirect URI and the requested MCP resource and redirects to the `/oauth/consent` page of the frontend. The page reads the client name from `GET /api/oauth/consent` and, after the administrator allows the access, gets the redirect with a single-use code (60 s) from `POST /api/oauth/consent`.
  * `POST /api/oauth/token` (form, `client_secret_post` or `client_secret_basic`) exchanges the code for an opaque access token (1 h) and a refresh token (30 days, rotated on each refresh). Errors follow RFC 6749 (`invalid_client`, `invalid_grant`).
* Administrators create clients at `/api/oauth-clients`. Dynamic registration is disabled. `oauth_clients`, `oauth_authorization_codes` and `oauth_tokens` store only SHA-256 hashes of secrets, codes and tokens. Management and consent check the current administrator role in the database. Codes and tokens carry the authorized resource URL. Code exchange requires it. A refresh inherits it when omitted. Tokens issued without a resource require new consent. Deleting a client deletes its tokens. Tokens work only while the user remains an administrator. `OAUTH_REDIRECT_URIS` lists allowed redirects. A loopback URI for Claude Code can match any port.
* **Clean-up**: the worker deletes expired codes and tokens on startup (`DeleteExpiredOAuthGrants`).

---

## 4. Core Architecture

Each Python service in the repository follows **Clean Architecture** principles, enforcing strict inward-pointing dependency rules.

```mermaid
flowchart TB
    subgraph Framework["Framework (FastAPI, Taskiq Workers)"]
        subgraph Infrastructure["Infrastructure (DB Repos, HTTP Clients, Storage)"]
            subgraph Application["Application (Use Cases, DTOs, Ports)"]
                Domain["Domain (Entities, Value Objects)"]
            end
        end
    end
```

### 4.1. Layers

#### `../../apps/core/src/core_service/domain`

Domain code has no dependencies on outer layers or external frameworks.

- **Entities** own identity, state and transition rules. `Regulation` governs preparation and descriptions. `ApplicationTemplate` governs upload, drafts, publication, fields and values. `Application` governs generation. `User` is an entity as well. Regulations and templates share AI description transitions through `Describable`. Invalid transitions raise domain exceptions. Cases, case documents and organizations use DTOs directly because they have no domain rules here.
- **Value objects** normally use frozen structures without identity. Pipeline structures stay mutable: the parser builds `LegalUnit` incrementally, and `RegulationSection` and `SectionChunk` receive numbers after filtering and vectors after embedding. Generating IDs up front links chunks to sections on save.
- **Services**: Pure business algorithms and domain rules.
- **Exceptions**: Domain-specific error definitions.

#### `../../apps/core/src/core_service/application`

Use cases coordinate workflows such as `CreateAccount`, `PrepareRegulation` and `SearchRegulation`.

- For a write, load the entity with `get_for_update` (`SELECT ... FOR UPDATE`), call the entity method and `save` it in the same transaction. Concurrent requests see the previous committed change.
- For lists, details and search, read representations directly from the repository.
- DTOs define inputs and outputs. Ports in `application/ports` use `typing.Protocol` to define contracts for repositories, storage, scheduling, LLM writers, embedders and other external APIs. Infrastructure implements these contracts.

#### `../../apps/core/src/core_service/infrastructure`

Infrastructure adapters implement `application/ports`. Include the technology in the class name to distinguish an adapter from its port, as in `S3RegulationsStorage`, `LlmApplicationWriter` and `HttpTextsEmbedder`.

- **Relational DB.** SQLAlchemy manages repositories, pools and schemas. `map_imperatively` in `relational_db/schemas` maps plain entity and representation dataclasses to the same tables, keeping SQLAlchemy outside the domain. `save` flushes changes and returns a fresh representation when needed. Adapter methods take the port's `AsyncSession` (`application/ports/relational.py`). Narrow it to the SQLAlchemy session in the first statement with `sqla_session` (`infrastructure/relational_db/session.py`). This lets `ty` check port conformance.
- **External Clients**: HTTP/gRPC clients communicating with external services (`embedding`, `extraction`).
- **Errors of external services**: adapters (HTTP clients, LLM, object storage) map connection errors and `5xx`, `408` and `429` responses to `ServiceUnavailable` (`shared/exceptions.py`), which the worker retries; other `4xx` responses become `ServiceRequestRejected` and fail the task without retries (`infrastructure/service_errors.py`).
- **Object Storage**: a single S3-protocol adapter (`aiobotocore`), reused unchanged against RustFS on-premise and against Google Cloud Storage's S3-interoperability endpoint in the cloud. A separate "presign" client, pointed at a public endpoint URL, keeps presigned URLs handed to the browser reachable even when the internal endpoint isn't.

#### `../../apps/core/src/core_service/framework`

The framework wires dependencies and exposes the application through FastAPI and Taskiq.

- FastAPI routes and middleware handle requests, responses and serialization.
- Taskiq workers register tasks. They obtain use cases through `TaskiqDepends` in `framework/dependencies/workers.py`, so tests can override them as they do in FastAPI.

#### `../../apps/core/src/core_service/shared`

Keep common configuration, logging and base exceptions here. Put constants in their owning layer. Keep task names near their users in `infrastructure/tasks` and delivery limits in use cases. For constants shared within a layer, use its `consts.py`, such as `domain/consts.py` for field lengths, `infrastructure/consts.py`, or `framework/consts.py` for cookies. Use settings for values that vary by deployment, such as LLM prices.

---

## 5. Import Rules

[import-linter](https://import-linter.readthedocs.io/) enforces these rules (`[tool.importlinter]` in `apps/core/pyproject.toml`). CI runs it via `just check-backend`, and the pre-commit hook runs it locally.

- **Layers**: `framework` > `infrastructure` > `application` > `domain` > `shared`. A layer may import only the layers below it. `framework` is the assembly root that wires the dependencies. `shared` should not depend on domain or infrastructure specifics.
- **Framework independence**: `domain` and `application` must not import, even indirectly, technical libraries such as `fastapi`, `sqlalchemy`, `taskiq`, `httpx2`, `aiobotocore`, `jwt` or `bcrypt`. Pydantic is allowed. Known violations waiting for a fix are listed in `ignore_imports`.

The packages have no `__init__.py` files (`core_service` is a namespace package, built with `namespace = true` of `uv_build`).
