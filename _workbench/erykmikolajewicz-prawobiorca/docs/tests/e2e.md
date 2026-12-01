# E2E tests

The Playwright smoke test registers a user, signs in, creates a case, searches a legal act and adds a result to the case. Test detailed rules and errors in the faster backend and frontend suites.

See the [search scenario](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/web/e2e/search.spec.ts)
for the current steps. For full flows including AI processing and DOCX generation,
use the [manual E2E scenario](manual_e2e_test.md).

## Environment

The `prawobiorca-e2e` kind cluster runs the built `core` and `web` images behind the gateway at `http://localhost:8080`.
The `e2e` overlay uses the local configuration with `extraction` and the LLM scaled to zero. Search uses real embedding and object storage services.
The `core-e2e-seed` Job runs inside the built `core` image and prepares a public act from stored extraction output. The host needs no backend Python environment.

Each run registers a uniquely named user. The cluster has its own database and object storage,
separate from `just run-locally`. Both clusters use ports 8080 and 9000, so only one of them can
run at a time. See the [E2E overlay](https://github.com/WMS-DEV/prawobiorca/blob/main/deploy/overlays/e2e/kustomization.yaml)
for service configuration.

## Running locally

Install Podman, kind and kubectl. Run `pnpm install` in `apps/web`, then start from the repository root.

```bash
just run-e2e-env
cd apps/web
pnpm test:e2e
```

`just run-e2e-env` creates the cluster if needed, builds the images and loads the changed ones.
After the run, return to the repository root and delete the cluster with `just run-e2e-env-down`.

## CI

E2E runs in the release repository on pushes to `main` and before deployment.
It does not run on PRs in the source repository.
See [E2E in CI/CD](../ci_cd.md#e2e-e2eyml) for execution and failure reports.
