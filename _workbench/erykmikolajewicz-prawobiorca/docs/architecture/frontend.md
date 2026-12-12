# Frontend

## 1. Introduction

The Vue 3 single-page app lives in `apps/web/`. It calls the `core` REST API and transfers files directly to object storage using presigned URLs from `core`. Only backend services access the database and compute services. See the [system overview](architecture.md) and [backend guide](backend.md).

---

## 2. Technology Stack

* **Vue 3** with the Composition API and `<script setup>` single-file components.
* **TypeScript**, type-checked with `vue-tsc` (the `tsc` CLI cannot resolve `.vue` imports).
* **Vite** as the dev server and production bundler.
* **Vue Router** for client-side routing, in HTML5 history mode.
* **Pinia** for shared application state.
* **Element Plus** as the component library, including its dark theme variables.
* **axios** as the HTTP client, with the API client generated from the OpenAPI contract by **Orval**.
* **md-editor-v3** for editing the AI instructions and **docx-preview** for previewing DOCX files of application templates.
* **Material Symbols** icons (`@iconify-vue/material-symbols`) and the **Inter** font (`@fontsource-variable/inter`).
* **Vitest** and **Playwright** run unit and E2E tests. **oxlint** and **ESLint** check code, including type-aware rules. **stylelint** checks CSS and **oxfmt** formats code. **knip** finds unused files, exports and dependencies, excluding `src/api/generated/` via `knip.json`.

Required toolchain versions are declared in `apps/web/package.json`: Node `^26.13.0` (`engines`) and pnpm `11.24.0` (`packageManager`, enabled through Corepack).

---

## 3. Project Structure

All application code lives in `apps/web/src`:

* `api/` holds the shared axios instance and generated `core` client. `generated/endpoints/` groups endpoint functions by tag. `generated/model/` holds request and response types. Two handwritten helpers fetch presigned URLs and start browser downloads: `cases.ts` for generated applications and `applicationTemplates.ts` for templates.
* **`pages/`** — route-level views (`MainPage`, `FeaturesPage`, `SearchPage`, `CasePage`, `LoginPage`, `RegisterPage`, and for the administrator `ApplicationTemplatesPage`, `ApplicationTemplatePage`, `OrganizationsPage`, `UsageTariffPage`).
* **`components/`** — reusable components organised by **Atomic Design**: `atoms/` (badges, buttons, template field inputs), `molecules/` (cards, dialogs, selectors), `organisms/` (sidebar, footer, forms, lists) and `templates/` (`AppLayout`, the sidebar–content–footer page layout).
* `composables/` holds shared stateful logic for dark mode, sidebar collapse, regulation lists, description search, sorting, provision searches, uploads and regulation details. It also handles template upload and editing, description generation, published template searches by name or AI, case documents and applications. Polling tracks regulations, generated applications and template descriptions.
* `domain/` holds framework-independent helpers and constants for regulation types, statuses, public/user scope, search parameters and similarity presets. It also defines application and template statuses, description statuses, field types and template form mapping.
* `stores/` holds Pinia stores. `auth` tracks the session and `cases` tracks sidebar cases. `organizations` keeps the selected organization and suborganization in `localStorage`. By default, signed-in users get the first organization and guests get none.
* `router/` defines lazy-loaded routes. Unknown paths and non-admin visits to `requiresAdmin` pages go to the main page. Login returns users to their requested path. Indexed pages (`MainPage` and `FeaturesPage`, listed in `public/sitemap.xml`) set `title` and `description` in route `meta`. Other routes use `index.html` defaults.
* **`utils/`**, **`assets/`** — error helpers, object storage helpers (presigned upload, dev URL rewrite), page title and description helper and global styles.
* **`__tests__/`** — unit tests, placed in a `__tests__` directory next to the code they cover. `src/__tests__/` also holds the shared test helpers (see [Frontend tests](../tests/frontend.md)).

E2E tests live outside `src`, in `apps/web/e2e/`.

`src/main.ts` sets up Pinia, the router, Element Plus messages and the session-expiry handler, then mounts the app. The loading screen stays up during the session check and initial route resolution. The auth guard waits so signed-in users can follow a direct link to a protected page. If the check fails, the app shows the error and continues as a guest.

---

## 4. Organization Context

The `organizations` store holds the selected organization and suborganization.

* Both the sidebar (`SidebarContextMenu`) and the regulation list filter (`RegulationOrganizationFilter`) update that selection.
* A change reloads public regulations (`useRegulations`) and published templates (`usePublishedTemplates`). Private regulations stay outside the filter.
* Administrators use `OrganizationScopeSelect` to assign public regulations and templates to an organization and, optionally, a suborganization. Leave the organization empty for a general item.

---

## 5. API Integration

The shared axios instance (`src/api/axios.ts`) uses same-origin paths. The contract already includes `/api`, so it needs no `baseURL`. Vite proxies these requests to `core` during development.

- Cookies carry access and refresh tokens. The app enables `withCredentials` and does not store the tokens itself.
- Requests under `/api/auth/` time out after 10 seconds, including session checks and refreshes. If a session check times out, the app closes the loading screen and shows a connection error.
- On `401`, the interceptor refreshes tokens and retries the request once. Concurrent requests share one refresh. Auth endpoints skip this path.
- If refresh fails, the session-expiry handler clears the auth store and opens login. The request raises `SessionExpiredError`. `showApiError` ignores it so the user sees just one message.

From the repository root, run `just api-types` to export `apps/core/openapi.json` and generate `src/api/generated/` with Orval (`orval.config.ts`). Generated functions use `prawobiorcaRequest` to share the axios instance and interceptor. Components, stores and composables call them directly. Keep surrounding logic in composables and utils. Commit the generated files. CI checks that they are current.

In development, the app rewrites presigned URLs at `VITE_DEV_STORAGE_ORIGIN` (in the committed `.env.development`) to `/storage`. Vite proxies them to object storage. Production builds leave the variable unset and use the URLs from `core`.

---

## 6. Build and Deployment

`apps/web/Containerfile` installs dependencies with pnpm and runs `pnpm run build`. Its second stage copies `dist/` into **nginx/nginx-unprivileged:1.31.11-alpine**, pinned by digest and upgraded with `apk upgrade`, on port `8000`. For history-mode routes, `nginx.conf` serves `index.html` on unknown paths.

`just build-web` and `just build-images` build `prawobiorca/web`. Both environments use `deploy/base/web.yaml` and serve the frontend at the root behind the same entry point as the API.

* **Local (kind)**: routed by the nginx gateway from `deploy/overlays/kind` (`gateway.yaml`, `nginx.conf`) — `/` goes to the frontend, `/api` to `core`.
* **Cloud (GCP)**: routed by `deploy/overlays/gcp/ingress.yaml`.

---

## 7. Development Commands

Run these commands from `apps/web/`.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install dependencies. |
| `pnpm dev` | Vite dev server with hot reload. |
| `pnpm build` | Type-check and build the production bundle. |
| `pnpm type-check` | Type-check with `vue-tsc`. |
| `pnpm test:unit` | Run unit tests with Vitest. |
| `pnpm test:e2e` | Run E2E tests with Playwright against a running environment (see [E2E tests](../tests/e2e.md)). |
| `pnpm lint` | Run oxlint, ESLint and stylelint with autofix. |
| `pnpm format` | Format `src/` with oxfmt. |
| `pnpm check` | Run oxlint, ESLint, stylelint, oxfmt and knip without fixing; used by CI. |
| `pnpm generate:api-client` | Generate `src/api/generated/` from `apps/core/openapi.json` with Orval. |

The team recommends a JetBrains IDE with the Vue plugin so one editor covers Python and Vue. Students can use PyCharm Professional under a free non-commercial licence. In VS Code, install [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar) for `.vue` type information.

---

## 8. Styling

In `vite.config.ts`, `unplugin-vue-components` and `ElementPlusResolver` import Element Plus components, directives such as `v-loading`, and their CSS on demand. Import local components explicitly. `env.d.ts` provides template types without generating declarations.

Do not register the full Element Plus plugin or import its full stylesheet: that adds unused components to the initial bundle. Import styles for programmatic APIs such as `ElMessage` explicitly. `src/main.ts` loads message styles, dark theme variables and global styles from `src/assets/styles/` via `index.css`. Customize Element Plus with CSS variables.

* **`tokens.css`** — the light (`:root`) and dark (`html.dark`) themes: overridden Element Plus variables (`--el-*`) and the application's own (`--app-*`), including the spacing scale `--app-space-xs|sm|md|lg|xl` (0.25, 0.5, 0.75, 1 and 1.5 rem) and `--app-radius-lg`.
* **`overrides.css`** — global overrides of Element Plus components, and styles of elements teleported outside a component (e.g. the drawer header).
* **`base.css`** — `body` and `#app`.
* **`components.css`** — shared classes: `.page-header`, `.page-title`, `.section-title`, `.icon-btn` (with `.is-active`, `.is-primary` and `.is-danger`), `.app-card` (with `.is-interactive` for clickable cards), `.app-card-content`, `.app-card-actions`, `.app-actions`, `.app-collapse`, `.app-badge`, `.app-text-truncate`, `.app-text-secondary`, `.app-list-reset` and `.app-sidebar-item`.

Component styles are written in `<style scoped>` and follow these conventions; stylelint (`stylelint.config.mjs`) enforces the color, font-size, class name and nesting rules:

* Colors only through variables — hex and color functions are allowed only in `tokens.css` and `overrides.css`.
* Spacing (`gap`, `padding`, `margin`) through `--app-space-*`; font sizes in `rem`; border radius through `--el-border-radius-base` or `--app-radius-lg`. Pixels remain for borders, shadows and fixed dimensions.
* Class names in kebab-case; states and variants as `is-*` classes (`.is-active`, `.is-collapsed`); new shared classes get the `app-` prefix.
* No nesting — Element Plus internals are styled with `:deep()` or its component variables.
* No inline styles.
* A single responsive breakpoint: `768px`, matching the Element Plus `xs` breakpoint. Mobile-only rules go into `@media (width <= 768px)`, so the desktop layout stays untouched; in scripts the same breakpoint is read from `isMobile` of the `useBreakpoint` composable.
* Hover-only effects (hiding actions until hover, lifting cards) go into `@media (hover: hover)`, so they do not hide anything on touch screens.
* On mobile the sidebar is rendered as a drawer opened from `AppTopBar`, instead of a column next to the content.
