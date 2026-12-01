# Project Workflow

For automated checks, releases and deployment, see [CI/CD](ci_cd.md).

## 1. Team Collaboration

When the team grows, use Jira for tasks and stories. The project manager marks a story complete in Jira. Backend-only features can also count as complete once they pass code review and integration tests.

## 2. Branching Model (Git)

Keep `main` ready to release. It is the only long-lived branch. Merge each feature branch into `main` and use a separate `<jira number>` branch per task or subtask.

## 3. Workflow

1. The project manager creates a story in Jira for the feature or task.
2. The developer creates the `<jira number>` branch (for example, 55 or 78), implements the feature and writes unit tests.
3. A designated developer writes integration tests for new or changed components.
4. After development and testing, merge the PR into `main` in `WMS-DEV/prawobiorca`.
5. E2E tests run automatically on `main` in the release repository. Test manually as needed.
6. Deploy from `main` when a feature or critical fix needs to reach production. See [CD](ci_cd.md#cd-cdyml).

### 3.1 Exceptions

- For urgent production fixes, you may use a dedicated test branch. Complete the full tests and code review before merging.
- Test-driven development (TDD) is optional. Write the tests first when it suits the task.

## 4. Additional Guidelines

- Review every change, including the quality of its tests.
- Unit and integration tests run on every PR to `main` and every push to `main`.
- The current GitHub plan allows direct pushes to `main` in `WMS-DEV/prawobiorca`. Use PRs and never force-push `main`.
- Follow Conventional Commits and name feature branches using the Jira task number and description.
- Update documentation by the sprint after implementing a feature.

## 5. Commit Standard: Conventional Commits

Write commit messages as `<type>: <description>`.

- `feature` – New functionality
- `bugfix` – Bug fix
- `chore` – Technical changes (e.g., dependency upgrades)
- `docs` – Documentation changes
- `refactor` – Code refactoring, including performance improvements
- `test` – Add or improve tests
- `style` – Changes that don’t affect logic (e.g., formatting, whitespace)

For version X.Y.Z, increase the patch number for `bugfix`, `docs`, `test` and `style`. Increase the minor number for `feature`, `refactor` and `chore`. For a breaking change, increase the major number and prepare the change over several commits on a dedicated branch.
