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
- **World Wiki**: locations, factions, lore, shops (with inventory) and magic items, shared by every campaign in the world. Pages can be nested. Rich-text notes support `[[links]]` with autocomplete, "Linked from" backlinks, read-aloud boxes and DM-secret callouts.
- **NPCs & Monsters**: roleplay profiles (voice, wants, secrets), portraits, and a full 5e stat block builder. Browse the bundled SRD 5.1 (2014) and SRD 5.2 (2024) monsters, add them to your world with one click, and duplicate anything. Attack and damage rolls in stat blocks are clickable.
- **Quests**: rumor, active, on hold, completed or failed. Each quest has stages (DM-only stages are marked), a quest giver, XP and rewards, notes, and the map pins that mark it.
- **Party dashboard**: AC, HP with quick math (`-14` damage, `+8` heal, `t5` temp HP, `=30` set), passives, spell save DC, Heroic Inspiration, exhaustion (2024 rules), conditions and a party-wide long rest.
- Map pins can link to a wiki page, NPC or quest. `Ctrl+K` searches all of them.

## Licenses

Monster stat blocks include material taken from the System Reference Document 5.1 and 5.2 by Wizards of the Coast LLC, licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/). See `src/renderer/data/SRD-NOTICE.md`.
