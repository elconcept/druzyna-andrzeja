# Prawobiorca Frontend

Prawobiorca uses a Vue 3 single-page frontend. See the [project overview](../../README.md) and the [frontend guide](../../docs/architecture/frontend.md) for the stack, layout and API integration.

## Recommended IDE

The team recommends a JetBrains IDE, preferably PyCharm with frontend plugins. Students can use PyCharm Professional for non-commercial work for free.

## Type Support for `.vue` Imports in TS

Use `vue-tsc` in place of `tsc` to type-check `.vue` imports. For the same type information in your editor, use [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar).

## Project Setup

Run these commands from `apps/web/`.

```sh
pnpm install
```

### Compile and Hot-Reload for Development

```sh
pnpm dev
```

### Type-Check, Compile and Minify for Production

```sh
pnpm build
```

### Run Unit Tests with [Vitest](https://vitest.dev/)

```sh
pnpm test:unit
```

### Run Mutation Tests with StrykerJS

```bash
pnpm test:mutation
pnpm test:mutation --mutate 'src/utils/error.ts'
pnpm test:mutation --force
pnpm mutation:report
```

Open `../../.cache/mutation/web/report/mutation.html` for the interactive report.
See [Mutation Tests](../../docs/tests/mutation.md#frontend) for selection, incremental runs and CI reports.

### Lint with [Oxlint](https://oxc.rs/docs/guide/usage/linter) and [ESLint](https://eslint.org/)

```sh
pnpm lint
```

### Format with [Oxfmt](https://oxc.rs/docs/guide/usage/formatter)

```sh
pnpm format
```

### Check Lint and Formatting Without Fixing

```sh
pnpm check
```
