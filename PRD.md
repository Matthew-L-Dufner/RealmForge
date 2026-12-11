# RealmForge — Product Requirements

Offline-first Windows desktop app for D&D 5e / 2024 Dungeon Masters.

**Worlds & campaigns.** Each **world** is a self-contained local folder (`world.db`, `maps/`, `tokens/`, `handouts/`) holding a shared setting — maps, places, people, lore — and any number of **campaigns** played in it. On launch the DM can *Create a World* (then add campaigns from the World Hub) or *Jump into a Campaign* (a world of the same name is created automatically; more campaigns can be added later). Recent worlds offer one-click resume of the last campaign played.

## Feature Areas
1. **Interactive Map System (hub)**
   - Import static images (`.png`, `.jpg`, `.webp`, `.svg`) and Universal VTT maps (`.dd2vtt` / `.uvtt`: embedded image, grid size, walls, doors, lights).
   - Pan/zoom, square/hex grid overlay, scale calibration, multi-waypoint distance/travel-time ruler, Fog of War, draggable Party Token.
   - Categorized Map Pins (Location, Quest, Encounter, NPC, Shop, Trap/Secret) with DM-only / player-visible toggles; hierarchical sub-maps with breadcrumbs.
   - Polygon Encounter Zones linked to random encounter tables.
2. **World Building Wiki:** Locations, Factions, Lore, Shops, Magic Items; `[[Wiki-Link]]` autocomplete, backlinks, read-aloud boxes, DM-secret callouts.
3. **Quest & Plotline Tracker:** statuses, checklists, hidden DM stages, quest givers, linked pins, rewards.
4. **Combat Management:** Encounter Builder (5e CR/XP difficulty) + live initiative tracker (quick HP math `-14`/`+8`, AC, concentration, conditions with round timers, legendary actions, inline stat blocks).
5. **NPC & Monster Management:** 5e stat block builder, roleplay profile, bundled CC-BY-4.0 SRD monsters, 1-click cloning.
6. **Player Characters:** party dashboard (AC, HP, passives, spell save DC, senses, inspiration, exhaustion).
7. **Loot, Economy & XP:** currency splitter, shared stash & inventories, attunement slots, XP vs milestone, post-combat awards.
8. **Random Tables:** quick builder, CSV/line paste import, nested rolls, global roller drawer.
9. **Table Utilities:** detached Player View window, in-game calendar & time tracker (Harptos/custom), session prep & live logger, dice roller, `Ctrl+K` command palette, DM quick-reference screen.

## Phases
| Phase | Scope | Status |
|---|---|---|
| 1 | Project foundation, world & campaign management (multiple campaigns per world, World Hub, quick start), app shell, dice roller, map canvas (images + UVTT, grid, calibration, ruler, world/campaign-scoped pins, sub-map links) | ✅ Done |
| 2 | World Wiki (locations, factions, lore, shops with inventory, magic items; `[[links]]` with autocomplete, backlinks, read-aloud boxes, DM secrets, nesting), Quests (statuses, stages incl. hidden DM stages, givers, XP/rewards, linked pins), NPCs & Monsters (stat block builder, roleplay profiles, SRD 5.1 + 5.2 compendium, clickable rolls, 1-click clone), Party Dashboard (HP math, AC, passives, spell DC, inspiration, exhaustion, conditions, long rest), map pins linked to entries | ✅ Done |
| 3 | Combat (encounter builder with 2024/2014 difficulty, initiative tracker with HP math, concentration checks, timed conditions, legendary actions, inline stat blocks, post-combat XP), Random Tables (weighted entries, paste/CSV import, nested `{dice}` and `{@Table}` rolls, global roller), Loot & XP (party stash, coin splitter, item ownership and attunement, XP or milestone levelling with an undoable log), encounter zones on maps linked to tables | ✅ Done |
| 4 | Player View sync (active map or a chosen map, fog of war with box/brush/polygon reveal and hide, party token, follow the DM's zoom, image and text handouts, blank title card, player-safe initiative with exact PC HP and Bloodied-style descriptions for monsters, in-game clock), Calendar & time tracker (Harptos, Gregorian or custom calendars, quick time advances, events with yearly repeats), Session prep & live logger (prep and recap notes, automatic log of combat, XP, quest and time changes, recap from the log), DM quick-reference (2014/2024 SRD rules summaries, searchable) | ✅ Done |
| 5 | **Shops & economy in play:** trade at any shop page from a shop counter; buy into the party stash or a character's purse with change-making, sell party loot at the shop's buy rate (default half value), per-campaign stock that runs down and restocks over in-game time, shopkeeper attitude price modifiers, haggling (Persuasion/Deception vs DC), sold items reappear in the shop, transaction ledger with undo, purchases and sales in the live session log | ✅ Done |
| 6 | **NPC & monster tracker:** give NPCs and monsters routines on the map. Patrol paths (waypoints with loop / back-and-forth, speed), daily schedules tied to the in-game clock (where they are at dawn, noon, night), behaviour patterns (guard a pin, wander inside a zone, follow the party, flee when Bloodied), and operations: multi-step plans with deadlines and triggers on the calendar (e.g. the cult finishes its ritual 3 days after the party arrives). Advancing time moves tokens along their paths and schedules and flags operations that are due; the Player View shows only tokens marked visible in revealed areas | Planned |
| 7 | **Import expansion:** Obsidian / markdown notes folders (`[[links]]` kept), player characters from D&D Beyond PDF character sheets (form fields, offline), encounters from adventure text ("4 goblins and a bugbear"), monsters from 5etools / Homebrewery JSON and Foundry / Improved Initiative exports, calendar events and handouts in `.rforge.json` bundles | Planned |
| 8 | **Spells & items reference:** bundled SRD 5.1/5.2 spells and magic items, searchable and linkable; spell slots, prepared spells and concentration tracking on party cards; magic items from the compendium straight into loot | Planned |
| 9 | **Player View for the party:** party HP and conditions bar, "what the party knows" quest board and discovered locations, controlled from the DM side; movable fog panel; push a handout from any wiki page | Planned |
| 10 | **Backup & portability:** export / import a whole world as one file, automatic scheduled backups with restore, move a campaign between worlds | Planned |
