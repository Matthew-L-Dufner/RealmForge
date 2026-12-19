# CLAUDE.md — RealmForge (Windows D&D DM Campaign Manager)

Read this file before making architectural decisions or creating new modules.

---

## 1. Project Overview
RealmForge is an **offline-first Windows desktop application** for D&D 5e / 2024 Dungeon Masters. It combines an interactive map canvas (static images + `.dd2vtt`/`.uvtt`), a bi-directional wiki, quest tracker, combat manager, NPC/monster builder, PC dashboard, loot/XP tracker, random tables, and a detached Player View window. See `PRD.md` for the full feature list and phase plan.

**Worlds and campaigns:** the top-level unit is a **World** (a folder on disk). A world holds the shared setting and any number of **Campaigns** played in it. On launch the DM either creates a world (→ World Hub, then creates campaigns) or quick-starts a campaign (a world of the same name is created behind the scenes). App screens: `WelcomePage` (no world open) → `WorldHubPage` (world open, no campaign) → the main shell (campaign active).

**Current status:** Phases 1 (foundation + map engine), 2 (World Wiki, Quests, NPCs/Monsters with bundled SRD, Party Dashboard, `[[links]]` + backlinks), 3 (Combat, Random Tables, Loot & XP, encounter zones) 4 (Player View sync with fog of war and handouts, Calendar, Session logger, Quick-reference) 5 (Shops & economy) 6 (NPC & monster tracker: routines, operations; campaign timeline with past view, revert and saved states; game rules setting), 7 (Saves page, autosaves, `.rfcampaign` export/import, duplicate/branch, copy or move a campaign between worlds) 8 (import expansion: notes folders / Obsidian, D&D Beyond character sheets, encounters from text, 5etools / Foundry / Improved Initiative / Homebrewery monsters, characters, encounters, events and handouts in bundles), 9 (SRD spells & magic items compendium, spellcasting on party cards, items into loot) 10 (Player View for the party: party bar, quest board and what the party knows, show to players from wiki pages and NPCs, movable fog/grid panels), 11 (world backups: `.rfworld` export/import, back up now, automatic scheduled backups, restore), 12 (3.5e rules: 3.5e stat blocks, encounter levels, XP by character level, 3.5e quick reference, SRD 3.5 monsters/spells/magic items), 13 (import a whole folder, incl. folders synced by Google Drive / OneDrive apps: notes, documents, character sheets, bundles, monster files and images in one review) 14 (lore reactions: world entries and quests react to PCs, items, magic, classes, species and traits; notifications when they meet in play, Lore inbox, import), 15 (house rules that run: a catalogue of editable setting rules applied on character sheets, in combat and to world text; rules documents import as house rules) and 16 (variant rules as toggles: popular optional rules in the house rules catalogue, run in the attack roller, combat tracker, party cards, rests, loot, shops and the Player View) are complete. Phase 17 is in progress: species adjustment overlays (validated `.overlay.json` packs with a published JSON Schema, on PCs, NPCs and monsters, the exhaustion clock on the game clock, combat turn-start effects, import) are done; the homebrew library is next. Phases 18 (professions & gathering) and 19 (crafting & rules import) are planned in `PRD.md`.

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
├── CLAUDE.md, PRD.md, README.md, SECURITY.md
├── docs/                        # IMPORT_FORMAT.md, SPECIES_OVERLAYS.md, examples/ (synthetic thornbound.overlay.json)
├── schemas/                     # realmforge_species_overlay_v1.schema.json (published JSON Schema, bundled with ?raw)
├── electron.vite.config.ts      # main / preload / renderer (2 HTML entries) builds
├── electron-builder.yml         # NSIS packaging
├── drizzle.config.ts            # drizzle-kit → src/main/db/migrations
├── vitest.config.mts
├── tsconfig.{base,node,web}.json
├── src/
│   ├── shared/                  # Used by every process (no Node/DOM imports)
│   │   ├── domain.ts            # Domain types (worlds, maps, pins, wiki, creatures, quests, characters)
│   │   ├── statblock.ts         # 5e StatBlock shape (+ optional `d35` 3.5e block: BAB/grapple, Fort/Ref/Will, …) + SrdMonster
│   │   ├── richtext.ts          # TipTap JSON helpers: extractLinks, docToPlainText, EntityRef
│   │   ├── importBundle.ts      # .rforge.json bundle types, normalizeBundle (validation), mergeBundles
│   │   ├── markdown.ts          # light markdown → TipTap doc (bundle content/notes, [[links]])
│   │   ├── monsterFormats.ts    # 5etools / Foundry / Improved Initiative JSON → bundle creatures; Homebrewery markdown → plain stat block text
│   │   ├── compendium.ts        # SRD spell / magic item types, compendium ids ("spell:5.2:fireball", "item:3.5:ring-of-protection"), editionForRules, rarity values, 3.5 spell/item fields
│   │   ├── spellcasting.ts      # character Spellcasting: slots from classes (2014/2024, multiclass, pact; none in 3.5e), castSpell, rests, normalize
│   │   ├── tracker.ts           # NPC/monster tracker simulation: stepTracker (patrol/schedule/guard/wander/follow/flee), dueSteps
│   │   ├── economy.ts           # coins ↔ copper, price parsing, paying with change, shop pricing/haggle/stock/restock
│   │   ├── calendar.ts          # in-game calendars (Harptos/Gregorian/custom), minutes ↔ dates, formatting
│   │   ├── playerView.ts        # PlayerFrame: the player-safe data the Player View window renders
│   │   ├── houseRules.ts        # house rule catalogue: kinds, params + defaults, HOUSE_RULE_META, describeParams, normalizeParams, activeRules
│   │   ├── pcSheet.ts           # character sheet JSON (PcSheet): languages, saves, armor, attacks, scaling features, renown, death saves; normalizeSheet
│   │   ├── speciesOverlay.ts    # species adjustment overlays: format types, validateOverlay (matches the JSON Schema), readOverlayPack, character state, the exhaustion clock (stepOverlayClock)
│   │   └── bundleGuide.ts       # Claude chat prompt, API system prompt + JSON schema for bundles
│   ├── main/                    # Electron Main (Node.js)
│   │   ├── index.ts             # Lifecycle, windows, rforge-asset:// protocol
│   │   ├── ipc/                 # handle.ts (typed helper), world.ts (world:* + campaign:*), maps.ts (maps/pins/zones/playerView), lore.ts (lore:* reactions + alerts, houseRules:*), overlays.ts (overlays:* packs, schema),
│   │   │                        # codex.ts (wiki/creatures/quests/characters/links/portrait),
│   │   │                        # play.ts (encounters/tables/loot/xp/shops/trackers/operations), timeline.ts (timeline:* + the past-view IPC interceptor), table.ts (playerView relay, mapState fog/party, handouts incl. usePortrait, knowledge, calendarEvents, sessions, sessionLog), importer.ts (import:* file read/apply, ai:* Claude analysis, app:copyText)
│   │   ├── db/
│   │   │   ├── schema.ts        # Drizzle schema (worlds, campaigns, maps, map_pins, map_zones,
│   │   │   │                    #   wiki_pages, creatures, quests, characters, entity_links,
│   │   │   │                    #   encounters, random_tables, loot_items, xp_awards,
│   │   │                    #   map_states, handouts, calendar_events, sessions, session_log,
│   │   │                    #   shop_states, shop_transactions, trackers, operations,
│   │   │                    #   campaign_checkpoints, campaign_saves, party_knowledge, lore_reactions, lore_alerts, house_rules, species_overlays)
│   │   │   ├── client.ts        # Single active connection (ConnectionManager)
│   │   │   ├── migrate.ts       # Bundled-SQL migration runner
│   │   │   ├── repo.ts          # All queries; take `db` as a parameter (unit-testable)
│   │   │   ├── timeline.ts      # Campaign snapshots: checkpoints, snapshotAt (past view), revertCampaign, named saves
│   │   │   └── migrations/      # drizzle-kit output — never hand-edit applied files
│   │   └── services/            # Electron-free, unit-tested logic
│   │       ├── worldManager.ts     # worlds (create/quick-start/open/close), campaigns, recent list; export/import world, backups, restore (exclusive queue)
│   │       ├── worldPackage.ts     # .rfworld files: writeWorldFile (online backup + assets, fingerprint), extract (import), restoreWorldFile, renewWorldId
│   │       ├── backupManager.ts    # backup settings per world (userData), list/prune/delete, automatic schedule (due, runScheduled)
│   │       ├── fileNames.ts        # sanitizeFolderName
│   │       ├── assetStore.ts       # copy files into campaign; safe path resolution
│   │       ├── mapImporter.ts      # images + UVTT → maps rows
│   │       ├── vttParser.ts        # .dd2vtt / .uvtt / .df2vtt parser
│   │       ├── urlGuard.ts         # "is this one of our own pages?" (navigation + IPC sender checks)
│   │       ├── imageInfo.ts        # PNG/JPEG/WebP/GIF/SVG dimension sniffing
│   │       ├── bundleImporter.ts   # applyBundle(): bundle → rows in one transaction (name resolution, map images)
│   │       ├── importFiles.ts      # readImportFile (documents, bundles, images), scanImportFolder / readFolderFile (folder import guards)
│   │       ├── zip.ts              # minimal ZIP writer (sync + async streaming) and readers (Buffer, ZipFile from disk); CRC-checked, no ZIP64
│   │       ├── docxText.ts         # WordprocessingML reader → DocBlocks (ZIP via zip.ts)
│   │       ├── campaignPackage.ts  # .rfcampaign export/import, duplicate/branch (campaign id remapping, used-world closure)
│   │       ├── claudeAnalyzer.ts   # opt-in Claude API document analysis (the app's only network call)
│   │       └── secretStore.ts      # API key encrypted with safeStorage in userData
│   ├── preload/
│   │   ├── index.ts             # contextBridge → window.api
│   │   ├── types.ts             # IpcContract + RealmForgeApi + assetUrl()
│   │   └── env.d.ts             # `window.api` typing for the renderer
│   ├── renderer/                # DM window (React)
│   │   ├── index.html, main.tsx, App.tsx, index.css (theme tokens)
│   │   ├── stores/              # zustand: uiStore, worldStore, mapStore, diceStore, srdStore,
│   │   │                        #   collection.ts (factory) → codexStores (useWiki/useCreatures/useQuests/useParty/
│   │   │                        #   useEncounters/useTables/useLoot/useXpLog/useHandouts/useKnowledge), tableRollStore,
│   │   │                        #   entityIndex.ts (search/open any linkable entity), importStore (import dialog flow),
│   │   │                        #   mapStateStore (fog/party, undo), playerViewStore, gameClock (advanceTime), sessionLogStore (logToLiveSession),
│   │   │                        #   shopStore (shop counter: trades applied from Main's results), trackerStore (runTrackerTick),
│   │   │                        #   pastLock (past view flag, blockedInPast), timeTravel (viewAt, returnToPresent, revert, saves),
│   │                        #   campaignFiles (export/import/duplicate/copy-to-world),
│   │                        #   compendiumStore (lazy SRD spells/items, Compendium page state), compendiumActions (add spell to a PC, cast, concentration, item → wiki page + loot),
│   │                        #   knowledgeActions (what the party knows: setKnown, showEntityToPlayers, presentHandout),
│   │                        #   worldBackups (backups panel: back up now, schedule, folder, restore, export world),
│   │                        #   loreStore (alerts, presence per context, raise/loreMeet/lorePresence/loreCast, dedupe; useReactions is in codexStores),
│   │                        #   houseRulesStore (useActiveRules / currentRules; useHouseRules is in codexStores), houseRuleActions (PC HP with temp cap + death saves, downed option),
│   │                        #   overlayStore (useOverlays, useOverlayView / currentOverlayView, combatantOverlay)
│   │   ├── lib/                 # Pure logic: diceEngine, mapMath, debounce, pins, dnd (5e rules/HP math), wiki, quests, entities,
│   │   │                        #   encounter (difficulty/initiative), tables, loot (coins/XP levels), zones, utils,
│   │   │                        #   import: pdfLayout (pdf.js items → blocks), statblockText, docAnalyzer (+ encounters in text), importReview,
│   │   │                        #   notesImport (notes folder / Obsidian → bundle), characterSheet (PDF form fields → PC),
│   │   │                        #   folderImport (folder review: image map/handout guess, embedded images, duplicates, skipped notes),
│   │   │                        #   fog, playerFrame (buildPlayerFrame), gameTime, sessions, rulesReference, rulesReference35 (3.5e skills + rules, OGC), shopCounter,
│   │   │                        #   rules35 (3.5e CR, XP award table + shares, EL, party level, treasure per EL, attack lines),
│   │   │                        #   compendium (SRD text blocks, dice, filters, item → wiki markdown, bundle spell matching),
│   │   │                        #   panelPos (floating panel clamp + saved position), backups (interval labels, sizes, relative times),
│   │   │                        #   lore (reaction matching: meetMatches, castMatches, spellTags, nearbySources, shopSources, dedupe keys),
│   │   │                        #   houseRules (rules engine: trait DC, armorClass, saves, resolveAttack, crit modes, flanking, bleed, action pips, death saves, scaling, renown, renameTerms, light, reminders),
│   │   │                        #   variantRules (optional rules: healing potions, rest minutes, XP split/milestones, carried weight + encumbrance, exhaustion mode, hit dice + level-up HP),
│   │   │                        #   rulesImport (offline house-rule recognizer: houseRulesFromBlocks, splitHouseRuleSections, markdownToBlocks),
│   │   │                        #   speciesOverlays (overlay engine: overlayView, characterArmorClass, hpAbility, conSaveAbility, turnStartEffects, triggerWeakness)
│   │   ├── data/                # srd-5.1.json, srd-5.2.json, compendium-5.1.json, compendium-5.2.json (generated, CC-BY-4.0),
│   │   │                        #   srd-3.5.json, compendium-3.5.json (generated, OGL 1.0a Open Game Content) + SRD-NOTICE.md, OGL-1.0a.txt
│   │   ├── components/{ui,layout,map,dice,editor,codex,wiki,creatures,quests,party,combat,tables,loot,shops,tracker,timeline,saves,import,playerView,reference,compendium,backups,lore,rules,overlays}/
│   │   └── pages/               # WelcomePage, WorldHubPage, MapsPage, WikiPage, QuestsPage, NpcsPage, PartyPage,
│   │                            #   CombatPage, TablesPage, LootPage, CompendiumPage, CalendarPage, SessionsPage, TrackerPage, SavesPage, HouseRulesPage, SpeciesPage, SettingsPage
│   └── player-view/             # Second window: renders PlayerFrames (map + opaque fog, handout, blank, initiative, clock)
├── scripts/build-srd.mjs        # Regenerates src/renderer/data/srd-*.json from 5e-bits/5e-database
├── scripts/build-compendium.mjs # Regenerates src/renderer/data/compendium-*.json (spells, magic items) from 5e-bits/5e-database
├── scripts/build-srd35.mjs      # Regenerates srd-3.5.json + compendium-3.5.json from a local clone of olimot/srd-v3.5-md (+ source fixes)
└── tests/                       # Vitest
```

---

## 5. Architecture & Conventions

### Security & IPC
* Every window: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`. Navigation and `window.open` are blocked for every web contents (`app.on('web-contents-created')`); navigation is only allowed to the app's own pages (`services/urlGuard.ts`). All browser permission requests are denied.
* `handle()` rejects IPC calls whose sender frame isn't one of the app's own pages — always register channels through it, never with raw `ipcMain`.
* Packaged builds set Electron fuses in `electron-builder.yml` (no `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` or `--inspect`). Playwright's `_electron.launch` needs `--inspect`, so drive packaged builds over `--remote-debugging-port` + `chromium.connectOverCDP` instead.
* Never commit secrets or world data; see `.gitignore` and `SECURITY.md`.
* **Typed IPC, one contract:** add the channel signature to `IpcContract` in `src/preload/types.ts`, implement it with `handle('<domain>:<method>', ...)` in `src/main/ipc/`, then expose it in `src/preload/index.ts` as `window.api.<domain>.<method>()`. The renderer never touches `ipcRenderer` directly.
* Native dialogs (open/save) are shown from Main inside the handler, not the renderer.
* **Asset protocol:** world files are served as `rforge-asset://world/<relative path>` (build URLs with `assetUrl()` from `@preload/types`). The handler resolves paths against the *open* world folder via `resolveAssetPath()`, which rejects traversal/absolute paths. The CSP in each `index.html` allows `rforge-asset:` for images.

### Data
* **Offline-first:** never make HTTP requests at runtime. Bundle fonts (we use system fonts: Segoe UI / Cascadia), icons and SRD data locally.
  * The **only** exception is the opt-in *Analyze with Claude* import step (`services/claudeAnalyzer.ts`). It runs in Main via `@anthropic-ai/sdk`, only when the DM clicks the button, and only with their own key from `SecretStore` (`safeStorage`, userData). Never store the key in a world or return it to the renderer, and never add other network calls. Model and request settings live in `claudeAnalyzer.ts`; the server-side refusal fallback is enabled there.
* **Import pipeline:** every source becomes an `ImportBundle` (`shared/importBundle.ts`, format in `docs/IMPORT_FORMAT.md`).
  * PDF: pdf.js runs in the renderer, then `lib/pdfLayout`.
  * PDF form fields: a fillable character sheet (D&D Beyond export, official sheet) becomes one player character (`lib/characterSheet`) instead of a document.
  * DOCX, TXT and MD: `services/importFiles.ts` (`readImportFile`) → `DocBlock[]` (Homebrewery markdown is rewritten first, `homebreweryToText`). Single images (PNG/JPEG/WebP/GIF, checked by header) become a map or handout row.
  * Notes folders / Obsidian vaults: Main reads the `.md` files (hidden folders and symlinks skipped, size-capped) → `lib/notesImport` builds the bundle; notes are named after their files so `[[links]]` resolve.
  * Folders (`import:openFolder`, or a dropped folder through `import:readPath`): `scanImportFolder()` (`services/importFiles.ts`) reads the notes now and only *lists* the other files (PDF, DOCX, text, JSON, PNG/JPEG/WebP/GIF) with their type and size, skipping hidden names, `node_modules`, links, system/lock files and anything over the caps, and gives every other skipped file a reason (Google Docs links, `.doc`, VTT maps, `.rfcampaign`…). Main keeps the scan as a folder session (random id); the renderer reads files one at a time with `import:folderFile(id, path)`, which only serves paths from that scan (`readFolderFile`: inside the folder, still a regular file, same type, images checked by their header). `importStore.loadFolder` turns each file into review rows as for single files, then `combineParts` (`lib/folderImport`) tags each row with its file, unticks later rows with the same kind and name (`duplicateOf`) and images that notes embed. Images become maps or handouts (`guessImageKind`; an image-only row can switch between the two, `kindOptions(kind, source)`). *Analyze with Claude* sends only the documents' text (`folderBlocks`, after a confirm bar with the size) and replaces only `fromDocument` rows. Nothing is written to the folder, and no network is used: cloud drive folders work because their apps sync them to disk.
  * Blocks become a bundle via `lib/docAnalyzer` (offline, incl. encounters such as "4 goblins", matched against world creatures + SRD) or Claude.
  * Bundle files are read directly; foreign monster JSON (5etools, Foundry, Improved Initiative) is detected first by `convertMonsterFile()`.
  * Campaign sections (characters, encounters, calendar events, campaign handouts) need an open campaign and are skipped with a warning on the World Hub. Main matches encounter creatures by name (singular/plural) against the bundle and the world; SRD stats are attached in the renderer (`fillEncounterStats`), since the SRD lives there.
  * The DM reviews the rows (`lib/importReview`), then Main re-validates with `normalizeBundle()` and writes everything with `applyBundle()` in one transaction.
  * When you add fields to an entity, update the bundle types, `normalizeBundle`, `applyBundle`, `ENTRY_SHAPES`/`ANALYSIS_JSON_SCHEMA` in `bundleGuide.ts` and the docs together.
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

### Rich text, links & entities
* Every long-form text field (wiki content, creature/quest/character notes) is a TipTap document stored as JSON (`RichDoc`) and edited with `components/editor/RichEditor` (mount it with `key={entityId}`; it reads `value` only on mount).
* **Entities** are anything linkable: `EntityRef = { kind: 'wiki' | 'creature' | 'quest' | 'character' | 'map' | 'encounter' | 'table', id }`. Typing `[[` opens autocomplete (and can create a location/NPC/lore page on the fly); links are `wikiLink` nodes that render the target's *live* title.
* Links are indexed in `entity_links` by the repo's create/update functions (`syncLinks` + `extractLinks`), never by the renderer. `campaign_id` on a link is the scope of the *source*, so backlinks from another campaign's quests stay hidden. A quest's giver counts as a link. Deleting an entity removes its outgoing links and unlinks pins that pointed at it.
* Map pins can point at an entity (`map_pins.entity_kind/entity_id`); entries list those pins under "On the map".
* Open entities with `openEntity(ref)` (drawer, keeps the current page) or `openEntityPage(ref)` (navigates). New linkable kinds must be added to `ENTITY_KINDS`, `entityIndex.build()`, `EntityDrawer` and `openEntityPage`.
* Collections loaded over IPC use `createCollectionStore()` (optimistic update + debounced save). `worldStore` loads/resets/flushes them via `loadCodex`/`resetCodex`/`flushCodex`.
* **SRD data** is bundled JSON (lazy-loaded chunk, never fetched at runtime). Keep the CC-BY-4.0 attribution (SRD 5.1/5.2) and the OGL 1.0a notice and text (SRD 3.5: `data/OGL-1.0a.txt`, section 15 notices) in `data/SRD-NOTICE.md` and the Settings › Licenses section. The OGL forbids using Product Identity (e.g. the game's trademarked name and book titles) as an indication of compatibility: keep UI labels neutral ("2024 rules", "SRD 3.5", "3.5e").

### Player View
* The player window never reads the database. The DM window builds a **player-safe** `PlayerFrame` with `buildPlayerFrame()` (`renderer/lib/playerFrame.ts`, unit-tested) and `PlayerViewSync` publishes it (debounced ~80 ms) through `playerView:publish`; Main keeps the latest frame and forwards it as `playerView:frame`. Main sends `playerView:status` when the window opens or closes.
* Anything DM-only is filtered in `buildPlayerFrame`: pins that aren't `playerVisible` or sit under fog, hidden combatants, monster HP (players get `healthOf()` descriptions), notes. When you add data to the frame, add a test that DM-only fields stay out.
* Fog of war is an ordered list of `FogShape` edits over a fully fogged map (`reveal` cuts with `destination-out` in its own Konva layer, `hide` paints back). It lives in `map_states` per campaign + map with the party token. `addFogShape` collapses whole-map edits; the DM sees fog at 50 %, players opaque.
* Handout images are copied into `handouts/` (checked to be real PNG/JPEG/WebP/GIF, no SVG). A handout is world-scoped unless `campaign_id` is set. An image handout's `text` is its caption.
* **Party bar:** `PlayerFrame.party` (when `settings.showParty`) carries each PC's name, portrait, HP/temp HP, a health word, conditions (plus "Exhaustion N"), the concentration spell name and, at 0 HP in 5e/5.5e, the death save marks (`deathSaves`; null when the death saves house rule is `hidden`, `FrameInputs.hideDeathSaves`) — never notes, coins, spells or abilities.
* **What the party knows** (`party_knowledge`, campaign content): one row per wiki page or NPC the party has discovered (`entity_kind` `wiki` | `creature`, a note in the players' words, `discovered_at` = the campaign clock as shown, i.e. the calendar start when unset). Quests are shared with `quests.player_visible`. Toggles live on the quest editor (`QuestBoardToggle`), wiki pages / NPCs / pins (`PartyKnows`) and the drawer's Board mode (`BoardControls`); deleting an entity drops its rows (`forgetEntity`).
* **Board scene** (`boardScene()` in `playerFrame.ts`): shared quests (finished ones only with `board.finished`), sorted by status, without hidden stages, rewards, XP or notes; the giver's name only if the party knows that NPC. Known locations/shops go to Places, factions/lore/items to Lore, creatures to People (with portrait); a parent is named only if it is known too. Page content and DM notes never go out, only the knowledge note.
* **Show to players** (`ShowToPlayers` on wiki pages and NPCs → `showEntityToPlayers`): creates a campaign handout with `entity_kind/entity_id` set to the source, from the text selected on the page (captured on mouse-down) or the party's note, optionally the portrait (`handouts:usePortrait` copies it into `handouts/` after the same image check) or a chosen image, then shows it (opening the window if needed). Blocked in the past view.

### Calendar & sessions
* In-game time is whole minutes since year 0 in `campaigns.game_time`; the calendar config is JSON in `campaigns.calendar` (null = Harptos). Change time with `advanceTime()` / `setGameTime()` (`stores/gameClock.ts`), never by patching the campaign directly, so the live session log stays complete.
* Only one session per campaign is `live` (`updateSession` ends the others). Use `logToLiveSession(kind, text)` for automatic log entries (combat start/end, XP, quest status, time); it is a no-op when no session is live.

### Shops & economy
* A shop is a wiki page of type `shop`; its `data.inventory` is the world's base stock and list prices (free text such as "50 gp", read with `parsePriceCp`). Per-campaign stock (`sold` counts), shopkeeper attitude, buy rate, restock period and items bought from the party (`extra`) live in `shop_states` (campaign + shop). Trades go in `shop_transactions`.
* Trades run in Main (`shopBuy` / `shopSell` / `undoShopTransaction` in `repo.ts`), each in one transaction that moves coins (stash or a character's purse), loot rows and stock together. Each trade stores the signed coin change (and a loot snapshot when selling) so it can be undone exactly. The renderer flushes pending party, loot and campaign saves before a trade, then applies the returned records without saving them again (`useShopCounter`).
* Restock is lazy: `getShopState` with the current game time resets `sold` when `restockDays` have passed. Coin math lives in `shared/economy.ts`; `lib/loot.ts` re-exports `COIN_CP`/`coinsToCp` from it.

### NPC & monster tracker
* Tracker tokens (`trackers`) and operations (`operations`) are campaign content. A token has a position on one map, a `mode` and a `routine` JSON (patrol path + loop, schedule stops by minute of day, anchor, zone, wander radius, follow distance, flee-when-Bloodied). Speeds are feet per in-game minute; map pixels per foot come from the grid calibration (`pxPerFoot`).
* Movement is computed by `stepTracker()` in `shared/tracker.ts` (pure, unit-tested) and applied in Main by `tickTrackers()` in one transaction, which also fires operation steps whose deadline the clock passed (`dueSteps`, each step fires once via `firedAt`). Main reads party tokens, zones and running encounters (Bloodied creatures) from the database, so the renderer flushes those stores before a tick.
* `advanceTime()` / `setGameTime()` call `runTrackerTick(from, to)` (queued, so overlapping advances stay in order; it goes through `timeline:advance`, which checkpoints first). Taking the clock back moves nothing and fires nothing: it opens the past view (see Campaign timeline). Wander targets are seeded by token id and in-game hour, so results are deterministic.
* The Player View gets only `playerVisible` tokens outside the fog, as `{ id, x, y, color, label }` where `label` is the token's `playerLabel` — never its DM name, notes or routine.

### Campaign timeline (past view, revert, saves)
* Each forward clock move goes through `timeline:advance(from, to)`: Main records a **checkpoint** of the campaign at `from` (`recordCheckpoint`: deflated JSON `CampaignSnapshot` of every campaign-scoped table plus the stash; identical consecutive states are skipped, checkpoints after `from` are dropped, at most `MAX_CHECKPOINTS`), then runs the tracker tick. The renderer flushes every campaign store first (`flushCampaignData`).
* Taking the clock back (`advanceTime` with a negative amount, `setGameTime` to an earlier time) never changes the campaign: `useTimeTravel.viewAt(t)` asks Main for `timeline:view`. Main builds the state at `t` (`snapshotAt`: latest checkpoint ≤ t, trackers stepped and operation deadlines fired up to t) and, until `timeline:present`, an **IPC interceptor** in `handle()` answers campaign reads (`quests:list`, `pins:list`, `mapState:get`, …) from it and refuses campaign writes. The renderer reloads its stores, shows the past time on the clock and `PastBanner`; edits are refused early by `blockedInPast()` (collection stores created with `campaignScoped: true`, map state, pins/zones, trades, XP, timeline fields of `patchCampaign`), map dragging is off and the Player View keeps showing the present.
* **Revert** (`timeline:revert`) and **restore a save** (`timeline:restore`) replace the campaign's rows in one transaction (`PRAGMA defer_foreign_keys`), dropping rows whose map or shop page was deleted since and clearing references to deleted NPCs/wiki pages; both can save the current state first (`SaveFirstDialog`). Sessions, the session log and handouts are not part of snapshots. When you add a campaign table, add it to `TABLES` in `db/timeline.ts`, the snapshot type, the interceptor's reads/blocked domains and the restore sanitising.
* **Autosaves:** `campaign_saves.kind` is `manual` or `auto`. `timeline.autoSave()` keeps the newest `MAX_AUTOSAVES`; renaming an autosave makes it manual. Main autosaves when a live session ends (`sessions:update`), before `import:apply`, and before a revert/restore without a named save (`keepCurrent`). The renderer flushes campaign stores before ending a session.

### Compendium & spellcasting
* SRD spells and magic items are bundled per edition (`data/compendium-5.1.json`, `-5.2.json`, lazy chunks loaded by `useCompendium.load`). They are **not** database rows: they are linkable as `EntityRef { kind: 'compendium', id }` with ids `spell|item:<5.1|5.2|3.5>:<slug>` (`compendiumId` / `parseCompendiumId`, slugs `[a-z0-9-]`). Links to them are indexed in `entity_links` like any other, so backlinks work; `usedWorld` and the id remap ignore them (every install ships the data).
* The entity index (`[[` autocomplete, `Ctrl+K`, pickers) holds the campaign edition's entries (`editionForRules`: 5.5e → SRD 5.2, 5e → 5.1, 3.5e → 3.5), ranked after world entries. `EntityDrawer` shows any edition via `CompendiumDetail`.
* A character's `spellcasting` column (`Spellcasting` in `shared/spellcasting.ts`) holds slots and spent slots for levels 1–9, Pact Magic, the spell list (`ref` = compendium id, or null for homebrew) and `concentration`. With `autoSlots` the slots follow the class string and level (`withAutoSlots`, by `spellRulesFor(campaign.rules)`), recomputed by `createCharacter` and when the editor changes classes or level. Main cleans it with `normalizeSpellcasting` on update and in the past view (older snapshots have no column).
* A PC's concentration lives on the character; the combat tracker reads and writes it there (monsters keep `combatant.concentration`). Damage toasts the CON save DC (`concentrationDc`), 0 HP ends it (`applyDamageToConcentration`), a long rest clears it.
* Adding a compendium magic item to loot (`addItemToLoot`) reuses the world's `item` wiki page of the same title or creates one from the SRD text (`itemPageMarkdown`, linked back to the entry), then creates the loot row with `itemValueGp`, attunement and weight (`itemWeightLb`). Bundle characters' `spells` are matched to the compendium in the renderer (`fillCharacterSpells`) before review, like `fillEncounterStats`.

### Lore reactions
* A **lore reaction** (`lore_reactions`) belongs to a source (`source_kind` `wiki` | `creature` | `quest`, `source_id`) and names a trigger (`trigger_kind`: `character` with `target_ref` = PC id, `item` with an optional `target_ref` = item wiki page, `spell`, `school`, `damage`, `class`, `species`, `trait`), a `target` text, an attitude, the reaction, a check (`check_text`) and `muted`. Scope: `campaign_id` is null for reactions on wiki pages and creatures (world content) and set for quest sources and character triggers (`reactionScope` in the repo decides; the renderer never passes it). Deleting a source drops its reactions; deleting an item page clears `target_ref`; deleting a PC drops reactions to them and nulls alerts' `character_id` (`forgetEntity`).
* **Alerts** (`lore_alerts`, campaign content) record each time one came up: reaction, character, `context` (`LORE_CONTEXTS`: combat, cast, map, shop, quest), a detail line, the live session and the campaign clock, `dismissed`. `lore:raise` is a campaign write (refused in the past view). Lore tables follow the handouts / session-log model: they are in `.rfcampaign` files (world reactions via `usedWorld`, sources and item pages included) but not in timeline snapshots; revert/restore drops campaign reactions whose quest or PC is gone.
* **Matching** is pure (`lib/lore.ts`, unit-tested): `meetMatches(reactions, sources, { characters, loot })` (items: loot carried by a PC or in the stash by page id or name, PC notes; class/species/trait: whole-word, accent-insensitive `mentions`), `castMatches` (spell by compendium id or name, school, damage types from the SRD text via `spellTags`, 3.5e energy/descriptors mapped with `SAME_DAMAGE`). Magic triggers fire only on casts.
* **Triggers** (`components/lore/LoreWatcher`, renders nothing): running encounters (their creatures, with the PCs in them), the party token within `MEET_RADIUS_FT` (60 ft × `pxPerFoot`) of a pin or tracker token linked to the source, the shop counter drawer (`shopSources`: the page and the NPC named in its Shopkeeper field). Each context keeps a presence list (`setPresence`) and only sources that just arrived are matched. Quests raise on becoming active/completed (`QuestEditor` → `loreMeet('quest')`); `castCharacterSpell` calls `loreCast`, which matches against everything present. Opening a page raises nothing: `ReactionsPanel` shows "Matches the party now" instead, so the real meeting still alerts.
* **Dedupe:** one alert per reaction (and per spell for casts) per live session, or per in-game day without one (`dedupeScope`, `matchKey`); the seen set is rebuilt from the alert history (`seenFromAlerts`). The watcher waits for `useLore.ready` (set by `worldStore` after the campaign loads) so reopening the app mid-combat doesn't repeat alerts.
* UI: `ReactionsPanel` on wiki pages, NPCs and quests; `CharacterReactions` ("Who reacts to …") on the character editor; `LoreAlertCard` (bottom right, steps left of an open drawer, hidden while the inbox is open); `LoreInboxDrawer` from the top bar's badge. Raised alerts go to `logToLiveSession('lore', …)`.
* **Import:** `ImportBundle.reactions` (`BundleReaction`: source name, optional `sourceKind`, trigger, target, attitude, reaction, check); `normalizeBundle` also reads `loreReactions` on creatures, wiki entries and quests and trigger/attitude aliases (`pc`, `race`, `background`, `magic-school`…). `applyBundle` resolves the source (this bundle first, then the world; creature → wiki → quest), item pages and PCs; character and quest reactions need a campaign. Notes: a `## Reactions` / `Lore reactions` list (`reactionsInMarkdown`, `parseReactionLine`). Review rows have kind `reaction` and follow a renamed source.

### House rules
* A **house rule** (`house_rules`, world content: in `.rfworld`, and every rule goes into `.rfcampaign` files with its id kept) has a `kind` from `HOUSE_RULE_KINDS` (`shared/houseRules.ts`), typed `params` (`HouseRuleParamsMap`, always read through `normalizeParams(kind, raw)`, which fills defaults), the DM's `text`, `editions` (game rules it applies to; empty = all) and `enabled`. A campaign switches single rules off with `campaigns.house_rules_off` (rule ids). `HOUSE_RULE_META` gives each kind its label, area, where it takes effect, default title/text and editions; `reference` is the only kind the app doesn't run (`isAutomated`). Catalogue defaults stay neutral (standard formulas, SRD language names, no renamed terms, one enchantment per effect): a DM's setting lives only in their world, from the House Rules page or an import, never in the source or tests (the repository is public). Kinds with a list (`terms`, `languages`, `enchantments`) and `reference` may have several rules; the others are single-valued.
* **Never read rules directly:** use `activeRules(rules, edition, off)` → `ActiveRules` (merged term pairs, languages, enchantments, one value per single-valued kind, `null` when off). In React `useActiveRules()`, elsewhere `currentRules()` (`stores/houseRulesStore.ts`). `noRules()` is the no-house-rules baseline: tools must behave as before Phase 15 with it.
* **Character sheet:** `characters.sheet` (`PcSheet` in `shared/pcSheet.ts`, campaign content) holds languages, save proficiencies/base saves (3.5e), armor (`auto` = AC computed by `armorClass`), attacks (enchantment ids, material), the trait ability, scaling features, renown per faction page and death saves (`optionUsed` for the downed option). Read it with `normalizeSheet`; timeline snapshots and `.rfcampaign` files from before Phase 15 have none. Restore drops renown on deleted faction pages (`sheetWithoutMissingFactions`); `usedWorld` exports those faction pages.
* **Engine** (`lib/houseRules.ts`, pure, unit-tested in `tests/phase15.test.ts`): `traitSaveDc`, `armorClass` (5e/3.5e armor presets, natural armor DEX cap +2 without the rule, light metal, masterwork), `savingThrows`, `resolveAttack` (threat range with keen steps and `keenFloor`, crits, concussive near misses, sharpness, adamantine vs constructs, bleed as a `CombatCondition` with `damage`), `turnStartDamage`, `actionCount`/`actionPips`, `rollDeathSave`/`downedOptions`/`deathSavesAfterHp`/`pcHpPatch`, `featureValue`/`improvedFeatures`, `renownIssues`, `renameTerms`/`renameDeep` (skips `KEEP_KEYS` such as ids and refs), `renamedLanguage`, `passivePerceptionIn`, `turnReminders`, `stackTempHp`.
* **Where it runs:** party cards and `CharacterSheetRules`/`DeathSaves` (character editor); `ArmorSync` (mounted in `App`, renders nothing) rewrites `ac` for characters with `armor.auto` whenever the rules, edition or sheet change (not in the past view); every HP box passes the temp HP cap to `applyHpChange`; PC HP changes go through `applyPcHp` (`houseRuleActions`) so death saves follow. Combat: `CombatantRow` action pips (`combatant.spent`, `actions` override), `delayTurn`/`actNow` in `lib/encounter.ts` (`delayed`, `resumeAfter`; the order is kept), bleeding damage at the start of the bleeding combatant's turn, `AttackRoller` for PC attacks, `turnReminders`. Text: `StatBlockView`/`CompendiumDetail` show renamed terms and languages; SRD creatures are renamed when added to the world or an encounter (`renameDeep`). Party page light setting (`passivePerceptionIn`), the grid panel's travel scale preset, renown warnings, the quick reference **House** tab.
* **UI:** `pages/HouseRulesPage` (catalogue grouped by `HOUSE_RULE_AREAS`, add from the catalogue, world switch, *Use in this campaign*), `components/rules/HouseRuleEditor` + `RuleParams` (settings per kind, tables for languages/terms/enchantments) + `RuleText` (`ruleTextBlocks`: `-` lists and `|` tables).
* **Import:** `ImportBundle.houseRules` (`BundleHouseRule`: kind, title, text, params object or JSON string, editions; aliases in `HOUSE_RULE_ALIASES`, top-level `rules` accepted). `applyHouseRules` (`bundleImporter.ts`) updates a rule of the same kind and title, else the world's only rule of a single-valued kind, else creates one (with a warning on each update); the review marks those rows `updates`. Offline: `analyzeDocument` runs `houseRulesFromBlocks` (`lib/rulesImport.ts`) first; a rules document (`isRulesDocument`: rules title/file name, or mostly rule items) becomes house rules only, and *House Rules* sections inside other documents are split out (`splitHouseRuleSections`). The recognizer reads `itemsOf(blocks)` (sections, `Label: body` items, nested lists as `sub`, `|` rows as tables; DOCX nested list levels are indented by `docxText`) and maps items to kinds (`matchItem`), language and enchantment tables (`languagesFrom`, `enchantmentsFrom`, merged-cell rows realigned), unrecognised items to `reference`. Notes of kind `rules` (folder/title words in `notesImport`) become house rules too. *Analyze with Claude* has `houseRules` in `ANALYSIS_JSON_SCHEMA` (params as a JSON string) and `HOUSE_RULE_SHAPES` in the prompts. Tests use synthetic rules text only: never commit a DM's rules document.
* **Optional rules** (Phase 16, single-valued kinds with neutral catalogue defaults, `noRules()` keeps every tool as before): `critDamage` (`critDamageRoll`: doubleDice / maxPlusRoll / doubleTotal, 5e only in `resolveAttack`), `initiative` (`rollInitiatives`: individual / byType shares a roll by `refId` or base name / side; `rerollNewRound` after `nextTurn` in `EncounterView`), `monsterHp` (`monsterHp`/`maxOfFormula`, the HP select in `AddCreatures`), `deathSaves` (DC in `rollDeathSave`, `hidden` keeps them off the party bar), `flanking` (`resolveAttack({ flanking })`, the attack roller's checkbox, a reminder), `concentration` (`concentrationDc(damage, rule)`), `potions` (`components/party/DrinkPotion` on party cards and PC combatants → `drinkPotion` in `houseRuleActions`: heals through `applyPcHp`, uses up the loot row), `resting` (`restMinutes`: the Party page rest buttons call `advanceTime`; presets fix the minutes), `levelling` (`xpModeFor` overrides `campaign.xpMode`, `xpEach` full split in `AwardXpDialog`), `encumbrance` (`carriedWeight` from `loot_items.weight_lb` + `sheet.otherGearLb`, `encumbrance` on `PartyCard`, speed penalty), `exhaustion` (`exhaustionMode`; without the rule 5e campaigns show the 2014 effects), `levelUpHp` (*Level-up HP* button in `CharacterEditor`: `hitDieFor` picks the class that grew, `levelUpHp`), `shopRates` (Main: `defaultBuyPct`; a shop follows it until the DM sets a rate, `shop_states.buy_pct_set`, reset with `buyPctSet: false`). The recognizer reads them in `matchVariant` (`lib/rulesImport.ts`), placed before the downed/delay checks.
* When you add a kind: `HOUSE_RULE_KINDS`, its params interface + `defaultParams` + `normalizeParams` + `describeParams` + `HOUSE_RULE_META`, `ActiveRules`/`activeRules`, `RuleParams`, the engine and the tool it changes, `HOUSE_RULE_SHAPES`/aliases, the recognizer if documents state it, and `docs/IMPORT_FORMAT.md`.

### Species adjustment overlays
* An **overlay** (`species_overlays`, world content: in `.rfworld`; `.rfcampaign` files carry the ones their characters, NPCs and monsters use via `usedOverlays`) is a `realmforge.species_overlay/1` definition (`shared/speciesOverlay.ts`, docs in `docs/SPECIES_OVERLAYS.md`) keyed by its own `id` (`key`, unique per world). **Everything the JSON Schema (`schemas/realmforge_species_overlay_v1.schema.json`) refuses, `validateOverlay` refuses** (tests compile the schema with ajv, a devDependency): when you change the format, change both and regenerate the schema with the same structure, then bump the schema version only for incompatible changes. Unknown fields are warned about and dropped; `$`/`x-` keys are ignored.
* Nothing about a particular overlay is built into the app: no names, tags or rules from a DM's setting in source, tests or docs (the repository is public). Use the synthetic example (`docs/examples/thornbound.overlay.json`).
* **State** (`CharacterOverlayState`, read with `normalizeOverlayState`) is on `characters.overlay` (campaign), `creatures.overlay` (world, with the NPC's `level`) and `Combatant.overlay` (each monster copy, copied when added; `combatantOverlay` falls back to the creature's). Characters reference overlays by `overlayId` = the definition's id, so re-imports keep bearers; deleting an overlay keeps states, renaming the id (`updateSpeciesOverlay` → `renameOverlayKey`) moves characters, creatures and encounter combatants.
* **Engine** (`lib/speciesOverlays.ts`, pure): `overlayView(def, state, { abilities, level })` gives steps 1–L at once, the variant's milestones from `forkLevel`, ability bonuses → modifiers → locks, substitutions, natural armor (base + full DEX), DR, healing, resource cap and tier, the clock status, suppressions (clock thresholds, exposed weaknesses, round suppressions; feature ids count as tags; built-in tags `resource_tiers`, `natural_armor`, `damage_reduction`), totals and traits. Read it in React with `useOverlayView`, elsewhere `currentOverlayView`.
* **Where it runs:** `OverlayPanel` (character editor, NPC stat block tab, expanded combat row), `OverlayLine` (party cards, combat rows), `characterArmorClass` (auto-armor AC in `ArmorSync` and `withArmorAc`'s `acOf`), the *Level-up HP* button (`hpAbility`), concentration toasts (`conSaveAbility`), the walking speed on party cards, and `EncounterView`'s turn start (`expireSuppressions` for every bearer, then `turnStartEffects`: healing at ≥ 1 HP, exposure damage).
* **Exhaustion clock:** thresholds at `initialGraceHours + (n−1)·stepHours`; feeding (`fedState`) resets hours, not levels. At the last level `torpor` = stasis, `soul_consumption` = dying until `hoursAtMaxLevel` reaches `graceHoursBeforeFatal`, then fatal. Main runs it for campaign PCs in `timeline:advance` (`tickOverlayClocks`, events → toasts and the session log via `trackerStore`); the past view steps snapshot characters' clocks too. NPC overlays are set by hand.
* **Import:** `ImportBundle.overlays` (definitions, checked by `readOverlayPack` in `normalizeBundle`), `overlay` on bundle creatures/characters (id string or object, `overlayField`). A file that is an overlay (or a list) is a bundle of overlays (`readImportFile` checks `isOverlayPack` before monster formats), so `.overlay.json` files work alone and in folders. `applyBundle` saves overlays first (`saveSpeciesOverlay`, a warning when one replaces the world's) and warns about bearers of unknown ids. Review rows have kind `overlay` (`updates` = the replaced overlay's name). The Species Adjustments page imports packs directly (`overlays:openPack` → `OverlayPackDialog`) and saves the schema (`overlays:saveSchema`).

### Game rules
* **Game rules** (`campaigns.rules`: 3.5e / 5e / 5.5e, default 5.5e) set new encounters' difficulty rules (`rulesEdition`: 2024 / 2014 / 3.5e), the quick reference edition, the SRD picker's default (`monsterSrdForRules`), the compendium edition (spells, magic items), the spell slot rules (`spellRulesFor`) and which house rules apply (`editions`).

### 3.5e rules
* **Stat blocks:** a 3.5e stat block is a `StatBlock` with `d35` set (`isStatBlock35`): the shared fields keep size, type, AC, hit points, speed, abilities, skills, CR (as printed, "1/3"), alignment and special abilities (`traits`); `d35` holds initiative, touch/flat-footed AC, BAB, grapple, attack/full attack lines, space/reach, special attacks/qualities, Fort/Ref/Will (`null` = no save), feats, environment, organization, treasure, advancement, level adjustment and `nonabilities`. `StatBlockView`/`StatBlockEditor` hand these to the `*35` components. Bundles carry them as `stats.d35` (`normalizeD35`; empty strings stay empty). `ANALYSIS_JSON_SCHEMA` and `DOCUMENT_ANALYSIS_SYSTEM` stay 5e-only (the offline analyzer and *Analyze with Claude* read 5e stat blocks); the Claude chat prompt documents `d35`.
* **SRD 3.5** (`srd-3.5.json`, `compendium-3.5.json`) is generated by `scripts/build-srd35.mjs` from a local clone of the olimot/srd-v3.5-md Markdown SRD; known source gaps (missing alignments in the animal/vermin chapters, merged Attack rows, a few missing BAB/attack lines) are fixed in the script (`CHAPTER_DEFAULTS`, `D35_FIXES`), and every monster must pass `normalizeBundle` unchanged (test). 3.5 spells have per-class levels (`classLevels`, filters and level groups use the chosen class's level), `levelText`, `schoolText`, domains, target, saving throw and SR; items have aura, caster level, construction, market price (`priceGp`, used as the loot value) and weight. 3.5e encounters' "4 goblins" match SRD names such as "Goblin, 1st-Level Warrior" through `withShortNames`.
* **Encounters** (`lib/rules35.ts`, `combatDifficulty(rules, partyLevels, enemies)`): encounter level from the creatures' CRs (+2 per doubling of power), party level = average (−1 for ≤ 3 characters, +1 for ≥ 6), tiers Easy / Challenging / Very difficult / Overpowering, treasure per EL, and XP per character from the SRD award table by that character's own level, divided by the number of characters (`xpShares35`). Combatants from 3.5e blocks use `d35.init` and carry no 5e XP. Concentration in 3.5e is a Concentration check (DC 10 + damage + spell level).
* **XP shares:** `xp_awards.shares` (JSON `{ characterId, xp }[]`, null = even split) lets an award give each character a different amount; `awardXp` sums them and `undoXpAward` takes back exactly each share. `AwardXpDialog` with `crs` computes the 3.5e shares, each editable. Levels use the 3.5e table (`xpTable(rules)` in `lib/loot.ts`).
* **Spells per day** are set by hand in 3.5e (`slotsForClasses`/`withAutoSlots` do nothing; the editor hides the switch and Pact Magic). 0-level spells per day are not tracked.
* **Quick reference:** the 3.5e tab (`QuickRefEdition '3.5e'`) searches `RULE_SECTIONS_35` / `SKILLS_35` in `lib/rulesReference35.ts` (Open Game Content, keep its header).

### Campaign files & portability
* A `.rfcampaign` file is a ZIP (`services/zip.ts`) written by `services/campaignPackage.ts`: `manifest.json` (format + version, campaign fields, save and checkpoint lists, asset list), `campaign.json` (current snapshot, sessions, session log, campaign handouts), `world.json`, `saves/<id>.json`, `checkpoints/<time>.json` and `files/<world-relative path>`. Bump `CAMPAIGN_FORMAT_VERSION` on incompatible changes; `readCampaignFile` refuses newer versions.
* Export includes the world content the campaign **uses** (`usedWorld`: pins, zones, map states, trackers, quest givers, loot pages, shops, encounter creatures, operation owners, links, shared pins pointing at the campaign's rows, then parents, world pins/zones on used maps and links out of used entries until nothing new turns up) or, optionally, the whole world.
* Import (`importCampaignPackage`) gives the campaign and every campaign row (in the current state, every save and checkpoint) fresh UUIDs with a deep string remap (`remapIds`), so a file can be imported many times. World rows keep their ids and are inserted with `onConflictDoNothing`, so copying into a world that already has them doesn't duplicate anything; world asset files are copied only if missing, campaign files (portraits, handout images) under new names. Everything is written in one transaction (`defer_foreign_keys`); copied files are removed on failure.
* Duplicate/branch uses the same path inside one world without world content (`duplicateCampaign`; a branch starts from a save without history). Copy/move to another world (`WorldManager.copyCampaignToWorld`) opens the target's `world.db` with `openDatabase` next to the current connection, imports and closes it; a move then deletes the source campaign. Dialogs live in Main (`campaign:export`, `campaign:importFile`, `campaign:chooseWorld`); the renderer flushes the open campaign first (`useCampaignFiles`).
* When you add a campaign table or a world reference from campaign rows, update `TABLES`/the snapshot (timeline) **and** `usedWorld`, the id list in `importCampaignPackage` and the campaign-asset list if it stores files.

### World files & backups
* A `.rfworld` file is a ZIP (`services/zip.ts`, `writeZipAsync` streams entries from disk) written by `writeWorldFile()` in `services/worldPackage.ts`: `manifest.json` (format + version, kind `export`/`manual`/`auto`, label, the world and its campaigns, last migration, fingerprint, file list), `world.db` (a `sqlite.backup()` snapshot switched to journal mode DELETE, so it is consistent while the app keeps writing) and `files/<maps|tokens|handouts>/…`. The `backups/` folder is never included. Bump `WORLD_FORMAT_VERSION` on incompatible changes; files whose last migration this build doesn't know are refused.
* Reading: `ZipFile` reads entries from disk and checks sizes and CRCs; only `isAssetPath` entries are unpacked (through `resolveAssetPath`), and the database is checked (`quick_check`, one world row) before it is used. **Import world** (`WorldManager.importWorldFile`) unpacks into a new empty folder `<parent>/<name>` (or `<name> (2)`) and opens it on the World Hub. The world keeps its id, unless a world with that id is open or in the recent list: the copy then gets a new id (`renewWorldId` updates `worlds` and every `world_id` column found in the schema).
* **Backups** are `.rfworld` files in `<world>/backups/` or a folder the DM chooses. Settings (interval 0/1/6/24/168 h, how many automatic backups to keep, folder) are per world id in userData `backup-settings.json` (`BackupManager`), not in the world, since the folder is machine-specific. Manual backups are kept until deleted; automatic ones are pruned to the newest `keep`. An automatic backup is skipped when the fingerprint (sha256 of the database snapshot + asset sizes) matches the newest backup. The scheduler state (last check, last error) is per world id **and folder**, so copies keep separate schedules. Older `world-*.db` backups in the default folder are listed as `legacy` and restore the database only.
* The schedule runs in Main (`ipc/world.ts`): a check every 5 minutes and 5 s after a world opens. `WorldManager.exclusive()` queues backups, exports and restores one at a time, and `settle()` waits for them before the connection closes or another world opens. The renderer writes pending edits first (`useWorldBackups` → `clockIdle()` + `flushCampaignData()`).
* **Restore** (`backups:restore`) closes the Player View, backs up the current state first by default (automatic, label "Before restore", never pruned by that run), closes the connection, swaps `world.db` (WAL side files removed, the old file kept until the swap succeeds) and brings back missing asset files, then reopens the world on the World Hub. A backup of another world is refused (use Import world). The UI is `components/backups/WorldBackups` (Settings › Backups and the World Hub's *Backups* dialog); *Export world…* is on the World Hub and in Settings › Storage, *Import world…* on the Welcome page.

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
* **Map tool panels** (fog, grid) use `components/map/FloatingPanel`: drag by the header (pointer capture, so the drag never reaches the canvas), arrow keys on the grip (Shift = 64 px), collapse, double-click to reset. Position and collapsed state are kept in `localStorage` (`rf.panel.<id>`) and clamped to the map area with `clampPanel` (`lib/panelPos.ts`) on drag and resize.
* **Keyboard:** `Ctrl+K` command palette (also rolls dice expressions), `Esc` closes drawers. Combat: `N` next turn, `B` back. Map tools: `V` select, `P` pin, `R` ruler, `C` calibrate, `Z` encounter zone (click points; Enter, double-click or the first point closes it; right-click undoes a point), `G` grid panel, `W` VTT walls, `O` fog of war (`1` box, `2` brush, `3` polygon, `Alt` inverts reveal/hide, `Ctrl+Z` undo), `T` place the party token, `A` place an NPC/monster tracker token (patrol paths: click waypoints, right-click removes the last, Enter/Esc finishes), `F` fit, `+`/`-` zoom. Player View window: double-click or `F11` full screen, `Esc` leaves it. Map-local `Esc` (clear ruler / zone draft) is handled in the capture phase before the global handler.

---

## 6. Workflow
1. **Build phase by phase.** Finish and verify a phase's acceptance criteria before starting the next.
2. **Typecheck & test** (`npm run typecheck && npm test`) after every major feature.
3. **Windows compatibility:** use `path.join()` for filesystem paths, never hard-coded `/` (except the portable stored-path format above). Sanitize user-supplied folder names with `sanitizeFolderName()`. New worlds default to `Documents\\RealmForge\\<World Name>`.
