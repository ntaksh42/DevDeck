# DevDeck

A Windows desktop dashboard for Azure DevOps (with initial GitHub support). Manage pull requests, work items, inbox items, pipelines, and agent reviews across every project in your organization from a single keyboard-first window.

> **Status**: Pre-release (v0.x). Core features work; installers are unsigned and signed auto-updates are opt-in (disabled until signing keys are configured).

---

## Features

| Area | What you get |
|---|---|
| **My Reviews** | PRs assigned to you for review with vote status, merge-conflict badges, stale highlighting, local done/archive triage, and a local review-result preview panel |
| **My Work Items / Views** | Items assigned to you plus saved WIQL views with counts, pinning, per-view sort, and preview |
| **Work Item editing** | Stage state / assignee / priority / field changes and apply them in one request; comments with @mentions; field presets |
| **Inbox** | Action inbox for PR mentions/replies/reviews, snooze, and reminders |
| **Pipelines** | Browse runs, inspect logs/approvals, and manage watched pipelines |
| **Command palette** | `Ctrl+K` searches pull requests and work items first; prefix with `>` to run commands for the current screen |
| **Background sync** | Active PRs and work items are cached locally and refreshed in the background |
| **Authentication** | Personal Access Token (PAT) or Azure CLI — credentials stored in Windows Credential Manager |
| **Keyboard shortcuts** | `G` then a letter to switch views; `↑↓ J/K Home End PageUp/Down` in grids; `C` to copy URL; `?` shows or hides the key hint bar, `F1` opens the full list |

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

Switch views with a `G` key chain: press `G`, then `I` (Inbox), `R` (My Reviews), `W` (My Work Items), `V` (Work Item Views), `P` (Pipelines), `O` (Cross-org summary), or `S` (Settings). The bar at the bottom shows the keys for the current focus (`?` shows or hides it). Press `F1` for the full in-app shortcut list.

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

### My Work Items (`G` `W`) and Work Item Views (`G` `V`)

My Work Items lists items currently assigned to you. Work Item Views are saved WIQL queries with result counts; views can be pinned to the sidebar, reordered, and given per-view sort and columns.

In any work item grid you can stage changes (`S` state, `A` assignee, `P` priority, `F` cycles through the custom fields shown in the preview), apply them with `Ctrl+S`, and post comments with @mentions (`M`, then `Ctrl+Enter`).

### Command palette (`Ctrl+K`)

Searches pull requests and work items first (recent items and unsent reviews when empty, matching synced and Azure DevOps items as you type), with actions for the current screen, general commands, and Quick Pipelines listed below. Supports `#ID`, Azure DevOps URLs, and prefixes (`wi:`, `pr:`, `wiki:`, `inbox:`, `unsent:`). Prefix with `>` to show commands only, and press `?` on an empty box for search tips. Use the `G` chain to switch views.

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

```mermaid
flowchart TB
    subgraph FE ["Frontend — src/ (React + Vite + TypeScript)"]
        direction TB
        APP["app/<br/>Shell, nav, shortcuts, command palette, sync events"]
        FEAT["features/<br/>Inbox, PRs, work items, pipelines, search, wiki, settings"]
        COMP["components/<br/>Shared UI (DockableWorkspace, CommandPalette, dialogs)"]
        LIB["lib/<br/>azdoCommands.ts → commands/*.ts (Zod) → runtime.ts<br/>tauriEvents.ts"]
        APP --> FEAT --> COMP --> LIB
    end

    DEMO["Browser Demo — src/lib/demo/<br/>demoInvoke() (pnpm dev)"]

    subgraph BE ["Tauri Backend — src-tauri/src/ (Rust)"]
        direction TB
        CMD["commands/ + lib.rs<br/>#[tauri::command] handlers & AppError"]
        PROV["providers/<br/>Provider trait + capabilities()<br/>AzdoProvider / GithubProvider"]
        SVC["Domain Services<br/>prs/ work_items/ pipelines/ pr_review/ repos/<br/>search/ wiki/ github/ agent_notes/ auto_agent/<br/>inbox_insight/ settings/ snooze/ orgs.rs auth.rs"]
        SYNC["sync/<br/>Tokio SyncRunner (background refresh)"]
        DB[("db/<br/>SQLite cache<br/>azdodeck.sqlite3 (v43)")]
        SEC[("secrets.rs<br/>keyring")]
        CMD --> PROV --> SVC
        CMD -.->|"local ops"| SVC
        SYNC --> SVC
        SVC <--> DB
        SVC --> SEC
    end

    subgraph CRATES ["REST Client Crates — crates/ (Tauri-free)"]
        direction LR
        AZDO["azdo-client<br/>AdoClient (retry, 401/429/5xx)"]
        GH["github-client<br/>GitHubClient"]
    end

    subgraph EXT ["External Services & OS"]
        direction LR
        ADO_API["Azure DevOps<br/>REST API 7.1"]
        GH_API["GitHub API"]
        CRED[("Windows Credential<br/>Manager")]
        SHARED[("Shared SQLite Cache<br/>AzDoSharedCache/cache.db<br/>(shared with waypoint)")]
    end

    LIB -->|"Tauri IPC: invoke()"| CMD
    LIB -.->|"No Tauri runtime"| DEMO
    SYNC -.->|"sync:updated /<br/>action-inbox:updated"| LIB

    SVC --> AZDO -->|"HTTPS"| ADO_API
    SVC --> GH -->|"HTTPS"| GH_API
    SEC --> CRED
    SVC <-->|"shared_cache/"| SHARED

    classDef feNode fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef demoNode fill:#f3e8ff,stroke:#7c3aed,color:#4c1d95
    classDef beNode fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef crateNode fill:#d1fae5,stroke:#059669,color:#064e3b
    classDef storeNode fill:#fef9c3,stroke:#ca8a04,color:#713f12
    classDef extNode fill:#fee2e2,stroke:#dc2626,color:#7f1d1d

    class APP,FEAT,COMP,LIB feNode
    class DEMO demoNode
    class CMD,PROV,SVC,SYNC beNode
    class AZDO,GH crateNode
    class DB,SEC,CRED,SHARED storeNode
    class ADO_API,GH_API extNode
```

- **One-way frontend layers**: ESLint enforces `app` → `features` → `components` → `lib`. Only `src/lib/commands/runtime.ts` imports `@tauri-apps/api/core`, and Tauri events go through `src/lib/tauriEvents.ts`.
- **Dual runtime boundary**: On desktop, `invokeCommand()` calls Rust via Tauri `invoke()`. In plain browser preview (`pnpm dev`), it routes to `demoInvoke()` backed by fixtures in `src/lib/demo/`.
- **Provider abstraction**: Platform-specific commands go through the `Provider` trait (`src-tauri/src/providers/`), which exposes `capabilities()` so the UI only offers actions the active Azure DevOps or GitHub connection supports. Local-only commands (such as `settings` and `snooze`) call their services directly.
- **Independent REST clients**: `crates/azdo-client/` and `crates/github-client/` have no Tauri dependency, making them easy to test with `wiremock`.
- **Local persistence & secrets**: DevDeck keeps its private cache in `azdodeck.sqlite3` (schema v43) and mirrors raw Azure DevOps facts to `%APPDATA%\AzDoSharedCache\cache.db` via `shared_cache/` for sharing with waypoint. Credentials are stored exclusively in **Windows Credential Manager** via the `keyring` crate—never written to SQLite or config files.

---

## Contributing

Pull requests are welcome. Please open an issue first for significant changes.

- Rust code: `cargo fmt` + `cargo clippy -D warnings` must pass.
- TypeScript: `pnpm tsc --noEmit` must pass.
- All new Tauri commands must be added in all four places: `lib.rs`, the domain service, `azdoCommands.ts` (wrapper, Zod schema, and browser demo branch), and the calling React feature (see `AGENTS.md` for details).

---

## License

[MIT](LICENSE)
