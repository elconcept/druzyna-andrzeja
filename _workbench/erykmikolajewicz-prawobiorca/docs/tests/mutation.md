# Mutation tests

Mutation tests change application code to see which changes the tests catch. Review survivors for weak assertions or missing cases. Some changes, such as a different log message, preserve the behavior you care about.

Run mutation tests locally as needed. CI runs them separately. Setup, execution and report errors fail the command. Surviving mutations alone leave it successful.

## Backend

The mutation command installs mutmut and its dependencies. Run it from the repository root with source paths relative to `apps/core`.

```bash
just test-mutation src/core_service/domain/services/case_access.py
just test-mutation src/core_service/domain/services/regulation_access.py --tests 'tests/unit/domain/services -k access'
just test-mutation src/core_service --max-children 4 --fresh
```

By default, mutmut runs `tests/unit`. Code covered only by integration tests may appear as `no tests`. Pass pytest paths, node IDs or selection options with `--tests`.
Runs reuse cached results for unchanged inputs. Use `--fresh` to discard them. Run on Linux, macOS or WSL on Windows.

Inspect the latest selection with these commands.

```bash
just mutation-results
just mutation-results --all
just mutation-show <mutant-id>
just mutation-browse
just mutation-report
```

`just mutation-report` writes a summary, detailed results and surviving diffs to `.cache/mutation/core/report`.
Use `--output <directory>` to choose another destination. Generate reports before switching revisions
so the recorded commit matches the code under review.

## Frontend

The frontend uses StrykerJS with Vitest. Install dependencies with `pnpm install` in `apps/web`,
then run from the repository root:

```bash
just test-mutation-frontend
just test-mutation-frontend --mutate 'src/utils/error.ts'
just test-mutation-frontend --mutate 'src/utils/error.ts' --testFiles 'src/utils/__tests__/error.spec.ts'
just test-mutation-frontend --force
just mutation-report-frontend
```

The command passes arguments to Stryker. Quote globs. Select only application sources because `--mutate` replaces the defaults and their exclusions. Use `--testFiles` to restrict the tests and `--concurrency` to adjust the worker count.

The default scope covers TypeScript and Vue component scripts, excluding generated API code, tests
and type declarations. Vue templates and styles are outside its scope.
See the [Stryker configuration](https://github.com/WMS-DEV/prawobiorca/blob/main/apps/web/stryker.config.json)
for exact selection and framework-specific exclusions.

Repeated runs reuse incremental results. Use `--force` after dependency, configuration or shared setup changes.
Incremental reports can retain previously selected files; remove `.cache/mutation/web/incremental.json`
to discard that history entirely.

Open `.cache/mutation/web/report/mutation.html` for the interactive report.
`just mutation-report-frontend` generates `summary.md` with the current commit;
generate it before switching revisions. Detailed test and mutation results are in `mutation.json`.

## Interpreting results

- **Killed:** a test detected the mutation.
- **Survived:** selected tests passed; inspect the change before deciding whether a test is missing.
- **No tests / NoCoverage:** the selected tests did not exercise the mutation. Check the test selection first.
- **Timeout:** investigate the mutated behavior and execution conditions.
- **Ignored:** excluded from mutation analysis; this does not establish test coverage.

Keep measurements and mutation counts in reports. Review results against the recorded commit and add
tests for meaningful behavior gaps rather than internal calls that merely raise the mutation score.

## Weekly report

The `Mutation tests` workflow runs both suites in the source repository every Saturday at 04:00 Europe/Warsaw. To start it manually, select **Actions → Mutation tests → Run workflow**.

The backend always runs from scratch. The frontend reuses the latest successful run's `frontend-mutation-incremental-<hash>` artifact, retained for 90 days. Changes to `pnpm-lock.yaml`, the Stryker or Vitest configuration, or the Vue ignorer change the hash and trigger a full run (about 2.5 hours).

Read the summaries on the workflow run page. Within 30 days, download `core-mutation-<run-id>-<attempt>` for surviving diffs or `frontend-mutation-<run-id>-<attempt>` for the interactive HTML report. Both contain detailed results and execution logs, including logs from incomplete runs. Reports identify the tested commit. Compare runs manually.
