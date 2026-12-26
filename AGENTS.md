# AGENTS.md

Guidance for coding agents working in this repository.

## Design Principles

What DevDeck values most. Use these to decide when a request leaves room for
interpretation; the sections below hold the concrete rules.

- **Dense but organized.** Show a lot of information in a compact, well-grouped
  layout. Give the space to grids, previews, comments, and relevant metadata,
  not to large unused panels or decorative spacing. Density must not cost
  legibility: group related items and keep the visual hierarchy clear.
- **Keyboard first.** Every feature can be driven by the keyboard alone. This is
  a hard requirement; a mouse-only feature is incomplete.
- **One window for daily work.** Let users find and act on pull requests, work
  items, and pipelines without leaving the app. Link to the Azure DevOps web UI
  for the rest.
- **Fast and light on the API.** Render from the local cache where possible,
  draw only visible rows, and avoid requests that push organizations toward
  Azure DevOps rate limits.
- **Consistent look and behavior.** Reuse shared components and design tokens so
  the same thing looks and works the same on every screen.
- **Familiar to Azure DevOps users.** Display mentions, comments, images, and
  links as the web UI does, as much as practical.
- **Honest and safe.** Do not offer options the backend cannot fulfil, and
  confirm destructive or irreversible actions before running them.

## Working Safely

- Do all work on a dedicated git worktree, not directly on the main checkout.
  Create a worktree for the task, make changes there, and keep `main` and the
  primary working tree clean.
- Keep files at or under 500 lines (`pnpm check:lines`). When a file would grow
  past that, split it along existing module/feature boundaries instead of
  letting it balloon.
- Avoid broad refactors unless they are needed for the requested change.
- When changing REST behavior, prefer tests in `crates/azdo-client/` using
  `wiremock`.
- When changing user-visible flows, add or update focused frontend tests or
  Playwright coverage when the behavior is risky enough to warrant it.

## Project Shape

This is a Tauri + React dashboard for Azure DevOps. The frontend can run in a
plain browser during development, while the desktop app uses Tauri IPC to reach
Rust services and the Azure DevOps REST API.

Key areas:

- `src/` contains the React app: feature areas under `src/features/`, shared UI
  under `src/components/`, and cross-cutting helpers under `src/lib/`.
- `src/lib/azdoCommands.ts` is the frontend barrel re-exporting domain IPC
  modules under `src/lib/commands/`, which validate results with Zod and fall
  back to browser-only demo data (`src/lib/azdoDemo.ts` and `src/lib/demo/`).
- `src-tauri/src/` contains the Tauri application: IPC commands
  (`commands/*.rs`, registered in `lib.rs`), one domain service module per area,
  auth, SQLite access (`db/`), and error conversion.
- `crates/azdo-client/` and `crates/github-client/` are standalone REST client
  crates. Keep them free of Tauri-specific dependencies.
- `tests/` contains Playwright coverage for the browser preview.

## Commands And Verification

Rust tools may be missing from the default PowerShell path. If `cargo` is not
found, add it for the current shell:

```powershell
$env:PATH += ";$env:USERPROFILE\.cargo\bin"
```

| Need | Command | Run before handoff when |
| --- | --- | --- |
| Browser dev server | `pnpm dev` | |
| Tauri desktop dev app | `pnpm tauri dev` | |
| Type-check TypeScript | `pnpm tsc --noEmit` | Frontend or types changed |
| Run affected TypeScript tests | `pnpm test --run --changed origin/main` | React behavior changed |
| Run one TypeScript test file | `pnpm test --run src/path/to/file.test.ts` | |
| Run affected Playwright specs | `pnpm test:e2e <spec names>` | Browser workflow changed |
| Build browser app | `pnpm build` | |
| Check Rust formatting | `cargo fmt --all --check` | Rust changed |
| Lint Rust strictly | `cargo clippy --workspace --all-targets -- -D warnings` | Rust changed |
| Run Rust tests | `cargo test --workspace` | Rust changed |
| Run one Rust test | `cargo test --package azdo-client test_name` | |
| Build desktop app | `pnpm tauri build` | Release or build config changed |
| Check the 500-line file limit | `pnpm check:lines` | Source files changed |

If a check is skipped, note why in the handoff.

The full suites run in CI on every pull request; do not repeat them locally.

- Locally, run only the tests for what you changed: for Playwright, the specs
  that open the screens you touched.
- Run a full suite locally only to reproduce a CI failure that the single spec
  does not reproduce.
- Merge with `gh pr merge --auto --merge`; GitHub merges once the `CI` check
  passes, so there is no need to wait for it.

## Runtime Boundaries

Do not assume Tauri APIs exist when the app is launched with `pnpm dev`. The
browser dev path is intentional: `src/lib/commands/runtime.ts` checks the
runtime with `isTauriRuntime()` and sends commands to `demoInvoke()` when Tauri
is unavailable. Removing that fallback breaks normal browser development because
`invoke()` is only available in the desktop runtime.

In the desktop app, the command path is:

```text
React component -> azdoCommands.ts -> Tauri invoke()
  -> #[tauri::command] in src-tauri/src/commands/*.rs
  -> domain service -> AdoClient -> Azure DevOps REST
```

When changing command behavior, keep both runtimes working.

## Adding Or Changing IPC

Treat IPC as a four-part contract:

1. Add or update the `#[tauri::command]` function in `src-tauri/src/commands/*.rs`,
   and register it in `generate_handler![]` in `src-tauri/src/lib.rs`.
2. Put domain logic in the matching service module under `src-tauri/src/`.
3. Update the matching module under `src/lib/commands/` (re-exported from
   `src/lib/azdoCommands.ts`) with the command wrapper, Zod schema, and browser
   demo branch.
4. Call the wrapper from the relevant React feature/component.

Before calling the work done, make sure TypeScript still type-checks and the
Rust tests pass. For new commands, the demo implementation and schema are part
of the required work, not polish.

## Frontend Conventions

The UI uses React, TanStack Query, Tailwind, and hand-rolled shared components
under `src/components/`. Prefer the existing feature structure under
`src/features` for new work.

### Data And Commands

Keep command calls behind `src/lib/azdoCommands.ts`; components should not call
Tauri IPC directly.

Server state should go through TanStack Query. When a backend mutation changes
data already shown on screen, update or invalidate the relevant query keys
rather than relying on incidental rerenders.

My Reviews and My Pull Requests work from locally synchronized active PR data;
PR Search fetches active, completed, and abandoned PRs on demand. Do not add UI
options that imply unsupported backend coverage, such as "all statuses" on a
cache-backed screen, unless the service and cache layer are updated at the same
time.

### Keyboard And Focus

When adding or changing shortcuts, make them discoverable in the UI, avoid
stealing focus during normal row navigation, and preserve the expected tab order
for grids, preview panes, filters, and comment editors.

Every interactive element must have a complete keyboard path. Concretely, for
any new popover, menu, or dialog:

- Open it focused on a sensible first control, and let the user move between all
  controls and activate them with the keyboard alone (arrow keys to move,
  Enter/Space to confirm, Escape to cancel).
- Contain navigation keys within the popup so the underlying grid does not also
  react (e.g. stop arrow/Enter propagation).
- On close — whether confirmed, cancelled, or dismissed — return focus to the
  element that owned it (typically the originating grid) so keyboard navigation
  resumes without being stranded on the preview pane or `<body>`.

Verify new keyboard flows end to end, not just that the click path works.

### Layout And Visuals

Long lists should be virtualized with the existing local windowing pattern used
by the grids instead of rendering all rows.

Take colors and text sizes from the tokens in `src/index.css` and
`tailwind.config.ts` instead of hard-coding them. Confirm destructive actions
with `ConfirmDialog`, not `window.confirm`. The detailed visual rules are in the
constraints section (制約・方針) of `docs/spec-overview.html`.

Scroll areas (`overflow-auto`, `overflow-y-auto`, `overflow-x-auto`) get an
opaque background from `--surface` in `src/index.css`; without one they stutter
on large screens at 100% display scaling. Inside a tinted panel such as
`bg-muted/30`, set `--surface` on the panel, as `BoardColumn` does. Add new views
to `tests/e2e/scroll-layers.spec.ts`.

### Rich Text

When rendering Azure DevOps rich text, sanitize and normalize the HTML before
displaying it, and never leak raw service HTML into the visible text.

## Backend Conventions

### Services And Errors

Most Tauri services follow this shape:

```rust
XService {
    db: AppDatabase,
    secrets: SecretStore,
}
```

Services that never call a remote API (such as `settings.rs` and `snooze.rs`)
only hold the database.

`AppError` in `src-tauri/src/error.rs` is the IPC-facing error type. It
serializes to JSON containing a `message`, and the frontend should read that via
`commandErrorMessage()` in `azdoCommands.ts`. `AppError` converts from
`AdoError`, `GitHubError`, `keyring::Error`, `rusqlite::Error`, and
`std::io::Error`.

### Database And Migrations

`AppDatabase` is a cloneable path wrapper that opens SQLite connections per call
via `rusqlite`. Schema migrations live in `src-tauri/src/db/migrate.rs:migrate()`
and use `PRAGMA user_version`; the current version is the `SCHEMA_VERSION`
constant in `src-tauri/src/db/mod.rs`. `migrate()` applies each `if current < N`
step in order and must stay repeatable; add a new numbered step rather than
editing an existing one.

### Shared Cache With Waypoint

`azdodeck.sqlite3` is private to DevDeck. To avoid duplicate API calls,
`src-tauri/src/shared_cache/` shares synced pull requests and work items with a
separate app (waypoint, its own repository) through
`%APPDATA%\AzDoSharedCache\cache.db`. That schema is its own contract: keep it to
raw Azure DevOps facts, and change it or its mappings (`prs/sync_fetch.rs`,
`work_items/sync.rs`) only in step with what waypoint expects.

### Background Sync

`sync/` runs a Tokio loop (`SyncRunner`) that periodically refreshes active
PRs, review PRs, and work items into the SQLite cache, then emits
Tauri events the frontend subscribes to: `sync:updated` after each cache write,
plus `notifications:pull-requests` / `notifications:work-items` for desktop
notifications. Read-only feature screens (My Reviews, My Work Items) render from
the cache and react to `sync:updated`; they do not call the REST API directly.
Use the `subscribeTauriEvent` helper in `src/lib/tauriEvents.ts` to subscribe and
invalidate the relevant TanStack Query keys. Search/edit screens still issue
on-demand commands that hit the API.

### REST Client

The `azdo-client` crate should remain a reusable REST client. Route HTTP calls
through `AdoClient::get_json` and `post_json` so retry behavior, 401 handling,
429 `Retry-After`, and 5xx retries stay consistent. Default: 3 attempts, 250ms
base delay.

### Azure DevOps URLs

For pull request web links, build the browser URL from trusted fields instead
of reusing REST metadata. `pr.url` is an API endpoint, and `_links.web.href` is
not present in every response shape.

Use this shape in Rust:

```rust
format!(
    "{}/{}/_git/{}/pullrequest/{}",
    organization.base_url,
    proj_name,
    repo_name,
    pr.pull_request_id
)
```

`organization.base_url` has no trailing slash and is expected to look like
`https://dev.azure.com/{org}`. If the URL is used inside a struct literal,
compute it in a local `let web_url = ...` first so moved fields are not borrowed
afterward.

## Authentication And Secrets

Azure DevOps organizations use `auth_provider` values of exactly `pat` or
`azure_cli`; GitHub connections use `github_pat`. Preserve the underscore form:
`src-tauri/src/auth.rs` matches these values exactly. The hyphenated `azure-cli` string
is only used as part of a credential key.

Secret rules:

- Store secrets only through Windows Credential Manager via the `keyring` crate.
- Service name: `AzDoDeck`.
- Credential key forms:
  - `azdodeck:org:{org}:pat`
  - `azdodeck:org:{org}:azure-cli`
  - `azdodeck:github:{login}:pat`
- Never persist PATs or Azure CLI tokens in SQLite, config files, logs, tests,
  or demo fixtures.

## Keeping The Spec Current

`docs/spec-overview.html` is the current-state specification of the app
(architecture, IPC contract, views, auth, sync, data model, settings,
keyboard, constraints). When a change diverges from what that document
describes, update `docs/spec-overview.html` as part of the same change so the
spec and the code never drift apart. Treat the spec update as part of the
work, not a follow-up: adding or changing a view, command, setting, sync
scope, schema version, or keyboard shortcut should land together with its
spec edit.

All documents under `docs/` are hand-edited HTML; there is no Markdown source
and no generation step. `docs/index.html` is the entry point.

- Write only semantic HTML inside `<main>`. Styling lives in
  `docs/assets/docs.css`, and the sidebar, table of contents, and search are
  added by `docs/assets/docs.js`, so do not write them into pages.
- Give every `h2`-`h6` a unique `id`, use `<kbd>` for keys and `<code>` for
  identifiers, and wrap tables in `<div class="table-wrap">`.
- Put one fact in each `<li>`. When a list covers more than one topic, split it
  under its own subheading instead of growing a paragraph or table cell.
- In `docs/spec-overview.html`, put details inside `<details class="topic">`
  with a one-line takeaway in its `<summary>`. When a change affects a section,
  update its takeaway and figure together with the details.
- When adding, renaming, or removing a document, update
  `docs/assets/docs-nav.js` in the same change.
