# RealmForge

Offline-first campaign manager for D&D 5e Dungeon Masters: Windows desktop app built with Electron, React, Konva and SQLite.

## Getting started

Requires Node.js 22+.

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev`: run with hot reload
- `npm run typecheck`: TypeScript checks (main + renderer)
- `npm test`: unit tests (Vitest)
- `npm run build:win`: build the Windows installer (`release/<version>/RealmForge-Setup-<version>.exe`); run this on Windows

If `npm install` tries to compile `better-sqlite3` and asks for Visual Studio, install without scripts instead (the bundled prebuilt binary is used either way):

```bash
npm ci --ignore-scripts
node node_modules/electron/install.js
```

## Phase 1 features

- Start screen: **Create a World** or **Jump into a Campaign**; recent worlds with one-click resume
- Worlds hold any number of campaigns. Each world is one folder (`world.db`, `maps/`, `tokens/`, `handouts/`), and the World Hub lets you create, rename and delete campaigns. You can back up the world database.
- Map import: PNG/JPG/WebP/GIF/SVG and Universal VTT (`.dd2vtt`, `.uvtt`, `.df2vtt`) with walls, doors and lights, via a dialog or drag & drop
- Map canvas: pan, zoom, square or hex grid, scale calibration, multi-waypoint ruler with 5e travel times
- Map pins in six categories with DM-only/player-visible toggles, notes and sub-map links (shown as breadcrumbs). A pin is either shared across the world or belongs to one campaign. Pins save automatically.
- Dice roller (`2d20kh1+5`, `4d6dl1`, `3d6!`, `d20+3 adv`) with roll history
- `Ctrl+K` command palette, collapsible navigation rail, dark theme

See `CLAUDE.md` for architecture and conventions, and `PRD.md` for the roadmap.
