# CI/CD

The two repositories share `.github/workflows/`. Each job checks `github.repository_id` to determine where to run.

| Repository | Role |
| --- | --- |
| `WMS-DEV/prawobiorca` (private, `1120768327`) | Source of truth: development, PRs, CI, dependency audits and mutation tests. |
| `ErykMikolajewicz/prawobiorca` (public, `989302666`) | Receives `main` through the mirror, runs E2E and deploys to GCP. No direct development or pushes. |

## CI (`ci.yml`)

In the source repository, CI runs on PRs targeting `main` and pushes to `main`. The `changes` job selects checks for the affected paths, including shared configuration and workflows.

| Job | Command | Checks |
| --- | --- | --- |
| `backend` | `just check-backend` | Ruff lint/format, complexipy, import boundaries, ty for `core` and `scripts/`, unit tests. |
| `integration` | `just cov` | Unit and integration tests; at least 90% coverage of `apps/core/src`; Alembic/SQLAlchemy schema consistency. |
| `extraction` | `just type-check-extraction`, `just scan-image prawobiorca/extraction docker`, `just test-extraction` | ty, [image vulnerability scan](#image-vulnerability-scan) and integration tests against the service image, built with Buildx and cached in Actions. The local Buildx cache is pruned before the scan to free disk space. Uses the runner's Docker socket. |
| `frontend` | `just check-frontend` | `pnpm check`, type checking, Vitest with coverage thresholds from `vitest.config.ts`. |
| `api-types` | `just api-types` | Regenerated OpenAPI schema and frontend client must match committed files. |
| `workflows` | `just check-workflows` | zizmor security audit and actionlint (official image, pinned by digest in `justfile`). |
| `containers` | `just check-containers` | hadolint for all `Containerfile` files (official image, pinned by digest in `justfile`). |
| `deployment` | `just check-deployment` | Renders `local`, `e2e`, `onprem` and `gcp` to detect broken patches. Runs checkov on the rendered `gcp` manifests with the `deployment` dependency group. The shared base defines security settings for `core`, the worker, `web`, migrations and PostgreSQL. |

When the API changes, commit the output of `just api-types`: `apps/core/openapi.json` and `apps/web/src/api/generated/`. The commit hook regenerates these for changes in `apps/core/src/`.

## Documentation (`docs.yml`)

The workflow runs on PRs targeting `main` and on pushes to `main` when `docs/`, `zensical.toml`, the root `pyproject.toml`, `uv.lock` or the workflow itself changes. It runs `uv run --locked --only-group docs zensical build --clean --strict`. Warnings fail the build.

PRs build with read-only permissions. Pushes to `main` also upload the site and deploy to GitHub Pages through the `github-pages` environment. Separate concurrency groups per ref prevent a PR build from cancelling publication.

See [Working on documentation](index.md#working-on-documentation) for local preview and build commands.

## Audits and mutation tests

`audit.yml` and `mutation.yml` run every Saturday at 04:00 Europe/Warsaw and on demand. The audit also runs on PRs that change dependencies or audit configuration.

- **Audit.** Each of `just audit-backend`, `just audit-frontend` and `just audit-licenses` saves its text output for 30 days, even on failure. Artifacts use `audit-<backend|frontend|licenses>-<run id>-<attempt>`. `just audit-backend` audits the root, `core` and `extraction` projects even when an earlier one fails, and runs `uv audit` with `--no-cache`: uv keeps OSV advisories in its cache indefinitely, so a cached advisory could keep an `--ignore-until-fixed` exception active after a fix is released.
- **Images.** Outside PRs, the audit builds `core`, `web` and `extraction` from the Buildx cache and [scans them](#image-vulnerability-scan) with a fresh Trivy database.
- **Licenses.** pip-licenses checks Python runtime dependencies in `core` and `extraction`. `pnpm licenses list --prod` covers production frontend dependencies. GPL, AGPL, SSPL and missing licenses fail. LGPL and MPL pass. For a dual license, one allowed option suffices. Record verified metadata omissions in `ACCEPTED` in `scripts/check_licenses.py` (for example, `taskiq-dependencies` uses MIT).
- **Mutation tests.** Both `core` and the frontend produce reports. Download them to inspect surviving mutations and diffs. See the [weekly report](tests/mutation.md#weekly-report).

## DAST (`dast.yml`)

Runs every Saturday at 04:00 Europe/Warsaw and on demand in the **private source repository**.
It builds `core` and `web`, deploys the `e2e` overlay to a disposable kind cluster on the runner,
then runs `just dast`. No production credentials or external scan targets are used.

The [ZAP Automation Framework](https://www.zaproxy.org/docs/automate/automation-framework/)
plan lives in `scripts/dast/plan.yaml`; `scripts/dast/run.py` prepares a filtered copy of
`apps/core/openapi.json`, registers a unique ordinary user and starts the pinned ZAP container.
ZAP first scans as a guest, then imports and scans the API again as that user. Form login and
cookie sessions are verified through `/api/auth/me` during the scan; protected requests are
also checked before and after it. ZAP can log in again when the access token expires.

Active scanning is limited to 10 minutes as a guest and 15 minutes as a user, with two threads
and a delay between requests. These are bounded scans, not a guarantee that every rule finishes.
The scanner process has a 35-minute timeout and the whole workflow a 60-minute timeout.

The private repository retains `dast-<run id>-<attempt>` for 30 days. Download it for HTML/JSON findings and scanner and application logs. Reports stay out of issues and mirrored files.

During rollout, findings are report-only. Scanner, setup and authentication errors fail the workflow. Review early reports before setting alert thresholds or documenting exceptions. DAST runs independently of deployment.

### Scope and limitations

- Login, refresh, logout and registration are excluded from attack traffic to preserve scan
  sessions; registration and login still run as setup steps.
- Upload confirmation, processing retries, description generation and case applications are
  excluded because E2E does not run extraction or the LLM. These paths are removed before
  OpenAPI import as well as excluded from the scan context.
- The scan covers API traffic through the local nginx gateway. It does not crawl the Vue UI,
  check production TLS/GCP configuration, or exercise administrator-only functionality.
- Generated OpenAPI inputs do not guarantee valid IDs for existing objects. Some object routes
  will return validation or not-found responses. DAST does not replace integration tests for
  cross-user access or business rules.

### Local use

Use a **disposable database and object storage**: active scanning can create, modify and delete
records. `just run-e2e-env` uses its own `prawobiorca-e2e` cluster, so the data of
`just run-locally` is not affected; never scan the `just run-locally` environment itself.

```bash
just run-e2e-env
just dast
just run-e2e-env-down
```

Find reports in `.cache/dast/report/`. They may contain session data for the disposable user. The runner deletes the temporary credentials file when the scanner exits and excludes it from uploads. When upgrading ZAP, update `ZAP_IMAGE` in `scripts/dast/run.py` and validate the plan.

## E2E (`e2e.yml`)

In the release repository, E2E runs on pushes to `main` and before each deployment. The job builds `core` and `web`, [scans the core and web images](#image-vulnerability-scan) and loads both into a kind cluster on the runner's Docker. It deploys the `e2e` overlay with `just deploy e2e` and runs Playwright.

Deployment failures print pod states, events and logs. Test failures add `core` and gateway logs and a Playwright report artifact. Read the results in the public repository. The source repository receives no status report. See [E2E tests](tests/e2e.md).

The cluster node pulls the `embedding` image from GHCR, pinned by digest in `EMBEDDING_IMAGE`; see [Manually maintained images](#manually-maintained-images) when updating it.

## CD (`cd.yml`)

To publish a production release from `main`:

```bash
just release v1.2.3
```

Both `main` branches must point to the same commit. Publishing a release in the release repository starts CD. Pushes and prereleases do not trigger deployment.

1. Run E2E on the released commit.
2. Wait for the repository owner's approval in the `production` environment (only `v*` tags allowed).
3. Build `core` and `web`, then push them to Artifact Registry with commit SHA and `latest` tags.
4. Run `just deploy gcp` with the SHA tags, see [Deployment script](#deployment-script). Deployments do not run in parallel (`concurrency` group).

Production approval is the deployment safeguard: source repository administrators can read `MIRROR_TOKEN` and create releases, but only the repository owner can approve a deployment. Workload Identity Federation restricts GCP authentication to `production`. See `scripts/cloud/github_cicd_init.sh`.

Deploy the Cloud Run services (`extraction`, `embedding`, `embedding-batch`) separately with their scripts in `scripts/cloud/`.

### Deployment script

`scripts/deploy.py` deploys every environment (`gcp`, `onprem`, `local`, `e2e`) from `deploy/overlays/`; see [Manifests](architecture/architecture.md#manifests-deploy):

```bash
just deploy gcp --context <kubectl context> --image core=<image> --image web=<image>
```

1. Render the overlay once with the supplied images. Use that output for every step.
2. Apply the ConfigMap, Ingress, PostgreSQL and Services. Wait for their rollouts.
3. Run Jobs in order: migrations, then the bucket Job in self-hosted environments and the seed Job in E2E. For each Job, delete its predecessor, apply the new Job and wait for the result.
4. Apply `core`, `core-worker`, `web` and the kind gateway where applicable. Wait for rollouts.

The `deploy-phase` label selects the step. Resources without it run in step 2. On failure, the script prints pod states, events and logs and exits with a nonzero code. A failed Job stops deployment before application updates.

Local and E2E deployments use only their own kind contexts. GCP and on-premises require an explicit `--context`. To inspect the manifests without deploying, use `--render`, for example with `kubectl diff -f -`.

CD and manual releases use the same script for application, configuration, Ingress and PostgreSQL changes. A configuration change creates a new `core-config-<hash>` ConfigMap. Remove old ConfigMaps manually once rollbacks no longer need them.

### Rollback

Create a new release targeting the previous commit (`just release` always targets `main`):

```bash
gh release create v1.2.4 -R ErykMikolajewicz/prawobiorca --target <commit sha> --generate-notes
```

An older image's migrations fail if the database already has a newer migration. In that case, release a fix instead.

## Mirror (`mirror.yml`)

**Everything merged to `main` becomes public.** Each push to the source repository's `main` mirrors that branch to the release repository and triggers E2E. Other branches stay private.

The mirror uses a regular push and fails if histories diverge. Inspect failures in the source repository. `just release` also detects a stale mirror. Renew `MIRROR_TOKEN` before expiry. This fine-grained PAT needs read/write access to `Contents` and `Workflows` in the release repository.

Locally, `origin` points to the source repository. Add the release repository as fetch-only:

```bash
git remote add release https://github.com/ErykMikolajewicz/prawobiorca.git
git remote set-url --push release no_push
```

## Maintenance

### Workflow security and accepted findings

Pin external actions to full commit SHAs with exact versions in comments; update both together. Declare permissions per job and use `persist-credentials: false` for checkout. Accepted zizmor findings use inline `# zizmor: ignore[<audit>]` comments:

- `artipacked` in CI's `changes` job: checkout keeps credentials so `dorny/paths-filter` can fetch the base commit on pushes.
- `cache-poisoning` in E2E: known and postponed.

Other accepted findings:

- **hadolint** (`.hadolint.yaml`): `DL3008` — Debian removes old apt versions; `DL3059` — separate `RUN` layers for caching; `DL3066` — non-numeric usernames.
- **checkov** (`.checkov.yaml`): `CKV_K8S_43` — images are deployed by immutable SHA tags, not digests; `CKV_K8S_15` — default pull policy with immutable tags; `CKV_K8S_21` — `default` namespace; `CKV2_K8S_6` — no network policies. Resource annotations explain worker probe exemptions (no HTTP endpoint) and PostgreSQL UID 999 (owns existing data).
- **Dependency audit**: checkov's `asteval` is overridden to a fixed version in `pyproject.toml`. `ecdsa` (`PYSEC-2026-1325`) is ignored with `--ignore-until-fixed`: it affects signing, while checkov only verifies external-check signatures. The audit reports it again once a fix exists. `orjson` (`PYSEC-2026-4403`–`4406`) is ignored the same way: it comes only from checkov (`checkov → cloudsplaining → policy-sentry`), which calls `orjson.loads()` on bundled IAM definitions and our own rendered manifests, never on external input.
- **Trivy** (`.trivyignore.yaml`): unfixed Debian packages of the Python base image; see [Image vulnerability scan](#image-vulnerability-scan).

### Image vulnerability scan

`just scan-image <image> [engine]` exports an image to `.cache/trivy/image.tar` with `podman` (default) or `docker`. Trivy scans its packages using the official image pinned by digest in `justfile`. HIGH and CRITICAL findings fail the scan even when no fix exists.

PR CI scans `extraction`. E2E scans `core` and `web`, so a failing scan blocks release. The weekly audit scans all three images. The scan excludes `embedding` and pgvector.

```bash
just build-core
just scan-image prawobiorca/core
```

Record exceptions in `.trivyignore.yaml` only when no fix exists and the services cannot reach the vulnerable code. Each entry needs a `statement` that holds for every scanned image and an `expired_at` date within three months. On expiry the finding fails again. Check for a Debian fix before removing the exception or extending it with a reviewed statement.

The `core` and `extraction` runtime images contain the virtual environment and any models. The first build stage handles `uv`, build tools and model downloads. The runtime excludes `pip` and runs `apt-get upgrade` to pick up Debian fixes. Buildx caches this layer until the base changes. The `web` runtime runs `apk upgrade` as root on the unprivileged nginx base and then switches back to its user (UID 101). To pick up newer fixes locally, rebuild with `podman image build --pull=always --no-cache`.

### Manually maintained images

Integration tests pull a public pgvector copy from GHCR to avoid Docker Hub's unauthenticated pull limit. When upgrading, publish the new tag and update `POSTGRES_IMAGE_VERSION` in `apps/core/tests/integration/conftest.py`:

```bash
podman manifest create --all localhost/pgvector-mirror:0.8.7-pg18-trixie docker://docker.io/pgvector/pgvector:0.8.7-pg18-trixie
podman manifest push --all localhost/pgvector-mirror:0.8.7-pg18-trixie docker://ghcr.io/erykmikolajewicz/pgvector:0.8.7-pg18-trixie
```

The mirror preserves all upstream architectures. Use the same pgvector version in `deploy/base/postgres.yaml`, `apps/core/scripts/dev.py` and integration tests. GCP inherits the base version.

The `0.8.7-pg18-trixie` update keeps PostgreSQL 18. Deploy the database image **before** running migrations. Migration `d9e2f7a1b6c4` updates the installed `vector` extension to `0.8.7`. Its downgrade keeps that version because pgvector supplies no downgrade scripts. Keep the updated database image when rolling back application code.

With `just dev`, an existing `postgres_db_prawobiorca` container keeps its original image. Stop the development processes and recreate it with the new image before migrating. Preserve the named `pg-data` volume. In kind and GCP, deployment replaces the PostgreSQL pod and keeps the existing volume.

E2E uses a public `embedding` image. Rebuild and publish it whenever `apps/embedding/Containerfile` changes:

```bash
just build-embedding
podman login ghcr.io -u ErykMikolajewicz
podman tag localhost/prawobiorca/embedding:latest ghcr.io/erykmikolajewicz/prawobiorca/embedding:latest
podman push --digestfile embedding.digest ghcr.io/erykmikolajewicz/prawobiorca/embedding:latest
```

Then set `EMBEDDING_IMAGE` in `e2e.yml` and `dast.yml` to the digest saved in `embedding.digest`.
