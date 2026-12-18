# RealmForge

Offline-first campaign manager for tabletop RPG game masters (5e, 5.5e and 3.5e rules): Windows desktop app built with Electron, React, Konva and SQLite.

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

## Features

- Start screen: **Create a World** or **Jump into a Campaign**; recent worlds with one-click resume
- Worlds hold any number of campaigns. Each world is one folder (`world.db`, `maps/`, `tokens/`, `handouts/`, `backups/`), and the World Hub lets you create, rename and delete campaigns.
- Map import: PNG/JPG/WebP/GIF/SVG and Universal VTT (`.dd2vtt`, `.uvtt`, `.df2vtt`) with walls, doors and lights, via a dialog or drag & drop
- Map canvas: pan, zoom, square or hex grid, scale calibration, multi-waypoint ruler with 5e travel times
- Map pins in six categories with DM-only/player-visible toggles, notes and sub-map links (shown as breadcrumbs). A pin is either shared across the world or belongs to one campaign. Pins save automatically.
- **World Wiki**: locations, factions, lore, shops (with inventory) and magic items, shared by every campaign in the world. Pages can be nested. Rich-text notes support `[[links]]` with autocomplete, "Linked from" backlinks, read-aloud boxes and DM-secret callouts.
- **NPCs & Monsters**: roleplay profiles (voice, wants, secrets), portraits, and a full 5e or 3.5e stat block builder. Browse the bundled SRD 5.1 (2014), SRD 5.2 (2024) and SRD 3.5 monsters, add them to your world with one click, and duplicate anything. Attack and damage rolls in stat blocks are clickable.
- **Quests**: rumor, active, on hold, completed or failed. Each quest has stages (DM-only stages are marked), a quest giver, XP and rewards, notes, and the map pins that mark it.
- **Party dashboard**: AC, HP with quick math (`-14` damage, `+8` heal, `t5` temp HP, `=30` set), passives, spell save DC, Heroic Inspiration, exhaustion (2024 rules), conditions, spell slot pips and concentration, and party-wide short and long rests.
- **Compendium**: the SRD 5.1 (2014), SRD 5.2 (2024) and SRD 3.5 spells and magic items, bundled and offline. Filter spells by level, school, class, concentration or ritual and items by rarity, type or attunement; dice in the text are clickable. Link any entry with `[[Fireball]]` or open it from `Ctrl+K`. Add spells to a character, or put a magic item straight into the party's loot (with its suggested value, attunement and a World Wiki page for your notes).
- **Spellcasting**: each character's spell slots follow their classes (full, half and third casters, multiclassing and warlock Pact Magic, by the campaign's 2014 or 2024 rules) or can be set by hand (always by hand in 3.5e, as spells per day). Keep a spell list with prepared spells, cast with a chosen slot, and track concentration: damage shows the CON save DC, dropping to 0 HP ends it, and it stays in step with the combat tracker. Short and long rests restore slots.
- Map pins can link to a wiki page, NPC, quest, encounter or table. `Ctrl+K` searches all of them.
- **Combat**: build encounters from the party, your NPCs and the SRD, with live 2024 or 2014 difficulty, or the 3.5e encounter level against the party level. The initiative tracker has quick HP math, AC, concentration-save DCs on damage, conditions with round timers, legendary action pips, hidden combatants and inline stat blocks (`N` next turn, `B` back). Ending a fight offers to award its XP (in 3.5e each character gets the XP for their own level, and you can change any share).
- **Random Tables**: weighted entries on any die, paste import from books or CSV, nested rolls (`{2d6} goblins`, `{@Weather}`), and a table roller drawer reachable from anywhere.
- **Loot & XP**: a party stash with an even coin splitter, per-character coins, items with owners, value and attunement (3 slots), and XP or milestone levelling. Every XP award is logged and can be undone.
- **Shops**: open the shop counter from a shop page, a shop pin or `Ctrl+K` → "Trade at …". Buy from the party stash or a character's purse (change is made in gold, silver and copper), sell party loot at the shop's buy rate, and haggle with a Persuasion roll against a DC. Stock runs down per campaign and restocks over in-game days; the shopkeeper's attitude changes prices. Every trade is in the shop's ledger with Undo and in the live session log.
- **NPC & monster tracker** (map tool `A`, **NPC Tracker** page): place tokens for NPCs and monsters and give them a routine: a patrol path (loop or back and forth), a daily schedule tied to the in-game clock, guarding a post, wandering a zone, or following the party. They can also flee when Bloodied in combat. Tokens move when you advance the clock; players only see tokens you mark visible, outside the fog, with the label you choose. **Operations** are your villains' multi-step plans with deadlines: when the clock passes one you get a notice and it goes into the live session log.
- **Campaign timeline**: take the clock back to see the campaign as it was then: quests, party, loot, fog, NPC positions. Nothing changes and the present is kept. From the banner, **Return to present**, or **Revert campaign to this time**; you're asked whether to save the current state first. Saved states are listed on the Calendar page and the Saves page.
- **Saves & campaign files** (Saves page): save the campaign now, load a saved state (save the current one first, or not), branch a save into a new campaign, rename and delete saves. Autosaves are made when a live session ends, before an import, and before a revert or restore you don't save first; the newest 10 are kept and renaming one keeps it. **Export** a campaign to one `.rfcampaign` file (its sessions, saves and history, the maps, pages, NPCs, shops and tables it uses, or the whole world, with their images) and **import** it into any world, **duplicate** it, or **copy or move** it into another world. The World Hub offers the same actions on each campaign card and an *Import campaign…* button.
- **World backups & world files** (Settings › Backups, or *Backups* on the World Hub): back up the whole world (every campaign, map, page and image) into one `.rfworld` file, with an optional note. While a world is open it is also backed up automatically (every hour, 6 hours, day or week, or off), skipped when nothing changed; the newest automatic backups are kept (3 to 50) and manual ones stay until you delete them. Keep backups in the world folder or choose another folder, for example on another drive. **Restore** puts the whole world back as it was (a backup of the current state is made first unless you untick it). **Export world…** writes the same kind of file to share or move a world, and **Import world…** on the start screen opens one as a new world folder.
- **Game rules** (Settings): pick 3.5e, 5e or 5.5e per campaign. It sets the encounter difficulty rules, the quick reference edition, the SRD picker, the compendium edition and the spell slot rules. A 3.5e campaign uses 3.5e stat blocks (BAB/grapple, Fort/Ref/Will, CR), encounter levels with suggested treasure, the 3.5e XP award and level tables, the SRD 3.5 and 3.5e concentration checks (DC 10 + damage + spell level).
- **House rules** (House Rules page): write down your setting's rules and have the app play by them. Each rule has settings you can change, the game rules it applies to (3.5e, 5e, 5.5e) and a switch for the whole world or just one campaign. The app runs:
  - **characters**: trait save DCs on the party cards, Armor Class from the character's armor (natural armor with or without a DEX cap, masterwork and light-metal armor), saves, scaling features that grow on a schedule you set (with a notice when a level-up improves them), renamed languages to pick from, and faction renown with a warning before a character takes a faction's subclass too early
  - **combat**: two actions per turn from a character level (and for NPCs and monsters from a CR, or set per combatant) shown as pips, turn reminders for opportunity attacks, charging and free speech, Delay / Act now, temporary hit points that stack up to a cap, death saves with a downed option (stabilize, or give an ally Heroic Inspiration), and an attack roller that applies weapon enchantments: keen threat ranges, bleeding at the start of the target's turn, concussive damage on near misses, sharpness and adamantine crits on constructs
  - **the world**: setting terms and language names in stat blocks, the compendium and SRD creatures you add, a dim-light trait (passive Perception by light level on the Party page) and a miles-per-hex preset for travel maps

  Anything the app can't run, such as a skill conversion table, is kept as a reference rule. Every rule is in the **House** tab of the quick reference.
- **Encounter zones**: draw polygons on a map (`Z`), colour them, link a random table and roll it from the zone.
- **Fog of war** (`O`): reveal or hide areas with a box, brush or polygon (`1`/`2`/`3`, hold `Alt` to invert, `Ctrl+Z` undo). Fog and the party token (`T`) are saved per campaign and map. The fog and grid panels can be dragged anywhere over the map by their header (or moved with the arrow keys on the grip), collapsed, and put back with a double-click; they remember where you left them.
- **Player View**: a second window for the TV or table screen (double-click or `F11` for full screen). Show the map with opaque fog, player-visible pins and the party token, the quest board, an image or text handout, or a blank title card. A party bar shows each character's HP, temp HP, conditions, exhaustion and concentration (switch it off in the Player View drawer). During combat players see the initiative order: exact HP for the party, "Hurt" or "Bloodied" for monsters, and hidden combatants stay hidden. DM notes never leave the DM window.
- **Quest board & what the party knows**: switch on *On the players' quest board* on a quest, and *The party knows this* on a wiki page, NPC or map pin (with a note in the players' words). The board scene lists the shared quests (only the stages you haven't hidden, and the quest giver only once the party has met them) and the places, people and lore the party has discovered. Manage it all from Board mode in the Player View drawer. What the party knows is per campaign and part of saves and the timeline.
- **Show to players**: on any wiki page or NPC, select some text (or not) and click *Show to players*: it becomes a handout with that text, the party's note, the NPC's portrait or an image you choose, and appears on the Player View at once. Handouts made from an entry can be shown again from the same button; image handouts can have a caption.
- **Lore reactions**: on a wiki page (a place, faction, shop or lore), an NPC or monster, or a quest, note how it reacts to the party: to one character, an item they carry (such as a holy symbol of Bane), a spell, a school of magic or a damage type, a class, a species, or a trait such as a background or faction. Each reaction has an attitude (friendly, wary, hostile, afraid, curious), what happens and an optional check. When the two meet in play you get a small notification: a combat with that creature starts, the party token comes within 60 ft of the entry's pin or tracker token, you open that shop's counter, a quest becomes active or is completed, or a matching spell is cast near it (from a party card). Each reaction comes up once per session (or per in-game day when no session is live) and goes into the live session log. The **Lore inbox** (top bar) keeps them all, with links to both sides. An entry's page shows which of its reactions match the party right now, and each character's card lists who reacts to them; mute a reaction to keep it quiet. Reactions can also come from imports: bundles (`reactions`), a `## Reactions` list in a note, or *Analyze with Claude*.
- **Calendar**: Calendar of Harptos (festivals, Shieldmeet), Gregorian or a custom calendar. Advance time with one click (10 minutes, an hour, a short or long rest, a day) or type "3h 20m". Add events, deadlines and festivals, with yearly repeats. The date and time show in the top bar and on the Player View.
- **Sessions**: prep notes, then **Start session** during play. Combat, XP awards, quest status changes, lore reactions and time passing are logged automatically next to your own notes, and **End session** turns the log into a recap.
- **Quick reference** (top bar or `Ctrl+K`): conditions, combat actions, cover, death saves, concentration, DCs, travel pace, resting, light and vision, falling, suffocation, jumping, object AC/HP and improvised damage, for both 2014 and 2024 rules. A 3.5e tab has the 3.5e conditions, actions, combat modifiers, grapple, saves and spells, movement and all 36 skills with their key ability, trained-only and armor check penalty. A **House** tab lists your house rules.
- **Import** (top bar, `Ctrl+K`, or Settings): drop in a PDF, Word (`.docx`), text or markdown file. RealmForge finds the following, and you review every entry (change its kind, rename it, edit it, untick it) before anything is added:
  - NPCs and roleplay notes
  - 2014 and 2024 stat blocks (also Homebrewery markdown); in a 3.5e campaign, encounters in text are matched against the SRD 3.5
  - quests with stages, rewards and XP
  - locations, factions, lore, shops with price lists, magic items
  - random tables
  - encounters in adventure text ("4 goblins and a bugbear"), with stat blocks from your world or the SRD
  - lore reactions (with *Analyze with Claude*, or a `## Reactions` list in a markdown note: `- Hostile to Paladins: refuses to speak with them (DC 15 Persuasion)`)
  - house rules: a rules document becomes your house rules (languages and enchantment tables, numbers such as a save DC or a temp HP cap, renamed terms), and so do *House Rules* sections in other documents and rules notes in a notes folder. A rule your world already has is updated instead of added twice.

  It also reads **Obsidian vaults and markdown notes folders** (each note becomes a page, NPC or quest and `[[links]]` keep working), **D&D Beyond PDF character sheets** (form fields with their spells, offline), **monster files** from 5etools, Foundry VTT and Improved Initiative, and **images** (as maps or handouts).

  **Import a whole folder** (*Folder…*, or drop a folder) to bring in everything RealmForge can read in it at once: notes, adventure PDFs, character sheets, Word and text files, bundles, monster files and images, in one review where each entry shows the file it came from. This works with folders that Google Drive for desktop or OneDrive sync to your PC: RealmForge only reads the files on disk and never connects to the cloud. Files it can't use are listed with the reason (for example Google Docs, which are only links on your PC: download them as Word or PDF first), and you can stop reading a big folder at any time and review what was read so far.

  Names you already have are unticked, and names in the text become `[[links]]`. Analysis runs offline. For loosely written notes, an optional **Analyze with Claude** button uses your own Anthropic API key, which is stored encrypted and used only when you click.
- **Build with Claude chat**: copy the RealmForge prompt into a Claude conversation and ask for a town, a dungeon, a cast of NPCs or a quest line. Claude answers with a `.rforge.json` bundle: an SVG map with linked pins and encounter zones, plus the wiki pages, NPCs, quests and tables it refers to. Import the bundle in one step. See [docs/IMPORT_FORMAT.md](docs/IMPORT_FORMAT.md).

## Licenses

Monster stat blocks and the quick-reference rules summaries include material taken from the System Reference Document 5.1 and 5.2 by Wizards of the Coast LLC, licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/). See `src/renderer/data/SRD-NOTICE.md`.

The 3.5e monster stat blocks, spells, magic items and quick-reference summaries are Open Game Content from the System Reference Document 3.5, used under the [Open Game License v1.0a](src/renderer/data/OGL-1.0a.txt) (also shown in Settings › Licenses). No other part of RealmForge is Open Game Content.
