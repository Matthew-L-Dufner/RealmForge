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

## Phase 1 features

- Create or open a campaign folder (`campaign.db`, `maps/`, `tokens/`, `handouts/`), with a recent-campaigns list and database backups
- Map import: PNG/JPG/WebP/GIF/SVG and Universal VTT (`.dd2vtt`, `.uvtt`, `.df2vtt`) with walls, doors and lights, via a dialog or drag & drop
- Map canvas: pan, zoom, square or hex grid, scale calibration, multi-waypoint ruler with 5e travel times
- Map pins in six categories with DM-only/player-visible toggles, notes and sub-map links (shown as breadcrumbs). Pins save automatically.
- Dice roller (`2d20kh1+5`, `4d6dl1`, `3d6!`, `d20+3 adv`) with roll history
- `Ctrl+K` command palette, collapsible navigation rail, dark theme

See `CLAUDE.md` for architecture and conventions, and `PRD.md` for the roadmap.
