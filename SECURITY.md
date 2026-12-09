# Security

RealmForge is an offline desktop app. It makes no network requests at runtime and stores
everything in local world folders. This file describes how the app is hardened and how to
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

## For contributors

- Never commit secrets: `.env*`, signing certificates (`*.pfx`, `*.p12`), keys and `.npmrc`
  are git-ignored. Code-signing credentials belong in environment variables
  (`CSC_LINK`, `CSC_KEY_PASSWORD`), never in `electron-builder.yml`.
- Never commit world data (`*.db`, world folders); it may contain a player's personal notes.
- Keep new windows on `secureWebPreferences()` and new IPC channels on `handle()`.
- Don't add runtime network requests, `dangerouslySetInnerHTML`, or `shell.openExternal` with
  user-controlled URLs that aren't `https://`.
- Run `npm audit --omit=dev` before a release: it should report 0 vulnerabilities. Advisories that
  only affect build tools (electron-builder, drizzle-kit) don't ship in the installer.
