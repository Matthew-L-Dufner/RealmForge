# Security

RealmForge is an offline desktop app. It stores everything in local world folders and makes no
requests to the internet at runtime, with one opt-in exception: *Analyze with Claude* in the import
dialog (see below). Players can also join a DM's game from their own PCs on the same network or a
private network app (*Hosting a game*, below); that is off unless the DM turns it on. This file
describes how the app is hardened and how to report a problem.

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
- The Player View window and the joined-game window may call only the few channels they need
  (`setIpcChannelGuard`); anything else is refused.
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

**Hosting a game** (`src/main/services/gameHost.ts`, `gameClient.ts`, `gameWire.ts`, `hostIdentity.ts`,
`gameStores.ts`, `src/main/ipc/game.ts`, `src/shared/gameProtocol.ts`)

This lets a DM's players watch the campaign from RealmForge on their own Windows PCs, in the same
room (home network) or online through a private network app such as Tailscale or ZeroTier, act on
their own character and open what the DM shares with them.
RealmForge has no servers, relays or accounts and still makes no requests to the internet.

- *Off by default.* Nothing listens until the DM clicks *Start hosting* in the Players panel of an
  open campaign. The app then listens on one TCP port (default 47610, 1024–65535 allowed) and only
  on the addresses the DM ticks, never on all interfaces. Hosting stops when the DM stops it, the
  campaign or world closes, a backup is restored or the app quits. When Windows asks whether
  RealmForge may use the network, allow it on **private networks** only.
- *TLS 1.3 only, no web server.* Messages are length-prefixed JSON over TLS 1.3 (key exchange
  X25519MLKEM768, then X25519 or P-384). There are no HTTP pages, nothing a browser can open.
- *Certificate pinning.* The host makes a self-signed ECDSA P-384 certificate once (valid for 20
  years, from 2020 so a PC whose clock runs behind still accepts it). The invite link carries the
  certificate itself (about 500 characters), and the player's app trusts that certificate and
  nothing else for the game: it is the only certificate authority for the connection, TLS
  certificate checks stay on, and in place of the host-name check (an invite names IP addresses,
  which the certificate doesn't list) the host must show exactly that certificate, byte for byte.
  The app checks this again when TLS is up, before it sends anything. Any other certificate ends
  the connection ("That isn't the DM's RealmForge"). Invite links name IP addresses only, so
  joining never looks anything up in DNS.
- *Invites and pairing.* Each invite is for one character: a 128-bit random code, valid for 24
  hours and one use, cancellable. A link never joins by itself: the player's app asks *Join <game>
  as <character>?* first, and the DM's app asks *Allow / Refuse*. Allowing pairs that PC with
  its own 256-bit device secret, so it can come back without an invite (*Ask me each time* makes
  the DM approve every reconnect). *Remove this PC* forgets the pairing; *Disconnect* ends the
  session.
- *Secrets at rest.* The host keeps only SHA-256 hashes of invite codes and device secrets and
  compares them in constant time. Pairings are in the DM's user-data folder
  (`game-hosting.json`, per world and campaign), never in the world folder, so world files,
  campaign files and backups never carry them. The host key is encrypted with `safeStorage`
  (`game-host.bin`); the player's paired games and device secrets too (`joined-games.bin.json`).
  Without OS encryption both are kept in memory for the session only.
- *Limits.* At most 8 players. A connection must authenticate within 10 seconds. Five failed
  joins from one address within a minute and that address is refused for the rest of the minute.
  Messages from players are capped at 64 KB and rate-limited; a malformed message, or anything but
  a join before joining, closes the connection. Silent connections time out.
- *What leaves the DM's PC.* Only the player-safe Player View frame (`buildPlayerFrame`: no DM
  notes, hidden pins or combatants, monster HP or anything under fog) and that player's own
  character (`buildPlayerSheet`: stats, HP, conditions, slots, spells, what they carry; never its
  notes or item notes, or another player's sheet beyond the party bar). While paused, no new
  frames are sent. Images are sent only when a frame shown to that player names them, and only regular files
  in the world's `maps/`, `tokens/` and `handouts/` folders.
- *Player actions are requests, not edits.* A player's app sends `act` messages (move their own
  token, damage / healing / temporary HP, conditions, spell slots, casting, concentration, death
  saves, Heroic Inspiration, dice rolls, asking to buy). Each is checked for shape and ranges, then
  in the DM's Main process: the sender is connected and paired with that character (a player can
  only ever act on their own PC), the DM's setting for that kind of action (*Apply*, *Ask me first*,
  *Off*), *Take over*, a paused game, the past view, and that a vendor is shared with that player.
  The DM's window then checks it against the character (the spell is on their list, a slot is
  free, the token is on the battle map, it's their turn when moves are limited to turns, the item
  is in stock and they can pay) and applies it through the DM's own tools. Dice are rolled in the
  DM's app. At most 12 actions per player wait for an answer (5 of them for the DM's approval);
  unanswered ones are refused after 20 seconds, approvals after 10 minutes. Every action is listed
  in the Players panel with undo and goes to the session log.
- *Sharing.* What the DM shares (a vendor, a handout, a map's image) goes only to everyone or to
  the one character it is shared with. A vendor carries its name and, per item, the name, the
  party's price and how many are left: never the page text, item notes, the buy rate or the
  ledger. A map carries its name and image only (no fog, pins or tokens). The host serves only the
  files of items shared with that player. The shared list and the action settings are kept with
  the pairings in user data, not in the world.
- *Video clips.* A clip handout must be MP4 or WebM, checked by its header (an `ftyp` box, not
  QuickTime; or an EBML header with the doc type `webm`), at most 60 MB. Clips are sent in the
  same checked chunks as images.
- *On the player's PC.* Game images and clips stay in memory and are shown in the joined-game
  window through `rforge-remote://`; nothing from the game is written to disk except the pairing.
- *Animated maps.* A map video is sent to a player only when it is 60 MB or less (larger ones go
  as their still frame), checked by its header like clips; animated GIF maps are images.

### Animated maps (map videos)

- Map videos are MP4 or WebM files checked by their header (QuickTime refused), up to 1 GB, copied
  into the world's `maps/` folder as they are. Other video formats are refused, never converted.
- An import never sends a video through the renderer: Main checks the file and keeps its path under
  a random token for that session (`services/videoStage.ts`); the review only carries the token,
  and the import copies the file Main checked. A token Main didn't issue names nothing.
- Each video's still frame is drawn by the DM's window and sent back as a PNG, which Main checks
  before saving it.
- `rforge-asset://` and `rforge-remote://` answer byte ranges for videos, streamed from disk. Videos
  and GIFs are served with `Access-Control-Allow-Origin: *` so the app's own windows can draw their
  frames on a canvas; the schemes are registered only inside the app and still resolve paths
  inside the open world (or the joined game's memory) only.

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
