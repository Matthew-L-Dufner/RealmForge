# CLAUDE.md — RealmForge (Windows D&D DM Campaign Manager)

Read this file before making architectural decisions or creating new modules.

---

## 1. Project Overview
RealmForge is an **offline-first Windows desktop application** for D&D 5e / 2024 Dungeon Masters. It combines an interactive map canvas (static images + `.dd2vtt`/`.uvtt`), a bi-directional wiki, quest tracker, combat manager, NPC/monster builder, PC dashboard, loot/XP tracker, random tables, and a detached Player View window. See `PRD.md` for the full feature list and phase plan.

**Worlds and campaigns:** the top-level unit is a **World** (a folder on disk). A world holds the shared setting and any number of **Campaigns** played in it. On launch the DM either creates a world (→ World Hub, then creates campaigns) or quick-starts a campaign (a world of the same name is created behind the scenes). App screens: `WelcomePage` (no world open) → `WorldHubPage` (world open, no campaign) → the main shell (campaign active).

**Current status:** Phase 1 (MVP foundation + map engine) is complete. Next is Phase 2 (World Wiki, Quests, NPCs/Monsters, Party Dashboard).

---

## 2. Tech Stack (Strict)
* **Desktop shell:** Electron 45 + `electron-vite` 6 (Vite 8)
* **Language:** TypeScript 5.9, strict mode (+ `noUncheckedIndexedAccess`)
* **Frontend:** React 19, Tailwind CSS v4 (`@tailwindcss/vite`), shadcn/ui-style primitives on `radix-ui`, `lucide-react`
* **Map canvas:** `konva` + `react-konva`
* **Database:** SQLite via `better-sqlite3` + `drizzle-orm` (Main process only, exposed via typed IPC)
* **Rich text (Phase 2):** `@tiptap/react` + `@tiptap/starter-kit`
* **State:** `zustand`
* **Tests:** `vitest`
* **Packaging:** `electron-builder` → Windows NSIS `.exe`

---

## 3. Commands
| Command | What it does |
|---|---|
| `npm run dev` | Launch the app with hot reload |
| `npm run typecheck` | `tsc` for both the Node (main/preload/tests) and Web (renderer) projects |
| `npm test` | Vitest unit tests (`tests/**/*.test.ts`) |
| `npm run build` | Typecheck + production bundle into `out/` |
| `npm run build:win` | Build + Windows NSIS installer into `release/<version>/` (run on Windows) |
| `npm run db:generate` | Generate a new SQL migration from `src/main/db/schema.ts` |

Run `npm run typecheck` and `npm test` after every major feature.

---

## 4. Folder Structure

```text
realmforge/
├── CLAUDE.md, PRD.md, README.md
├── electron.vite.config.ts      # main / preload / renderer (2 HTML entries) builds
├── electron-builder.yml         # NSIS packaging
├── drizzle.config.ts            # drizzle-kit → src/main/db/migrations
├── vitest.config.mts
├── tsconfig.{base,node,web}.json
├── src/
│   ├── shared/domain.ts         # Domain types used by every process (no Node/DOM imports)
│   ├── main/                    # Electron Main (Node.js)
│   │   ├── index.ts             # Lifecycle, windows, rforge-asset:// protocol
│   │   ├── ipc/                 # handle.ts (typed helper), world.ts (world:* + campaign:*), maps.ts (maps/pins/zones/playerView)
│   │   ├── db/
│   │   │   ├── schema.ts        # Drizzle schema (worlds, campaigns, maps, map_pins, map_zones)
│   │   │   ├── client.ts        # Single active connection (ConnectionManager)
│   │   │   ├── migrate.ts       # Bundled-SQL migration runner
│   │   │   ├── repo.ts          # All queries; take `db` as a parameter (unit-testable)
│   │   │   └── migrations/      # drizzle-kit output — never hand-edit applied files
│   │   └── services/            # Electron-free, unit-tested logic
│   │       ├── worldManager.ts     # worlds (create/quick-start/open/close/backup), campaigns, recent list
│   │       ├── assetStore.ts       # copy files into campaign; safe path resolution
│   │       ├── mapImporter.ts      # images + UVTT → maps rows
│   │       ├── vttParser.ts        # .dd2vtt / .uvtt / .df2vtt parser
│   │       └── imageInfo.ts        # PNG/JPEG/WebP/GIF/SVG dimension sniffing
│   ├── preload/
│   │   ├── index.ts             # contextBridge → window.api
│   │   ├── types.ts             # IpcContract + RealmForgeApi + assetUrl()
│   │   └── env.d.ts             # `window.api` typing for the renderer
│   ├── renderer/                # DM window (React)
│   │   ├── index.html, main.tsx, App.tsx, index.css (theme tokens)
│   │   ├── stores/              # zustand: uiStore, worldStore, mapStore, diceStore
│   │   ├── lib/                 # Pure logic: diceEngine, mapMath, debounce, pins, utils
│   │   ├── components/{ui,layout,map,dice}/
│   │   └── pages/               # WelcomePage, WorldHubPage, MapsPage, SettingsPage, PlaceholderPage
│   └── player-view/             # Second window (stub until the Player View phase)
└── tests/                       # Vitest
```

---

## 5. Architecture & Conventions

### Security & IPC
* Every window: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`. Navigation and `window.open` are blocked.
* **Typed IPC, one contract:** add the channel signature to `IpcContract` in `src/preload/types.ts`, implement it with `handle('<domain>:<method>', ...)` in `src/main/ipc/`, then expose it in `src/preload/index.ts` as `window.api.<domain>.<method>()`. The renderer never touches `ipcRenderer` directly.
* Native dialogs (open/save) are shown from Main inside the handler, not the renderer.
* **Asset protocol:** world files are served as `rforge-asset://world/<relative path>` (build URLs with `assetUrl()` from `@preload/types`). The handler resolves paths against the *open* world folder via `resolveAssetPath()`, which rejects traversal/absolute paths. The CSP in each `index.html` allows `rforge-asset:` for images.

### Data
* **Offline-first:** never make HTTP requests at runtime. Bundle fonts (we use system fonts: Segoe UI / Cascadia), icons and SRD data locally.
* **World isolation:** a world is a folder: `world.db`, `maps/`, `tokens/`, `handouts/`, `backups/`. One SQLite database per world holds a single `worlds` row and many `campaigns` rows. `WorldManager` always closes the previous connection before opening another world, and tracks the active campaign id (null on the World Hub).
* **World vs campaign scope — decide for every new table:**
  * *World content* (shared by all campaigns): maps, wiki/locations/factions/lore, NPCs & monsters, shops, items, random tables. Scope with `world_id` (or rely on the single world row).
  * *Campaign content*: quests, party/PCs, loot & XP, combat/initiative, session logs, calendar date, fog of war. Add `campaign_id NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE`.
  * *Either*: map pins and zones have a nullable `campaign_id` — `null` = shared world pin, otherwise campaign-only. Repo list functions take the active campaign id and return world rows + that campaign's rows. New pins default to world scope for Location/Shop/NPC and campaign scope for Quest/Encounter/Trap (toggle in the pin drawer).
  * Main-process handlers read the active campaign from `worlds.activeCampaignId`; the renderer never needs to pass it for reads.
* **Legacy Phase 1 folders** (`campaign.db`) are opened as worlds: the file is renamed to `world.db` and migration `0001_worlds` turns the old campaign into the world plus its first campaign.
* **Stored paths are portable:** asset paths in SQLite are relative to the world folder and use `/` (e.g. `maps/<uuid>.png`). Convert with `path.join(dir, ...rel.split('/'))` on disk.
* **Migrations:** edit `schema.ts` → `npm run db:generate` → commit the new SQL + `meta/`. SQL files are bundled with `import.meta.glob(..., '?raw')` and applied by `runMigrations()` (tracked in `__rf_migrations`), so packaged builds need no migration files on disk. `runMigrations()` turns foreign keys off around each migration (so SQLite table rebuilds work) and runs `foreign_key_check` before committing. Data migrations may be hand-written (e.g. `0001_worlds.sql`) as long as the matching `meta/*_snapshot.json` reflects `schema.ts`, so later `db:generate` runs diff correctly. Add a test that upgrades a database from the previous migration.
* **Repo functions** in `db/repo.ts` take the drizzle `db` as their first argument so tests can use an in-memory database.
* **`better-sqlite3` v13 ships N-API prebuilds** that load in both Node (Vitest) and Electron — no `electron-rebuild` and no Visual Studio build tools needed. `electron-builder.yml` sets `npmRebuild: false` and unpacks `*.node` from the asar.

### Auto-save
* All live-play edits (pin text, drags, grid settings, world/campaign settings) auto-save via `createDebouncedSaver()` (`renderer/lib/debounce.ts`, 400 ms, patches merged per id). Stores update optimistically, then persist. Drag-end saves flush immediately. No "Save" buttons.
* `worldStore` flushes pending saves (`useMaps.getState().flushAll()`) before switching campaigns or worlds; do the same for any new store with a debounced saver.

### Renderer
* `renderer/lib/` must stay **pure** (no DOM/React) — it is also compiled by the Node tsconfig and unit-tested.
* Only `better-sqlite3` and `drizzle-orm` are runtime `dependencies` (used by Main). Renderer libraries are bundled by Vite, so they go in `devDependencies` to keep the installer small.
* Path aliases: `@shared/*`, `@preload/*`, `@renderer/*`.

### UI & UX
* **Dark mode first:** tokens in `index.css` (`--color-background #0f1117`, `--color-card #1a1d27`, amber `--color-primary #f5b544`). Use token classes (`bg-card`, `text-muted-foreground`, `border-border`, `text-primary`), not raw hex, in components.
* **Non-destructive navigation:** details open in the right-hand `SlideOverDrawer` (`uiStore.drawer`) over the current page. The Maps page stays mounted (hidden) when switching pages, so zoom/pan survive.
* **Keyboard:** `Ctrl+K` command palette (also rolls dice expressions), `Esc` closes drawers. Map tools: `V` select, `P` pin, `R` ruler, `C` calibrate, `G` grid panel, `W` VTT walls, `F` fit, `+`/`-` zoom. Map-local `Esc` (clear ruler) is handled in the capture phase before the global handler.

---

## 6. Workflow
1. **Build phase by phase.** Finish and verify a phase's acceptance criteria before starting the next.
2. **Typecheck & test** (`npm run typecheck && npm test`) after every major feature.
3. **Windows compatibility:** use `path.join()` for filesystem paths, never hard-coded `/` (except the portable stored-path format above). Sanitize user-supplied folder names with `sanitizeFolderName()`. New worlds default to `Documents\\RealmForge\\<World Name>`.
