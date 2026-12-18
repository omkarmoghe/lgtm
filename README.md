# LGTM

Make PR reviews less shitty.

## Architecture

| `src` Folder    | Responsibility                                                                                                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/bun/`         | Application backbone: window/bootstrap wiring, persistent settings, OS credential storage, and typed RPC handlers. This is the only place that talks to the filesystem, keychain, or other privileged platform APIs.                     |
| `/bun/db`       | SQLite infrastructure. It owns the database file, lifecycle, pragmas, and versioned migration runner. Application tables are intentionally undefined until the schema is reviewed.                                                     |
| `/bun/github`   | Vanilla TypeScript GitHub REST client and pull-request endpoint adapter. It handles transport details, pagination, API errors, and translation of GitHub responses into app domain objects. It does not own application state.           |
| `/bun/services` | Domain orchestration. Services combine settings, credentials, GitHub endpoints, polling, dedupe, caches, diff validation, and review submission into operations the UI can request.                                                      |
| `/shared`       | Process-neutral domain code shared by Bun and the webview: RPC contracts, pull-request types, reference parsing, and unified-diff parsing. Code here stays pure TypeScript with no Electrobun, filesystem, network, or DOM dependencies. |
| `/view`         | The Preact application. Components own presentation and local interaction state only; they do not know how GitHub or credential storage work.                                                                                            |
| `/view/core`    | The thin client boundary for the view. It exposes typed API methods and DOM events while hiding Electrobun transport details from components.                                                                                            |

The dependency direction is intentional: view code depends on shared types, Bun services depend on shared types and GitHub adapters, and shared code depends on neither side. New external libraries should justify why the existing vanilla TypeScript boundary cannot solve the problem first.

## Commands

```bash
bun install
bun run dev        # Start Vite with HMR and launch the Electrobun window
bun run typecheck  # Type-check with tsc --noEmit
bun run build      # Build the Vite bundle and Electrobun app
```

If the Vite dev server is unavailable during development, the app falls back to the bundled view assets.
