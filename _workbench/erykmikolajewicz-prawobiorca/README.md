# Prawobiorca

The WMS_DEV science club at the Wrocław University of Science and Technology develops [Prawobiorca](https://www.prawobiorca.pl) to help students assert and defend their rights.

Describe a legal issue in your own words to find relevant acts. Open an act to search its provisions. Both searches match the meaning of your query.

With an account, you can:

- Create cases and pin relevant regulations to them.
- Find published application templates by name or use AI to search their descriptions.
- Generate a DOCX application with AI from a template and your case data.
- Upload your own regulations and search them like public ones.

The team plans a **Dean's Office Simulator** so students can practice before visiting the counter.

## Repository Layout

- `apps/core/` - main API (FastAPI) and the Taskiq worker handling document processing.
- `apps/extraction/` - extracts structured text from PDFs.
- `apps/embedding/` - OpenVINO Model Server image with the embedding model baked in.
- `apps/web/` - Vue 3 frontend application.
- `deploy/` - Kubernetes manifests: a shared Kustomize base with overlays for GCP, the club's on-premises k3s server, the local kind cluster and E2E.
- `scripts/` - helper scripts for running the app locally and deploying it to the cloud.
- `docs/` - developer documentation.

## How to Contribute

1. Clone the project. Install the dependencies, preferably with [uv](https://docs.astral.sh/uv/).
    ```sh
    uv sync --all-groups
    ```
    Install [just](https://just.systems) `1.38` or newer to run project tasks.

2. Install the frontend dependencies with Node `^26.13.0` and pnpm `11.24.0`. Use `corepack enable` to set up pnpm.
    ```sh
    cd apps/web
    pnpm install
    ```
    See the [frontend README](apps/web/README.md) for development commands.

3. Enable the commit hook.
    ```sh
    git config core.hooksPath .githooks
    ```

4. Read the workflow and commit format, then the architecture and coding rules in the [developer documentation](https://erykmikolajewicz.github.io/prawobiorca/). For preview and build commands, see [Working on documentation](docs/index.md#working-on-documentation).
5. Develop and test your change on a feature branch.
6. Push the branch and ask **Eryk Mikołajewicz** for a code review.

## Running the Application

Install **Podman**, **kind** and **kubectl**, then start a local [kind](https://kind.sigs.k8s.io) cluster.

```sh
just run-locally
```
The command creates the `prawobiorca` cluster if needed, builds all service images, loads changed images and deploys the app. The LLM runs on CPU.

On first run, the cluster loads about 4.5 GB of images. The LLM downloads its model, Qwen 3.5 9B (about 6 GB), to `.llm-models` in the background and needs about 8 GB of RAM.

The cluster and `just dev` share the Podman volumes `pg-data` and `rustfs-data` for the database and object storage. Stop one mode before starting the other. The scripts enforce this.

The nginx gateway serves these endpoints at [http://localhost:8080](http://localhost:8080).

- [http://localhost:8080/](http://localhost:8080/) - the frontend application
- [http://localhost:8080/api](http://localhost:8080/api) - the API
- [http://localhost:8080/docs](http://localhost:8080/docs) - the Swagger documentation
- [http://localhost:8080/openapi.json](http://localhost:8080/openapi.json) - the OpenAPI schema
- [http://localhost:8080/storage/](http://localhost:8080/storage/) - the object storage

The object storage is also available directly on [http://localhost:9000](http://localhost:9000).

- `just run-locally-down` stops the cluster and keeps its data.
- `just run-locally-reset` deletes the cluster and preserves the database, object storage and downloaded LLM models.

### Initialize databases

Forward the database and compute service ports so the host can reach them, then initialize the database.

```sh
kubectl --context kind-prawobiorca port-forward service/postgres 5432:5432 &
kubectl --context kind-prawobiorca port-forward service/embedding 8081:8080 &
kubectl --context kind-prawobiorca port-forward service/extraction 8082:8080 &
just init-db
kill %1 %2 %3
```
`just init-db` reads `apps/core/.env` (see `apps/core/.env.example`). PDF extraction can take a while.

## Development Mode

Run the backend and frontend from source for hot reload.

Build the compute service images before the first run and after changing them.

```sh
just build-embedding
just build-extraction
```

Start the backend.

```sh
just dev
```
`just dev` starts Postgres, RustFS, embedding, extraction and LLM containers, then runs migrations. The Taskiq worker and the API reload on code changes. The API listens at [http://localhost:8000](http://localhost:8000). Configuration comes from `apps/core/.env` (see `apps/core/.env.example`).

In a second terminal, start the frontend.

```sh
cd apps/web
pnpm dev
```
The Vite dev server runs on [http://localhost:5173](http://localhost:5173) and proxies `/api` to the backend.
