# Coding Rules

Use these conventions across the project. For component-specific rules such as router naming, see the component guide.

---

## PEP8 and IDE

Follow PEP 8. The team recommends PyCharm, including the Community edition, for its built-in checks. Other editors can miss spacing issues like this one.

```
VisualStudioCode ignores the fact that there should be at least 2 blank lines between class declarations.
```

---

## Import Convention

Group imports in this order: standard library, third-party packages, then project modules. Split a group further when helpful.

```python
import json

import sqlalchemy.orm as orm

import core_service.database
# ... further imports from app related to database/sql, then one blank line and more imports from app

from core_service.services import do_something
```

---

## Variables and Constants

Declare module globals after imports. Use UPPER_SNAKE_CASE for literals and values initialized once, such as configuration read from a file. Initialize loggers here too.

```python
API_URL = settings.API_URL
BEARER_TOKEN_LENGTH = 32
```

Use snake_case for module variables that can change.

```python
number_of_function_calls = 0
```

Choose descriptive names even when they are longer.

```
external_service_manager instead of serv_manager
```

---

## Commenting Guidelines

Comments are optional. Code should be readable enough without them; leave comments for particularly complex or unusual situations. Docstrings are optional too and can explain behavior, constraints or intent that readers might otherwise miss.

Keep implementation details, helper signatures and fixture dependencies with the code. Document test scope, conventions and decisions with links to representative tests. See [Test documentation](../tests/tests.md#maintaining-test-documentation).

Annotate function signatures. Annotate variables and class fields when the type is unclear or a tool such as Pydantic needs it.

Type hints in `apps/core` are checked by ty (`just type-check-backend`), also in CI. Its configuration in
`apps/core/pyproject.toml` disables only `missing-argument`, `unknown-argument` and
`pydantic-discarded-extra-argument` in tests. ty does not support Pydantic alias generators, and tests create DTOs
with camelCase aliases.

---

## Advanced Python Constructs

Prefer readability over brevity. Use comprehensions and assignment expressions with caution, only when the result stays easy to read.

### List comprehension

A single filter fits on one line.

```python
tasks_to_execute = [task for task in tasks if task["status"] == "ready"]
```

Multiple conditions and nested iterations are harder to follow.

```python
tasks = [
    job["task"]
    for job in [job for job in jobs if jobs["status"] == True]
    if isinstance(job, GoodJob)
    or job["priority"] == "high"
    and is_executors_available(executor, job_type="not_good_job")
]
```
Split this comprehension into loops.

### Walrus operator

Store a value when you also need it in the branch.

```python
if (task_steps := len(task)) < 5:
    for step in range(task_steps):
        execute_task_step(task, step_number)
else:
    queue_long_task(task)
```

In a comprehension, an assignment can avoid repeating a calculation.

```python
complex_measured_tasks = [(task, execution_time) for task in tasks if (execution_time := measure_complexity(task)) > 3]
```
The following version repeats the calculation.

```python
complex_measured_tasks = [(task, measure_complexity(task)) for task in tasks if measure_complexity(task) > 3]
```

Combining an assignment with several conditions obscures the branches.

```python
if (user_data := await get_current_user(execution_context, settings=settings)) is not None and not user_data.is_admin:
    do_something()
elif user_data.is_admin:
    do_something_other()
else:
    raise Exception("No user data")
```

Assign the user first, then check each condition.

```python
user_data = await get_current_user(execution_context, settings=settings)
if user_data is not None:
    if user_data.is_admin:
        do_something_other()
    else:
        do_something()
else:
    raise Exception("No user data")
```

---

## Code complexity

The project enforces these limits.

- Python – cognitive complexity of a function is at most 15, checked by complexipy (`[tool.complexipy]` in the root
  `pyproject.toml`). Ruff additionally checks cyclomatic complexity (`C90`), the number of branches (`PLR0912`)
  and statements (`PLR0915`).
- Frontend – cognitive complexity of a function is at most 15 (`sonarjs/cognitive-complexity` in ESLint), the template
  depth is at most 8 and a `.vue` block has at most 150 lines. oxlint checks cyclomatic complexity, block nesting depth
  and nested callbacks with the default limits.

Split a function that exceeds a limit. Claude Code runs `.claude/hooks/check_complexity.sh` after each edit. The hook checks Python with complexipy and frontend code with oxlint and ESLint.

---

## Commit hook

Before each commit, the hook checks only the parts of the repository with staged changes.

- Python files – lint and format the code with Ruff, check cognitive complexity with complexipy
- `apps/core/`, `apps/extraction/`, `scripts/` – type-check with ty
- `apps/core/src/` – regenerate the API types with `just api-types`
- `apps/web/` – format with oxfmt, check with oxlint, stylelint and knip
- `.github/` – check the workflows with zizmor and actionlint
- `Containerfile` – lint with hadolint
- `deploy/` – render all Kustomize overlays and check the GCP one with checkov

The hook runs fast checks locally. CI runs ESLint, `vue-tsc` and tests.
