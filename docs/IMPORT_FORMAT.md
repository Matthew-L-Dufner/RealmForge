# RealmForge import bundles (`.rforge.json`)

A bundle is one JSON file that adds wiki pages, NPCs/monsters, quests, random tables and
interactive maps to the open world in a single step. You can get one in three ways:

- **Claude chat.** Copy the prompt (import dialog › *Copy prompt for Claude*, `Ctrl+K` ›
  *Copy Claude prompt*, or Settings › Import), paste it into a conversation and describe what you
  want. Claude replies with a bundle; save it as `<name>.rforge.json` and import it.
- **Save bundle.** The import review screen can save what it found in a PDF/Word file as a bundle.
- **By hand or with a script.** The format is described below.

The authoritative description is `ENTRY_SHAPES` in `src/shared/bundleGuide.ts`. The same text is
what Claude sees. Parsing and validation live in `normalizeBundle()` (`src/shared/importBundle.ts`),
and writing to the database lives in `applyBundle()` (`src/main/services/bundleImporter.ts`).

## Top level

```json
{ "format": "realmforge", "version": 1, "name": "Saltmarsh",
  "wiki": [], "creatures": [], "quests": [], "tables": [], "maps": [] }
```

Every section is optional. Unknown fields are ignored. `normalizeBundle()` also accepts some
common alternatives:

- `npcs`, `monsters`, `locations`, `factions`, `lore`, `shops` or `items` arrays.
- A table entry `range` such as `"3-4"` in place of `weight`.
- Zone `points` given as `[[x,y], …]` or `[{x,y}, …]`.

## Cross-references

Entries refer to each other by **exact name** (case-insensitive):

- quest `giver`
- wiki `parent`
- map `parent`
- pin `link` (a wiki page, NPC, quest or map)
- zone `table`
- `[[Name]]` links inside `content` / `notes`

Names resolve first against the bundle, then against entries already in the world. An unmatched
giver, parent, pin link or zone table is listed as a warning. An unmatched `[[link]]` becomes
plain text.

## Text

`content` and `notes` use light markdown:

- Blank-line paragraphs.
- `##` / `###` headings.
- `-` and `1.` lists.
- `**bold**`, `*italic*`, `~~strike~~`.
- `> read-aloud` boxes.
- `>! DM secret` callouts.
- `[[Name]]` or `[[Name|label]]` links.

## Maps

- `image` is either `{ "svg": "<svg …>" }` or `{ "dataUrl": "data:image/png;base64,…" }` (PNG, JPEG or WebP).
- Images are limited to 40 MB.
- SVGs need an explicit `width`/`height` or a `viewBox`.
- `<script>` elements and `on…=` event attributes are removed. The app also displays SVGs only as
  images, so they can never run code.
- Pin and zone coordinates are image pixels from the top-left. Out-of-range points are clamped.
- Pins in the `location`, `shop` and `npc` categories are shared by the whole world. Other pins
  belong to the active campaign. Zones are shared by the world.
- Set `"campaignOnly": true` or `false` on a pin or zone to choose its scope yourself.

## Scope

World content goes to the world: wiki pages, creatures, tables and maps. Quests go to the
**active campaign**. If no campaign is open, quests are skipped with a warning.

A map whose image can't be read (wrong type, too big, no size) is skipped with a warning. The
rest of the import runs in one database transaction: if anything fails, nothing is added and the
map images already written are deleted.
