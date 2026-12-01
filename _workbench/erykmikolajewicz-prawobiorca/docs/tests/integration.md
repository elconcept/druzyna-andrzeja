# Integration tests

Integration tests cover API contracts, persistence, dependency wiring and background jobs. Run `just test-integration`, or `just cov` for both backend suites and coverage.

## Core scope and service boundaries

Follow an HTTP request through the API and check its response and stored effects. Run the API in the test process and PostgreSQL with pgvector in a container. This requires a Docker-compatible runtime.

Use real authentication and database operations. Replace object storage and AI services to test how `core` calls them. For background work, schedule the job through the application and execute the stored task to check the contract between the API and worker.

Cover successful flows, HTTP error mapping and failures that could leave inconsistent data.
Check the response, persisted state, scheduled work and interactions with external services where relevant.
Keep exhaustive business-rule matrices in [unit tests](backend_unit.md).

Check the complete response shape once per resource to protect the frontend contract.
Other tests should assert the fields relevant to their scenario.

## Isolation and database lifecycle

Each test starts with an empty database. Create the records it needs, including any that migrations normally insert. Use shared data builders and keep tests independent of run order.

The suite shares one container to save setup time and clears the database before each test. Tests need no teardown for their data. A transaction rollback cannot isolate them because the app commits its own transactions and background task notifications become visible only after commit.

Tests and application code share an event loop because asynchronous database connections belong to the loop
that created them. For the current setup, see the [pytest configuration](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/core/pytest.ini)
and [integration setup](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/core/tests/integration/conftest.py).

## Examples and shared setup

Use existing [integration tests](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/core/tests/integration)
as examples. Shared [integration helpers](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/core/tests/integration/fixtures)
and [fixtures](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/core/tests/fixtures)
define data creation, authenticated clients, service replacements and task execution.
Read their code for current names, dependencies and parameters.

## Extraction service

Build the extraction image and run its integration suite from the repository root.

```bash
just build-extraction
just test-extraction
```

These tests check the service's document-processing behavior, which is replaced in `core` tests.
See the [extraction tests](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/extraction/tests)
for the scenarios and setup. The suite also runs in the `extraction` CI job.
