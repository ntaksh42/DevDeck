# DevDeck

A Windows desktop dashboard for Azure DevOps (with initial GitHub support). Manage pull requests, work items, inbox notifications, pipelines, and agent reviews across every project in your organization from a single keyboard-first window.

> **Status**: Pre-release (v0.x). Core features work; installers are unsigned and signed auto-updates are opt-in (disabled until signing keys are configured).

---

## Features

| Area | What you get |
|---|---|
| **My Reviews** | PRs assigned to you for review with vote status, merge-conflict badges, stale highlighting, local done/archive triage, and a local review-result preview panel |
| **Pull Request Search** | Filter by project, repository, and status; sortable grid; keyboard navigation; copy URL with `C` |
| **My Work Items / Views** | Items assigned to you plus saved WIQL views with counts, pinning, per-view sort, and preview |
| **Work Item editing** | Stage state / assignee / priority / field changes and apply them in one request; comments with @mentions; field presets |
| **Work Item Search** | Filter by project, state, and type; sortable grid with column resize; `C` to copy |
| **Inbox & Notifications** | Action inbox for PR mentions/replies/reviews, snooze, reminders, and notification history |
| **Pipelines** | Browse runs, inspect logs/approvals, and manage watched pipelines |
| **Command palette** | `Ctrl+K` runs commands and searches work items, active PRs, inbox items, and wiki pages across organizations |
| **Background sync** | Active PRs and work items are cached locally and refreshed in the background, with optional desktop notifications |
| **Authentication** | Personal Access Token (PAT) or Azure CLI — credentials stored in Windows Credential Manager |
| **Keyboard shortcuts** | `G` then a letter to switch views; `↑↓ J/K Home End PageUp/Down` in grids; `C` to copy URL; `?` for the full list |

---

## Installation

1. Go to the [latest GitHub Release](../../releases/latest) and download the Windows x64 `.exe` or `.msi` installer.
2. Run the installer. On first launch Windows may show a SmartScreen prompt — click **More info → Run anyway** (see [SmartScreen note](#windows-smartscreen) below).
3. Connect an Azure DevOps organization on the Settings screen.

### Windows SmartScreen

Because DevDeck is not yet code-signed, Windows Defender SmartScreen shows a warning the first time you run the installer. This is expected for unsigned apps distributed outside the Microsoft Store.

**To bypass the warning:**
1. Click **More info** (below the warning text).
2. Click **Run anyway**.

Code signing is tracked in issue [#1](../../issues/1).

---

## First-time setup

1. Open **Settings** (`Ctrl+,` or the gear icon in the sidebar).
2. Enter your **Azure DevOps organization name** (the part after `dev.azure.com/`).
3. Choose an authentication method:
   - **PAT**: paste a Personal Access Token. Read features need `Code (Read)`, `Work Items (Read)`, `Project and Team (Read)`, and `Build (Read)`. Write actions (commenting, voting, editing work items, completing PRs, pipeline actions) also need the corresponding write scopes (`Code (Read & write)`, `Work Items (Read & write)`, `Build (Read & execute)`).
   - **Azure CLI**: requires `az login` completed in a terminal first. DevDeck calls `az account get-access-token` automatically.
4. Click **Connect**. DevDeck validates the credential before saving it.

Your PAT is stored in **Windows Credential Manager** — never written to disk in plain text.

---

## Using the app

Switch views with a `G` key chain: press `G`, then `H` (Home), `I` (Inbox), `R` (My Reviews), `Q` (PR Search), `W` (My Work Items), `F` (Work Item Search), `V` (Work Item Views), `P` (Pipelines), `N` (Notifications), `A` (Agent Work), `O` (Cross-org summary), or `S` (Settings). Press `?` or `F1` for the full in-app shortcut list.

### My Reviews (`G` `R`)

Shows all pull requests where you are a reviewer. Rows highlighted in orange are older than 3 days.

| Key | Action |
|---|---|
| `↑` / `↓` | Move selection |
| `Enter` | Focus the preview panel |
| `Ctrl+Enter` | Open PR in Azure DevOps |
| `C` | Copy PR URL to clipboard |
| `1` / `2` / `3` / `4` | Filter: No Vote / Waiting Author / Approved / All |
| `D` | Toggle draft PRs |
| `E` | Mark done locally / restore |
| `/` | Focus text filter |

The **Review Preview** panel on the right shows a local HTML file if you configure a **Review result folder** in Settings. DevDeck matches files containing the PR number (e.g. `review-PR42.html`).

### Pull Request Search (`G` `Q`)

Search all PRs across projects. Filter by **Project**, **Repository**, and **Status** before clicking **Search**.

All result columns are draggable to resize. Use `↑↓` to navigate rows, `Enter` to open, `C` to copy URL.

### My Work Items (`G` `W`) and Work Item Views (`G` `V`)

My Work Items lists items currently assigned to you. Work Item Views are saved WIQL queries with result counts; views can be pinned to the sidebar, reordered, and given per-view sort and columns.

In any work item grid you can stage changes (`S` state, `A` assignee, `P` priority, `F` cycles through the custom fields shown in the preview), apply them with `Ctrl+S`, and post comments with @mentions (`M`, then `Ctrl+Enter`).

### Work Item Search (`G` `F`)

Search work items by keyword, project, state (New / Active / Resolved / Closed), and type (Bug, Task, User Story, …).

### Command palette (`Ctrl+K`)

Type to run commands or search work items, active pull requests, inbox items, and wiki pages across every configured organization. Prefix with `wi:`, `pr:`, `inbox:`, or `wiki:` to limit the result kind; `Enter` opens the result inside the app, `Ctrl+Enter` opens it in Azure DevOps.

---

## Multiple organizations

You can add more than one organization in Settings. Use the Organization selector in each search form to switch between them.

---

## Development

### Prerequisites

| Tool | Version |
|---|---|
| Node.js | ≥ 20 |
| pnpm | ≥ 11 |
| Rust | stable (latest) |
| Windows | 10 or 11 |

### Running locally

```sh
# Install JS dependencies
pnpm install

# Start the full Tauri app (recommended)
pnpm tauri dev

# Browser-only preview with demo data (no Tauri, no real API calls)
pnpm dev
```

`pnpm dev` opens a browser with fixture data so you can iterate on UI without a real Azure DevOps connection.

### Running tests

```sh
# TypeScript type check, unit tests, line limits, and browser E2E
pnpm check:lines
pnpm tsc --noEmit
pnpm test -- --run
pnpm test:fake-ado
pnpm test:e2e

# Fake ADO desktop harness & desktop E2E (Windows)
pnpm tauri:fake
pnpm test:e2e:desktop

# Rust tests (all crates)
$env:PATH += ";$env:USERPROFILE\.cargo\bin"
cargo test --workspace

# Rust lint
cargo clippy --workspace --all-targets -- -D warnings
```

### Building a release binary

```sh
pnpm tauri build
```

Produces an MSI and NSIS installer in `target/release/bundle/`.

### Publishing Windows installers

Release installers are built by GitHub Actions when a version tag is pushed. Use
the release helper to update version files, run checks, commit, tag, push,
create the GitHub Release, and wait for the installer workflow:

```powershell
pnpm release -- 0.1.8
```

By default the helper stops if the working tree already has changes. To include
current uncommitted work in the release commit:

```powershell
pnpm release -- 0.1.8 -IncludeDirty
```

The release workflow builds Windows x64 only and publishes both installer
formats to the GitHub Release:

- `.exe` NSIS installer for normal interactive installs.
- `.msi` installer for managed Windows environments.

The installers are intentionally small because DevDeck uses the system
Microsoft Edge WebView2 runtime instead of bundling a browser engine. If WebView2
is missing, the installer downloads and installs the WebView2 bootstrapper
silently during setup.

---

## Architecture

```
React + Vite + TypeScript (src/)
    ↓  Tauri IPC invoke()
Rust backend (src-tauri/src/)
    ├── commands/                                — #[tauri::command] handlers (registered in lib.rs)
    ├── prs/ work_items/ pipelines/ pr_review/   — domain services
    ├── repos/ search/ settings/ snooze/         — repos, palette search, settings, snooze
    ├── home_bot/ agent_notes/ auto_agent/       — Home orchestrator, notes, automated runs
    ├── inbox_insight/ providers/ github/        — Inbox summaries and provider adapters
    ├── sync/                                    — background sync loop + sync:updated events
    ├── orgs.rs / projects.rs / auth.rs          — organizations, projects, auth providers
    ├── db/ shared_cache/                        — SQLite cache (schema v39) & shared cache mirror
    └── secrets.rs                               — keyring (Windows Credential Manager)
         ↓
crates/azdo-client/ & crates/github-client/      — independent REST clients
```

The `azdo-client` crate is independent of Tauri, making it easy to test with `wiremock`.

Credentials are stored exclusively in **Windows Credential Manager** via the `keyring` crate. They are never written to SQLite or config files.

---

## Contributing

Pull requests are welcome. Please open an issue first for significant changes.

- Rust code: `cargo fmt` + `cargo clippy -D warnings` must pass.
- TypeScript: `pnpm tsc --noEmit` must pass.
- All new Tauri commands must be added in all four places: `lib.rs`, the domain service, `azdoCommands.ts` (wrapper, Zod schema, and browser demo branch), and the calling React feature (see `AGENTS.md` for details).

---

## License

[MIT](LICENSE)
