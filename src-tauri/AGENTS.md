# Backend

## Services And Errors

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

## Database And Migrations

`AppDatabase` is a cloneable path wrapper that opens SQLite connections per call
via `rusqlite`. Schema migrations live in `src-tauri/src/db/migrate.rs:migrate()`
and use `PRAGMA user_version`; the current version is the `SCHEMA_VERSION`
constant in `src-tauri/src/db/mod.rs`. `migrate()` applies each `if current < N`
step in order and must stay repeatable; add a new numbered step rather than
editing an existing one.

## Shared Cache With Waypoint

`azdodeck.sqlite3` is private to DevDeck. To avoid duplicate API calls,
`src-tauri/src/shared_cache/` shares synced pull requests and work items with a
separate app (waypoint, its own repository) through
`%APPDATA%\AzDoSharedCache\cache.db`. That schema is its own contract: keep it to
raw Azure DevOps facts, and change it or its mappings (`prs/sync_fetch.rs`,
`work_items/sync.rs`) only in step with what waypoint expects.

## Background Sync

`sync/` runs a Tokio loop (`SyncRunner`) that periodically refreshes active
PRs, review PRs, and work items into the SQLite cache, then emits
Tauri events the frontend subscribes to: `sync:updated` after each cache write.
Read-only feature screens (My Reviews, My Work Items) render from
the cache and react to `sync:updated`; they do not call the REST API directly.
Use the `subscribeTauriEvent` helper in `src/lib/tauriEvents.ts` to subscribe and
invalidate the relevant TanStack Query keys. Code search and edit screens still issue
on-demand commands that hit the API.

## REST Client

The `azdo-client` crate should remain a reusable REST client. Route HTTP calls
through `AdoClient::get_json` and `post_json` so retry behavior, 401 handling,
429 `Retry-After`, and 5xx retries stay consistent. Default: 3 attempts, 250ms
base delay.

## Azure DevOps URLs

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
