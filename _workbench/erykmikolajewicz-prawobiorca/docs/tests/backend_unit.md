# Backend unit tests

Unit tests verify behavior without running external services. Run them with `just test` from the repository root.

## Choosing the scope

- Test domain entities, value objects and services through their public API. Use real objects for access policies, validation and status transitions.
- Test use case decisions about scheduling, delivery limits and failure handling. Put business rules in the domain where appropriate. Integration tests cover simple delegation.
- For infrastructure adapters, test data transformations and error handling. Exercise the HTTP client with a fake transport. Test database repositories against a real database in integration tests.
- Test custom input validation directly when endpoint contract tests leave cases uncovered.

## Writing tests

Start with valid data from shared fixtures or factories. Override only the values the scenario needs. Use real DTOs and value objects so the tests catch changes to their fields.

Replace external services at their boundaries. In use case tests, replace a port when you need to isolate a decision. Assert return values, exceptions, saved state and scheduled work. Leave incidental reads, session passing and internal call order out of assertions.

Parametrize inputs with their expected results. Cover dependency failures when the code handles them. A test that only repeats an unhandled exception adds little.

## Examples and shared setup

Start from [regulation use case tests](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/core/tests/unit/use_cases/test_regulations_uc.py).
Read the [shared fixtures and factories](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/core/tests/fixtures)
and [mock helpers](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/core/tests/mocks.py) for their current interfaces.
