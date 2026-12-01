# Application Architecture

## 1. Introduction and System Overview

Prawobiorca uses semantic vector search to find legal acts and their provisions. Signed-in users can manage documents and cases and draft applications.

The backend and frontend share one repository.

- [Backend](backend.md) covers services, background jobs, API conventions, Clean Architecture layers and import rules.
- [Frontend](frontend.md) covers the Vue stack, project layout, API integration and development commands.

## 2. Repository Layout

- `apps/` – deployable applications, each built into its own container image: `core` (main API and Taskiq worker), `extraction`, `embedding` and `web` (frontend).
- `deploy/` – Kubernetes manifests: a shared Kustomize base with overlays for GCP, the local kind cluster and E2E.
- `scripts/` – scripts for running the application locally and deploying it to the cloud.
- `docs/` – this documentation.

When a second application needs shared code such as the generated API client, move it to `packages/` next to `apps/`.

## 3. System Components

The system combines a modular monolith for core business logic with specialized services for compute-heavy tasks.

| Component | Role |
| --- | --- |
| `web` | Vue single-page application, built into static assets and served by nginx. |
| `core` API | Authentication, cases, documents, search and application generation requests, and the MCP server for AI assistants. |
| `core` Taskiq worker | Background document processing, indexing and application generation. |
| `embedding`, `extraction`, LLM inference | Text embeddings, PDF text extraction and AI-generated content. |
| PostgreSQL + pgvector | Application data, search vectors and the background task queue. |
| Object storage | Uploaded documents and generated files, stored in RustFS locally or Google Cloud Storage in the cloud. |

```mermaid
flowchart TD
    Browser["Browser"]
    Ingress["nginx / Ingress"]
    Frontend["web (Vue SPA)"]
    Backend["Backend API and worker"]
    Compute["Embedding, extraction and LLM inference"]
    DB[("PostgreSQL + pgvector")]
    Storage[("Object storage")]

    Browser --> Ingress
    Ingress -->|"/"| Frontend
    Ingress -->|"/api"| Backend
    Backend --> Compute
    Backend --> DB
    Backend --> Storage
    Browser -->|"File upload/download via presigned URLs"| Storage
```

The browser calls `core` under `/api`. For file transfers, the API issues URLs so the browser can read and write directly to object storage. The worker handles indexing and generation in the background. See [service responsibilities](backend.md#2-services-and-communication) and [frontend API integration](frontend.md#5-api-integration).

## 4. Deployment Environments

- **Cloud (GCP / Google Cloud Platform)**: containerized workloads, with scale-to-zero for compute services to limit resource use when idle.
- **Local**: the same workloads in a [kind](https://kind.sigs.k8s.io) cluster, with PostgreSQL, RustFS and the compute services running inside it. E2E tests use a second, disposable cluster.

The ingress serves the stateless frontend at `/` and routes API requests to `core`, which issues session cookies.

### Manifests (`deploy/`)

`scripts/deploy.py` deploys each environment from the same Kustomize structure.

- `base/` – portable Kubernetes shared by all environments: `core`, `core-worker`, the migrations Job, `web` and PostgreSQL. It contains nothing specific to GKE.
- `overlays/gcp` – GKE patches (Secret Manager CSI volume, service account, spot nodes, Ingress with managed certificates) and the Cloud Run, Vertex AI and Cloud Storage configuration.
- `overlays/kind` – shared by the kind environments: an nginx gateway on `localhost:8080`, RustFS on `localhost:9000`, `embedding`, `extraction`, the LLM on CPU and a test `Secret`.
- `overlays/local` – `kind` with PostgreSQL and RustFS data in the Podman volumes of `just dev`, mounted into the cluster node by `scripts/local/run.py`.
- `overlays/e2e` – `kind` with `extraction` and the LLM scaled to zero, plus the seed Job.
- `kind/cluster.yaml` – the kind cluster: host ports 8080 and 9000, and the host directory with LLM models.

All environments share these conventions.

- Use `prawobiorca/<app>` in manifests without a registry or tag. The deployment script replaces each name.
- Generate the `core-config` ConfigMap from `config.env` files. Overlays override individual keys. The content hash in its name triggers a pod rollout when values change.
- Mount secrets as files under `/mnt/secrets-store`. GCP uses Secret Manager. Other environments use a Kubernetes `Secret`. Keep secrets out of environment variables.

To deploy to another Kubernetes cluster, add an overlay on `base/` and reuse the service definitions in `overlays/kind`.

See [CI/CD](../ci_cd.md) for deployment workflows, [Backend](backend.md) for service-specific deployment details, and [Frontend](frontend.md#6-build-and-deployment) for the frontend container and routing.
