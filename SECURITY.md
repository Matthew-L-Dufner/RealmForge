# Security

RealmForge is an offline desktop app. It stores everything in local world folders and makes no
network requests at runtime, with one opt-in exception: *Analyze with Claude* in the import
dialog (see below). This file describes how the app is hardened and how to
report a problem.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private
[security advisory form](../../security/advisories/new) for this repository instead, with steps
to reproduce and the affected version. You should get a reply within a week.

## How the app is hardened

**Electron windows** (`src/main/index.ts`)
- Every window runs with `contextIsolation`, `sandbox`, `webSecurity` on and `nodeIntegration` off.
- Navigation and redirects are only allowed to RealmForge's own bundled pages
  (`src/main/services/urlGuard.ts`). New windows are never opened; `https://` links go to the
  system browser. `<webview>` tags are refused.
- All browser permission requests (camera, microphone, location, notifications, USB, ...) are denied.

**IPC** (`src/main/ipc/handle.ts`)
- The renderer only reaches Main through the typed `window.api` bridge.
- Every IPC handler checks that the call comes from one of the app's own pages and rejects anything else.
- File dialogs are shown by Main, so the renderer never chooses arbitrary paths.

**Local files** (`src/main/services/assetStore.ts`)
- World files are served through the `rforge-asset://` protocol, which resolves paths inside the
  open world folder only and rejects `..`, absolute paths, drive letters and NUL bytes.

**Content Security Policy** (`src/renderer/index.html`, `src/player-view/index.html`)
- Scripts load only from the app bundle: no inline scripts, `eval`, plugins, frames or forms.
- The `ws://localhost` allowance that hot reload needs is removed from production builds.

**Packaging** (`electron-builder.yml`)
- Electron fuses switch off `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect`, turn on
  cookie encryption and only load app code from `app.asar`.
- Only `better-sqlite3` and `drizzle-orm` ship as runtime dependencies; everything else is bundled
  at build time.

**Imports** (`src/main/ipc/importer.ts`, `src/main/services/bundleImporter.ts`)
- Imported files are parsed as data only. PDFs are read by pdf.js in the sandboxed renderer:
  - fonts are not loaded;
  - its worker is a bundled same-origin script;
  - `eval` stays blocked by the CSP.
- Word files are read with a small ZIP/XML reader in Main, with a 200 MB size limit.
- Bundle map SVGs have `<script>` and `on…=` attributes removed before they are saved. SVGs are
  only ever shown as images, which never run scripts.
- Every bundle is re-validated in Main (`normalizeBundle()`) before anything is written, and the
  import is one database transaction.

**World and campaign files** (`src/main/services/worldPackage.ts`, `campaignPackage.ts`, `zip.ts`)
- `.rfworld` and `.rfcampaign` files are ZIPs read by a small reader in Main. Every entry's size
  and CRC is checked; only stored and deflated entries are read (no ZIP64).
- Only entries under `files/maps/`, `files/tokens/` and `files/handouts/` are unpacked, each path
  checked by `resolveAssetPath()` (no `..`, absolute paths or backslashes); anything else is ignored.
- The database inside is checked (`quick_check`, one world row, no migrations from a newer
  version) before it replaces or creates a world. Restoring refuses a backup of another world,
  and an import only ever writes into a new, empty folder.
- Backups never include the backups folder itself, and a world file can't be saved into the
  world's own maps, tokens or handouts folders.

**Optional Claude API analysis** (`src/main/services/claudeAnalyzer.ts`, `secretStore.ts`)
- This is the app's only network access. It is off until the DM saves their own Anthropic API key
  in Settings › Import, and it runs only when they click *Analyze with Claude* on a document.
- Only the extracted text of that one document goes to `api.anthropic.com`. The call is made from
  Main with the official SDK; the renderer can't make network requests.
- The key is encrypted with Electron `safeStorage` (DPAPI on Windows) in the app's user-data
  folder (`claude-api-key.bin`), never in a world folder or the database, and is never sent back to
  the renderer. Without OS encryption it is kept in memory for the session only.
- Claude's answer is treated as untrusted input and goes through the same validation and review
  screen as any file.

## For contributors

- Never commit secrets: `.env*`, signing certificates (`*.pfx`, `*.p12`), keys and `.npmrc`
  are git-ignored. Code-signing credentials belong in environment variables
  (`CSC_LINK`, `CSC_KEY_PASSWORD`), never in `electron-builder.yml`.
- Never commit world data (`*.db`, `*.rfworld`, `*.rfcampaign`, world folders); it may contain a player's personal notes.
- Keep new windows on `secureWebPreferences()` and new IPC channels on `handle()`.
- Don't add runtime network requests (the opt-in Claude analysis above is the only one),
  `dangerouslySetInnerHTML`, or `shell.openExternal` with
  user-controlled URLs that aren't `https://`.
- Run `npm audit --omit=dev` before a release: it should report 0 vulnerabilities. Advisories that
  only affect build tools (electron-builder, drizzle-kit) don't ship in the installer.
- The `overrides` in `package.json` patch build tools whose own ranges still pin vulnerable
  packages: `tar` 8 and `minimatch` 11 for electron-builder 26, node-gyp 13 (which uses `tar` 8)
  for `@electron/rebuild`, and a patched esbuild for drizzle-kit's unused `@esbuild-kit` loader.
  Drop each one when the parent's own release depends on a fixed version (electron-builder 27
  does). Never run `npm audit fix --force`: it downgrades electron-builder and drizzle-kit.
- The full `npm audit` still lists moderate advisories in electron-builder 26's `@electron/asar` 3
  → `glob` 7 and in its Squirrel.Windows chain (`electron-winstaller` → `temp` → `rimraf` 2 →
  `glob` 7). Their fixes are new majors of exact-pinned packages, so they stay until electron-builder
  27 is stable. Our NSIS build never calls that `glob`: electron-builder writes `app.asar` with
  `createPackageFromStreams`, which doesn't crawl the disk, and Squirrel.Windows isn't a target.
