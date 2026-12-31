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
  the same thing looks and works the same on every screen. Put UI primitives,
  dialogs, menus, filters, avatars, keycaps, and hooks used by more than one
  feature in `src/components/` or `src/lib/` instead of copying them or
  importing them across features.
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
- Playwright is the slowest part of CI. Use it only for what needs a real
  browser (layout, scrolling, focus across panes); test logic and combinations
  of settings in Vitest. Extend an existing spec before adding one, and repeat a
  test per screen size or setting only for combinations that broke before.
- CI should finish within 3 minutes. When a Playwright job takes more than 2.5,
  trim or merge specs before adding more. When a test passes only on a retry,
  find the cause: do not lengthen timeouts or add fixed waits.

## Folder Guides

Read the guide for the folder before changing files in it.

- `src/AGENTS.md`: data flow, keyboard and focus, layout, rich text.
- `src-tauri/AGENTS.md`: services, errors, database, sync, REST client, URLs.
  It also applies to `crates/`.
- `docs/AGENTS.md`: how to write the HTML documents.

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
| Lint TypeScript | `pnpm lint` | Frontend changed |
| Type-check TypeScript | `pnpm tsc --noEmit` | Frontend or types changed |
| Run affected TypeScript tests | `pnpm test --run --changed origin/main` | React behavior changed |
| Test the fake Azure DevOps server | `pnpm test:fake-ado` | `scripts/fake-ado/` changed |
| Run one TypeScript test file | `pnpm test --run src/path/to/file.test.ts` | |
| Run affected Playwright specs | `pnpm exec playwright test -c playwright.worktree.config.ts <spec names>` | Browser workflow changed |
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
- `pnpm test:e2e` and the screenshot driver reuse any server on port 1420, which
  may belong to another worktree and lack your change. Use
  `playwright.worktree.config.ts` for specs. For screenshots, start
  `pnpm dev --host 127.0.0.1 --port <free port>` and pass that URL to
  `node .claude/skills/run-azdo-dashboard/driver.mjs custom <url> review/screen.png`.
- Lint, type-check and unit tests can run at the same time. Run the `cargo`
  commands one by one, because they share a lock on `target`, and run Playwright
  last, because its specs time out under CPU load.
- Remove worktrees whose pull request is merged, including those left over from
  earlier tasks. Keep any with uncommitted or untracked files, commits outside
  the merged pull request, or a process using them. Do not use `--force`.
- Review changes against `REVIEW.md` before opening a pull request.
- Merge with `gh pr merge --auto --merge`; GitHub merges once the `CI` check
  passes. Watch the run in the background and fix failures before reporting.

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
