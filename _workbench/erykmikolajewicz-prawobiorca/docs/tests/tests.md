# Testing strategy

Add tests with each feature or fix. Use the smallest scope that verifies the observable behavior. The tests should still pass after a refactor that preserves that behavior.

## Test levels

| Level | Responsibility | Guide |
| --- | --- | --- |
| Backend unit | Business rules and application orchestration | [Backend unit tests](backend_unit.md) |
| Integration | API contracts, persistence and background processing; extraction service behavior | [Integration tests](integration.md) |
| Frontend | User interactions, validation, navigation and error handling | [Frontend tests](frontend.md) |
| E2E | A small smoke test of the deployed application | [E2E tests](e2e.md) |
| Manual E2E / UAT | Full user flows including AI processing and DOCX generation | [Manual scenario](manual_e2e_test.md) |
| Mutation | Whether existing tests detect changes in behavior | [Mutation tests](mutation.md) |

## One place for each rule

Use domain unit tests for business rules such as access policies and status transitions. Test scheduling, failure handling and delivery limits in use case tests. Integration tests check how the parts work together through the API.

For example, cover combinations of user and resource visibility in access policy tests. At the endpoint, check that the policy applies and the HTTP status is correct. Integration tests alone can cover a use case that simply passes data between an endpoint and a repository.

Frontend tests cover user-visible behavior. Keep E2E scenarios few and cover detailed rules and errors in the faster backend and frontend suites.

## Running tests

Run `just` commands from the repository root. Frontend commands require dependencies installed with
`pnpm install` in `apps/web`. Container requirements are described in the integration and E2E guides.

| Command | Purpose |
| --- | --- |
| `just test` | Fast backend unit tests |
| `just test-integration` | Backend integration tests |
| `just cov` | Backend unit and integration tests with coverage |
| `just build-extraction` then `just test-extraction` | Extraction integration tests against its image |
| `cd apps/web && pnpm test:unit` | Frontend tests in watch mode; add `--run` for a single run |
| `just check-frontend` | Frontend checks, types and tests with coverage |

The test stack uses pytest for Python, Vitest for the frontend and Playwright for E2E.
Agree on additional testing libraries with the team before adding them.
See [CI/CD](../ci_cd.md) for the checks required in each repository.

## Coverage and review

Both suites enforce 90% coverage in CI. Backend coverage combines unit and integration tests, including code exercised through the API. Frontend coverage excludes the generated client. See each suite's configuration for exact settings.

Check whether the test would fail if the behavior broke. Coverage tells you which code ran. [Mutation tests](mutation.md) can expose weak assertions, though their score alone cannot establish correctness.

## Maintaining test documentation

Keep these pages focused on test scope, conventions, commands and reasons for decisions.
Document isolation guarantees and boundaries of mocked services because they affect what a test proves.

Keep fixture dependencies, helper parameters, mock configuration and framework workarounds next to their code.
Link to shared setup and representative tests instead of maintaining a separate API reference.
Store test counts, timings and mutation results in reports rather than this guide.
