# Frontend tests

Test what the user sees and does, including requests, validation, messages and navigation. In `apps/web`, run `pnpm test:unit` in watch mode or add `--run` for one run. From the repository root, `just check-frontend` runs the checks with coverage.

## Choosing the scope

- Exercise page flows with real child components and composables. Include request failures. A page-specific composable rarely needs a second test of the same behavior.
- Test a component separately when it owns validation, emits events or changes behavior with status.
- Test composables, stores, domain code and utilities directly for cases that are hard to trigger from a page, such as stale responses, polling limits and value mapping.
- Test navigation guards, session restoration and session expiry at the router and application startup.

## Service boundaries

Replace the API client, object storage access and browser APIs unavailable in the test environment.
Keep stores, the router and UI components real so broken bindings and form validation remain observable.
Tests that render nothing may replace the message service to inspect feedback.

Stub a child component if the parent only passes data and events, or if the child needs a heavy dependency. Keep the behavior under test visible.

## Writing tests

Interact through inputs, buttons, options and forms. Emit child events directly only for defensive paths
that cannot be triggered through normal interaction.

Check request data, rendered content, exact feedback messages and the destination route. Cover each request failure the code handles. Wait for visible effects and use controlled timers for polling.

Use shared setup and factories to isolate state. Specify only the data the scenario needs. Keep framework configuration and cleanup in the shared setup.

## Examples and shared setup

See [case page tests](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/web/src/pages/__tests__/CasePage.spec.ts)
for a representative page flow, and the [shared test helpers](https://github.com/WMS-DEV/prawobiorca/tree/main/apps/web/src/__tests__)
for application setup, DOM interaction and data factories.
The [Vitest configuration](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/web/vitest.config.ts)
defines environment and coverage settings.
