# RealmForge import bundles (`.rforge.json`)

A bundle is one JSON file that adds wiki pages, NPCs/monsters, quests, random tables,
interactive maps, player characters, encounters, a calendar and its events, handouts, lore reactions, house rules, species adjustment overlays and homebrew (spells, classes, subclasses, species, feats, crafting recipes) in a single step. You can get one in three ways:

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
  "wiki": [], "creatures": [], "quests": [], "tables": [], "maps": [],
  "characters": [], "encounters": [], "events": [], "handouts": [], "reactions": [], "houseRules": [],
  "overlays": [], "calendar": null, "history": [] }
```

Every section is optional. Unknown fields are ignored. `normalizeBundle()` also accepts some
common alternatives:

- `npcs`, `monsters`, `locations`, `factions`, `deities` (or `gods`), `lore`, `shops` or `items` arrays,
  and the homebrew arrays `spells`, `classes`, `subclasses`, `species`, `feats` and `recipes` (see below).
- Other words for a wiki entry's `type`: `god`, `goddess` (deity); `group`, `organization`, `guild`,
  `religion`, `church`, `order` (faction); `place`, `region`, `city`, `town`, `village`, `dungeon`
  (location); `magic item` (item); `race` (species); `schematic`, `formula`, `blueprint`, `pattern`,
  `crafting recipe` (recipe); `history`, `legend` (lore). `guild`,
  `religion`, `church`, `region`, `city`, `town`, `village`, `dungeon`, `history` and `legend` also
  set the page's kind or category.
- A table entry `range` such as `"3-4"` in place of `weight` (see *Random tables*).
- Zone `points` given as `[[x,y], …]` or `[{x,y}, …]`.
- `pcs` or `party` for `characters`, `calendarEvents` for `events`, `loreReactions` for `reactions`,
  `rules` for `houseRules`, `speciesOverlays` for `overlays`, `timeline`, `worldHistory`, `eras` and
  `holidays` for `history`.

## NPCs and monsters

```json
{ "npcs": [{ "name": "Mira Thatch", "roleplay": { "role": "Smith of Hilltop", "species": "Human" },
             "notes": "Runs the forge by the market in [[Hilltop]].", "tags": ["Hilltop"] }],
  "monsters": [{ "name": "Bog wolf", "stats": { "size": "Medium", "type": "beast", "ac": 13, "hp": 11, "cr": "1/4", "…": "…" } }] }
```

- `npcs` and `monsters` set the kind; in `creatures` each entry has `"kind": "npc"` or `"monster"`
  (an entry with a stat block and no `roleplay` is a monster, any other an NPC).
- `roleplay` (all optional text): `role`, `species`, `status` (`alive`, `dead`, `missing` or
  `unknown`), `appearance`, `personality`, `voice`, `ideals`, `bonds`, `flaws`, `motivation` and
  `secrets` (DM-only).
- `notes` (or `description`) is light markdown (see *Text*); `tags` is a list of words.
- `stats` (or `statBlock`) is a stat block, below. Leave it out for a roleplay-only NPC.
- `portrait` names an image file (see *Portraits and handout images*); `overlay` gives a species
  adjustment overlay (see *Species adjustment overlays*); `loreReactions` lists how the creature
  reacts to the party (see *Lore reactions*).
- NPCs and monsters are world content. One whose name the world already has starts unticked in
  the review (unless it only brings a portrait).

### Stat blocks (5e)

```json
"stats": {
  "size": "Medium", "type": "beast", "alignment": "unaligned",
  "ac": 13, "acNote": "natural armor", "hp": 11, "hpFormula": "2d8 + 2", "speed": "40 ft.",
  "abilities": { "str": 12, "dex": 15, "con": 12, "int": 3, "wis": 12, "cha": 6 },
  "saves": { "dex": 4 },
  "skills": "Perception +5, Stealth +4",
  "vulnerabilities": "", "resistances": "", "immunities": "", "conditionImmunities": "",
  "senses": "passive Perception 15", "languages": "", "cr": "1/4",
  "traits": [{ "name": "Pack Tactics", "desc": "Advantage on attacks when an ally is within 5 ft. of the target." }],
  "actions": ["Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage."],
  "bonusActions": [], "reactions": [], "legendaryActions": [], "legendaryCount": 3
}
```

- Numbers are numbers: `ac`, `hp` (at least 1), the six `abilities`, the `saves` bonuses and
  `legendaryCount` (0–10). `cr` is `"0"`–`"30"` or `"1/8"`, `"1/4"`, `"1/2"` (a number works too;
  `challenge` is read as `cr`).
- `abilities` takes `str`…`cha` or the full names (`strength`…); scores may also sit directly in
  `stats`. 5e scores go to 30; scores up to 999 are kept for worlds whose ability score maximum
  rule allows more.
- `saves` lists proficient saves only, as bonuses: `{ "dex": 4 }`.
- `size` is `Tiny`, `Small`, `Medium`, `Large`, `Huge` or `Gargantuan`. `speed`, `skills`,
  damage and condition lists, `senses` and `languages` are text as printed.
- `traits`, `actions`, `bonusActions`, `reactions` and `legendaryActions` are lists of
  `{ "name", "desc" }` (`description` or `text` work for `desc`), or strings `"Name. Text"`.
- Anything left out takes the blank block's value: Medium humanoid, neutral, AC 10, 4 HP, 30 ft.,
  every score 10, passive Perception 10, Common, CR 0, 3 legendary actions.
- 3.5e stat blocks add a `d35` object; see *Campaign sections*.

## Random tables

```json
"tables": [
  { "name": "Brindle Vale Wilds", "dice": "1d6", "folder": "Encounters",
    "description": "Roll once per day of travel.",
    "entries": [
      { "text": "{1d4} wolves watching from the treeline", "weight": 2 },
      { "text": "A lost shepherd looking for her flock", "range": "3-4" },
      "Bandits at the old ford",
      "Roll on {@Weather}"
    ] }
]
```

- `name` (or `title`) and at least one entry are required; a table without entries is skipped
  with a warning. Up to 1,000 entries.
- An entry is `{ "text", "weight" }` (`result` works for `text`), `{ "text", "range": "3-4" }`
  for a printed range (here weight 2), or a plain string (weight 1). `weight` is how many faces of
  the die it takes, 1–1000.
- `dice` is a die such as `"1d6"`, `"d20"` or `"1d100"`; anything else is ignored. Without it the
  table rolls 1d(total of the weights), so weights adding up to 6 roll 1d6. Entries cover the die
  in order from its lowest face.
- Entry text can roll dice inline (`{1d4}`, `{2d6}`) and roll another table by its name
  (`{@Weather}`, in the bundle or already in the world), up to 5 tables deep.
- `folder` (up to 80 characters) groups tables on the Random Tables page; `description` is up to
  600 characters.
- A zone rolls the table named in its `table` field, and a pin can link to a table by name (see
  *Maps*). A table whose name the world already has starts unticked in the review.
- Tables are world content.

## Deities and kinds of groups

A god is a wiki page of type `deity`, in the World Wiki with places, groups and lore:

```json
{ "title": "Solmara", "type": "deity", "content": "The dawn goddess…",
  "fields": { "epithet": "The Dawnmother", "rank": "Lesser deity", "alignment": "Neutral good",
    "domains": "Life, Light", "symbol": "A rising sun", "pantheon": "The Bright Court",
    "realm": "The Bright Fields", "worshippers": "Farmers and healers" } }
```

`epithet` is shown as *Known as*. `rank` is one of *Greater deity*, *Lesser deity*, *Demigod*,
*Saint*, *Primordial* or *Patron* (other text is kept). The fields may also sit on the entry itself,
and are read under other names: `epithets`, `holySymbol`, `portfolio` or `domain`, `plane` or `home`,
`followers` or `worshipers`.

A faction's `kind` says what sort of group it is: *Religious organization*, *Guild*, *Noble house*,
*Government*, *Military order*, *Knightly order*, *Arcane order*, *Criminal organization*,
*Secret society*, *Cult*, *Mercenary company*, *Merchant company*, *Adventuring company* or
*Tribe or clan* (other text is kept). It is also read from `factionKind`, `groupType` or
`organizationType` on the entry.

```json
{ "title": "The Lantern Choir", "type": "faction", "fields": { "kind": "Religious organization", "leader": "Mother Ysel" } }
```

## Lore reactions

A lore reaction says how a place, faction, item page, NPC, monster or quest reacts to the party.
When the two meet in play (a combat, the party token within 60 ft of the entry's pin or tracker
token, the shop counter, a quest started or finished, a spell cast near the entry), the DM gets a
small notification with the reaction. The entry's page also shows which of its reactions match the
party right now.

```json
{ "reactions": [
  { "source": "Temple of Lathander", "trigger": "item", "target": "Holy symbol of Bane",
    "attitude": "hostile", "reaction": "The doors swing shut.", "check": "DC 12 Wisdom" },
  { "source": "Sister Garaele", "trigger": "school", "target": "Necromancy",
    "attitude": "afraid", "reaction": "She hides in the shrine." },
  { "source": "Old Toblen", "trigger": "class", "target": "Bard", "attitude": "friendly",
    "reaction": "Free ale for a song." } ] }
```

- `source` is the name of a wiki page, NPC/monster or quest, in the bundle or the world. Add
  `sourceKind` (`wiki`, `creature`, `quest`) when two entries share a name. A creature, wiki page or
  quest can also carry its own list as `loreReactions`; the entry is then the source.
- `trigger`: `character` (a PC by name; campaign only), `item` (an item the party carries, matched
  to an item page of that name when there is one), `spell` (a spell name), `school` (a school of
  magic), `damage` (a damage type such as `fire`; 3.5e energy types count too), `class`, `species`
  or `trait` (a word in a PC's background, notes or features, such as a faction or deity). Also
  read: `pc`, `race`, `ancestry`, `background`, `faction`, `deity`, `magic-school`, `energy`.
- `attitude`: `friendly`, `wary`, `hostile`, `afraid`, `curious` or `other`.
- `reaction` is what happens; `check` an optional roll ("DC 15 Persuasion").
- Reactions on wiki pages and NPCs are world content; those on quests or naming a PC belong to the
  active campaign and are skipped on the World Hub.
- In a notes folder, a list under a `## Reactions` (or `Lore reactions`) heading is read the same
  way: `- Hostile to Paladins: refuses to speak with them (DC 15 Persuasion)`,
  `- Afraid of fire magic: flees`, `- Wary of the item Holy symbol of Bane: calls the guard`,
  `- Friendly to pc Mira: owes her a favour`. Schools, damage types, classes and common species are
  recognised; anything else is a trait.

## House rules

House rules are world content: the setting's rule changes, each with settings the app applies in
play (character sheets, combat, the party page, renaming in stat blocks and the compendium), and a
text shown on the House Rules page and in the quick reference.

```json
{ "houseRules": [
  { "kind": "tempHp", "title": "Temporary hit points stack", "text": "They stack, up to 10.",
    "params": { "cap": 10, "lockNonStacking": false } },
  { "kind": "critHealing", "title": "Critical healing", "text": "Healing doubles on a natural 20.",
    "params": { "threshold": 20, "multiplier": 2, "threatRanges": true, "advantage": true,
                "regeneration": true, "potions": true } },
  { "kind": "downed", "title": "Downed option", "editions": ["5e", "5.5e"],
    "params": { "maxFailed": 0, "stabilize": true, "inspire": true, "oncePerDowned": true } },
  { "kind": "reference", "title": "Skill conversion", "text": "| 5e | 3.5e |\n| --- | --- |\n| Stealth | Hide, Move Silently |" } ] }
```

- `kind` is one of `traitSaveDc`, `naturalArmor`, `scaling`, `dimLight`, `terms`, `languages`,
  `travelScale`, `renown`, `twoActions`, `opportunityAttacks`, `charging`, `downed`, `delay`,
  `freeSpeech`, `tempHp`, `critShatter`, `critHealing`, `enchantments`, `materials`, the optional rules `critDamage`,
  `initiative`, `monsterHp`, `deathSaves`, `flanking`, `concentration`, `potions`, `resting`,
  `levelling`, `encumbrance`, `exhaustion`, `levelUpHp`, `abilityMax` and `shopRates`, the profession rules
  `professions`, `gathering` and `crafting`, or `reference` (shown, not run). Spellings such as `trait-dc`, `downed-option`, `temporary-hit-points`, `critical-hits`,
  `group-initiative`, `gritty-realism`, `milestone`, `carrying-capacity`, `critical-shatter` or
  `critical-healing`, `ability-score-maximum`, `mastery`, `foraging`, `resource-tiers`, `craft`, `salvage` or `refining` are read too; an unknown
  kind becomes `reference`. The settings of each kind are listed in `HOUSE_RULE_SHAPES`
  (`src/shared/bundleGuide.ts`), generated from the catalogue in `src/shared/houseRules.ts`.
- `params` may be an object or a JSON string. Missing or invalid settings take the kind's defaults.
- Ability score maximum: `abilityMax` has `pcMax` (player characters) and `absoluteMax` (any creature), each a
  number or `null` for no maximum (`{ "pcMax": null, "absoluteMax": null }` = scores rise without limit;
  `"noMaximum": true` is read too). Scores above it are flagged in the editors, never cut down, and species
  adjustments stop their bonuses at it. Imported scores may go up to 999.
- Temporary hit points: `tempHp` makes them stack up to `cap` (`null` = no cap); a grant marked as
  not stacking keeps the larger amount, and with `lockNonStacking` such temp HP also keep later
  grants from stacking on top. `critShatter` (no settings): a critical hit's damage drains temp HP
  first, then the rest is lost. `critHealing`: every heal gets a d20 check; at or above
  `threshold` (or the healer's expanded threat range, with `threatRanges`) the healing is
  multiplied by `multiplier`; `advantage` lets attack or spell advantage (or Heroic Inspiration)
  roll it twice; `regeneration` and `potions` include those heals.
- **Professions** (`professions`, used on character sheets and the Gathering page):
  ```json
  { "kind": "professions", "title": "Professions", "params": {
      "professions": [ { "name": "Herbalism", "kind": "gathering" }, { "name": "Alchemy", "kind": "crafting" } ],
      "ranks": [ { "title": "Novice", "xp": 0, "bonus": 1, "gate": false },
                 { "title": "Apprentice", "xp": 100, "bonus": 2, "gate": false },
                 { "title": "Master", "xp": 3000, "bonus": 5, "gate": true } ],
      "gear": [ { "id": "basic", "name": "Basic tools", "bonus": 1, "minRank": 0 } ],
      "gearOnSearch": false, "unfamiliarBelow": 2, "bookStart": { "penalty": 1, "fieldHours": 4 },
      "mentorXp": 5, "mentorCap": null,
      "study": [ { "id": "field-guide", "name": "Field guide", "xp": 10, "capRank": 1 } ], "studyHours": 4 } }
  ```
  `ranks` are cumulative XP thresholds from rank 0 (the first rank's `xp` is 0); a rank with
  `gate: true` also needs a breakthrough the DM ticks on the character. `gear` tiers add their
  `bonus` from rank `minRank` (to gather rolls, and to searches with `gearOnSearch`).
  `unfamiliarBelow` gives disadvantage below that rank on unfamiliar land (`null` = never);
  `bookStart` (or `null`) is the penalty for a profession learnt from books until the character has
  spent `fieldHours` in the field; `mentorXp` is what a lower-ranked helper learns from each find
  (up to rank `mentorCap`); `study` sources give XP per session of `studyHours` until rank `capRank`.
- **Gathering** (`gathering`, the Gathering page):
  ```json
  { "kind": "gathering", "title": "Gathering", "params": {
      "tiers": [ { "id": "common", "name": "Common", "dc": 10, "pointsPerUnit": 4, "minutesPerUnit": 10, "xpPerUnit": 1 },
                 { "id": "rare", "name": "Rare", "dc": 16, "pointsPerUnit": 6, "minutesPerUnit": 30, "xpPerUnit": 8 } ],
      "yield": "margin", "marginStep": 5, "findXp": 5, "outOfArea": [5, 10],
      "escalation": 2, "escalationArea": "cell", "respawnDays": 7, "searchMinutes": 30,
      "pace": [ { "pace": "Fast", "rolls": 0 }, { "pace": "Normal", "rolls": 1 }, { "pace": "Slow", "rolls": 2 } ],
      "maxGatherers": null, "helperMinRank": null,
      "crits": { "nat1Fails": false, "nat1SalvageRank": null, "nat1SalvageMaxDc": 0,
                 "nat20Succeeds": false, "nat20Tier": null, "nat20MinUnits": 0,
                 "nat20Gather": null, "double20": null } } }
  ```
  A search beats the tier's `dc` (plus an `outOfArea` penalty for a resource that doesn't grow
  there, plus `escalation` per earlier find in the same map cell or zone, `escalationArea`, until
  `respawnDays` pass; `null` = never). `yield: "points"` gives gather total ÷ `pointsPerUnit` units;
  `"margin"` gives 1 unit on a success and 1 more per `marginStep` over the DC. Each unit takes
  `minutesPerUnit` and gives `xpPerUnit` XP, plus `findXp` per find. `pace` sets how many searches
  travelling characters get a day. `maxGatherers` limits how many search at once and
  `helperMinRank` who may join. Critical results: `nat1Fails`, a salvage rank that still gathers 1
  unit from easy tiers (`nat1SalvageRank`, `nat1SalvageMaxDc`), `nat20Succeeds`, a better tier on a
  natural 20 search (`nat20Tier`, a tier id) with a minimum yield (`nat20MinUnits`), and natural 20
  gathers (`nat20Gather: { "units", "minutes" or null, "tiers": [] }`, `double20: { "units", "minutes" }`).
- **Crafting** (`crafting`, the Crafting page):
  ```json
  { "kind": "crafting", "title": "Crafting", "params": {
      "blockMinutes": 60, "workDayHours": 8, "dcFrom": "tier", "baseDc": 10,
      "complexity": [ { "id": "simple", "name": "Simple", "dc": 0 }, { "id": "standard", "name": "Standard", "dc": 2 },
                      { "id": "complex", "name": "Complex", "dc": 5 } ],
      "tierBlocks": [ { "tier": "rare", "multiplier": 2 } ], "roundUp": true,
      "xpPerBlock": 1, "successXp": 10, "failReturnPct": 50,
      "crits": { "nat1Fails": true, "nat1Ruins": false, "reroll": { "maxDc": 15, "minutes": 30 },
                 "nat20Succeeds": true, "nat20Halves": true },
      "salvage": { "mundane": [40, 60], "magic": [20, 30], "blocks": 1 } } }
  ```
  Work is done in blocks of `blockMinutes`; *Work a day* is `workDayHours` of blocks. The check's DC
  is the material tier's DC in the gathering rule (`dcFrom: "tier"`) or `baseDc` (`"fixed"`), plus
  the recipe's `complexity` level; a recipe's own DC wins. Materials of a tier listed in
  `tierBlocks` multiply the work (rounded up with `roundUp`, otherwise to the nearest). The check is
  rolled when a project starts: `nat1Fails`/`nat20Succeeds` make natural rolls fail or succeed,
  `nat1Ruins` loses the materials on a failed natural 1, `reroll` (or `null`) lets a natural 1 on a
  check of `maxDc` or lower be re-rolled once for `minutes` more work, `nat20Halves` halves the
  blocks. A finished item gives `xpPerBlock` profession XP per block plus `successXp`; a failure
  gives back `failReturnPct` percent of the materials. Taking an item apart takes `salvage.blocks`
  and gives back a share of its recipe's materials rolled in the `mundane` or `magic` range.
  These three rules are also read from rules documents (see *Rules documents* below); the House
  Rules page edits every setting.
- `editions` (`3.5e`, `5e`, `5.5e`) limits a rule to campaigns with those game rules; `[]` means
  every campaign. Left out, it takes the kind's default (the dim-light trait is 5.5e only, the downed
  option 5e and 5.5e).
- `text` keeps `- ` lists and `| a | b |` table rows (a `| --- |` row marks the header).
- Importing a rule whose kind and title match a world rule updates that rule. So does a rule of a
  kind the world has once (everything but `terms`, `languages`, `enchantments` and `reference`,
  which add up); the review marks those rows *updates*.
- **Rules documents.** A Word, PDF, text or markdown file whose title or file name is about rules
  (or that holds several rules the app runs) is read as house rules, offline, instead of lore pages
  (`src/renderer/lib/rulesImport.ts`). Each list item or paragraph under the headings is matched to a
  kind and its settings read from the wording ("DC = 10 + Character Level + …", "not beyond 10
  temporary hit points", "Renown 5 or higher", "3 miles per hex", "critical hits deal the maximum
  of the dice plus a roll", "temporary hit points have no cap", "a critical hit clears the
  remaining temporary hit points", "healing doubles on a 19–20 crit check", "identical monsters share one initiative roll", "short rests take 1
  hour", "encumbered above 5 times your Strength", "merchants pay 40% of the price"); a table with a *Language*
  column becomes the languages rule (legacy names from a *Replaces* column, dialects from
  `Brine = Aquan`, group rows such as `Unchanged (Celestial, Infernal)` expanded), a table with an
  *Enchantment* column the weapon enchantments; several items of one kind become one rule. Items
  under a *Pending* heading, other tables and anything else are kept as reference rules. In another
  document, a section headed *House Rules* (or *Homebrew*, *Variant*, *Optional* rules) is read the
  same way. In a notes folder, a note with `type: rules`, in a `Rules/` folder, or that reads as a
  rules document becomes house rules.
- **Profession, gathering and crafting rules in documents.** Under a heading or in a sentence about
  crafting, gathering, salvage, professions or recipes, tables and lines become settings of these
  three rules, merged into one rule each: a mastery table (*Rank | Title | XP | Bonus*; XP may be
  cumulative or "XP to next"), resource tiers (*Tier | DC | Points | Time | XP*, and a work
  multiplier column for crafting), complexity levels (*Complexity | DC*), gear tiers, study sources,
  searches per travel pace, a profession list and salvage shares; sentences such as "a work block is
  30 minutes", "a work day is 6 hours", "salvage returns 40–60% of the materials (20% for magic
  items)", "a failed check returns half the materials", "a natural 1 on DC 15 or lower may be
  re-rolled for 30 more minutes", "a natural 20 halves the crafting time", "1 XP per block", "a
  search takes 30 minutes", "finds respawn after 7 days" or "each find raises the DC by 2". Recipe
  tables in the same document become recipes (see *Crafting recipes*), and their professions join
  the professions rule as crafting professions.

## Homebrew

The world's own spells, classes, subclasses, species and feats are wiki entries of type `spell`,
`class`, `subclass`, `species` and `feat` (in `wiki`, or in the `spells`, `classes`, `subclasses`,
`species` and `feats` arrays). They are listed on the Homebrew page; spells and items also show in
the Compendium next to the SRD's. The rules text goes in `content`; the structured parts are
`fields` (all text):

| Type | Fields |
|---|---|
| `spell` | `level` ("Cantrip" or 1–9), `school`, `castingTime`, `range`, `components`, `duration`, `concentration` ("yes"), `ritual` ("yes"), `classes`, `damage` (types, e.g. "fire, radiant"), `save` |
| `class` | `hitDie` ("d8"), `caster` (Full caster, Half caster, Half caster (rounded up), Third caster, Pact magic, None), `spellAbility`, `primaryAbility`, `saves`, `armor`, `weapons`, `skills` |
| `subclass` | `className`, `gainedAt`, `caster` (for a subclass that makes a non-caster class cast) |
| `species` | `size`, `speed`, `creatureType`, `darkvision`, `languages`, `abilityScores` |
| `feat` | `category`, `prerequisite`, `abilityIncrease`, `repeatable` ("yes") |

Fields may also be written on the entry itself, with any case or `_`/space spelling
(`"casting_time": "1 action"`, `"concentration": true`, `"level": 2`, `"hit die": "d8"`); arrays
are joined with commas. Aliases: `class`/`parentClass` → `className`, `casterType`/`spellcasting` →
`caster`, `hitDice` → `hitDie`, `savingThrow` → `save`, `damageTypes` → `damage`,
`prerequisites` → `prerequisite`; in the `species` array, `type` is the creature type.

```json
{ "classes": [{ "title": "Lattice Sage", "hitDie": "d8", "caster": "Full caster", "content": "Scholars of the Lattice." }],
  "subclasses": [{ "title": "Glimmersteel Knight", "class": "Fighter", "caster": "Third caster" }],
  "spells": [{ "title": "Lattice Frost", "level": 2, "school": "Evocation", "castingTime": "1 action",
               "duration": "Concentration, up to 1 minute", "damage": "cold", "content": "A lattice of frost…" }],
  "species": [{ "title": "Thornkin", "type": "Plant", "size": "Medium", "speed": "35 ft." }],
  "feats": [{ "title": "Hollow-Speech Adept", "category": "Origin", "repeatable": true }] }
```

What they do in play: a homebrew class gives characters spell slots by its caster type (alone or in
a multiclass) and its hit die to *Level-up HP*; a homebrew subclass named in a character's classes
("Fighter (Glimmersteel Knight) 3") turns a non-caster class into a caster. Homebrew spells can be
added to characters' spell lists (their name, level and concentration follow the page), cast with
slots, concentrated on, and trigger lore reactions by name, school and damage type. Picking a
homebrew species on a character takes its speed. Campaign exports (`.rfcampaign`) carry the whole
library.

Offline, documents are read for spell blocks (Casting Time, Range, Components and Duration lines
under a "2nd-level evocation" / "Level 2 Evocation" / "Evocation Cantrip" line), classes (a Hit Die
or Hit Point Die line), subclasses ("(Fighter Subclass)"), species (Creature Type, Size and Speed
lines) and feats (an "Origin Feat" or prerequisite line); the lines read into fields are left out of
the page text. Notes in `Spells/`, `Classes/`, `Subclasses/`, `Species/` (or `Races/`) and `Feats/`
folders, or with `type: spell` and so on, become homebrew too, with fields from front matter.

## Crafting recipes

A recipe is a wiki entry of type `recipe` (in `wiki`, or in the `recipes` array), listed on the
Homebrew page. A recipe page has a *Craft this* button that starts a project on the Crafting page.
Its `fields` (all text):

| Field | What it holds |
|---|---|
| `profession` | The crafting profession ("Smithing") |
| `materials` | What it uses: "2 iron ingot, 1 leather strip", one per line, with "+", "and" or ";"; ranges ("4–6 nails") and alternatives ("hide or fur") work |
| `blocks` | The work: blocks ("6", "12–18"), a time ("3 hours", "2 work days") or blocks per material tier ("Common 1, Rare 2") |
| `dc` | The check: "15" is the DC, "+2" adds to the material tier's DC, or per tier ("Rare +2, Very rare +5") |
| `complexity` | A complexity level of the crafting rule ("Standard") |
| `result` | What it makes, with a quantity ("2 healing salve"); the title when left out |
| `makes` | Items the recipe covers ("Longsword, Scimitar"); one is picked as the result |
| `tier` | A material tier the recipe fixes |
| `rank` | The minimum profession rank |

The fields may also sit on the entry itself, under other names: `ingredients`, `inputs` or
`requires` (materials), `output`, `yields`, `produces` or `creates` (result), `workBlocks`, `work` or
`craftingTime` (blocks), `difficulty` (complexity), `examples` or `covers` (makes), `trade`,
`craft` or `craftingProfession` (profession), `minRank` or `mastery` (rank), `materialTier`
(tier). `materials` may be a list of strings or of `{ "name": …, "qty": … }` objects.

```json
{ "recipes": [
    { "title": "Copper Gear", "profession": "Tinkering", "complexity": "Standard",
      "materials": [ { "name": "copper ingot", "qty": 2 }, "1 rivet" ], "blocks": "3 hours",
      "dc": "+1", "result": "2 copper gear" } ] }
```

In play, a project takes its materials out of the crafter's (or the party's) loot when it starts
and rolls the check then; working it moves the clock by its blocks (several workers do one block
each per block of time). When it is done the result goes into loot, or part of the materials come
back on a failure, and the crafter gets profession XP. Every project and salvage can be undone.

Offline, documents give recipes from tables with a materials column plus a name or result column
and one of work, DC, complexity or profession (*Item | Materials | Work | DC*; one recipe per row;
a "Smithing Recipes" heading or a "Smithing recipes:" line before the table names the profession; a column of hours or days keeps the unit), and
from labelled sections (*Materials:* plus a *Work*, *DC*, *Profession*, *Complexity* or *Result*
line). Notes with `type: recipe` or in a `Recipes/` folder become recipes; such a note holding a
recipe table gives one recipe per row.

## Species adjustment overlays

`overlays` holds full `realmforge.species_overlay/1` definitions, each checked like an
`.overlay.json` file (see [SPECIES_OVERLAYS.md](SPECIES_OVERLAYS.md) and the JSON Schema in
`schemas/`). An overlay with problems is skipped with a warning that names the field. Overlays are
saved before anything else in the bundle, and one with an id the world already has replaces it (the
review marks the row). NPCs and characters take an `overlay`:

```json
{ "creatures": [{ "name": "Briar hag", "kind": "npc", "overlay": { "id": "thornbound", "level": 11, "variant": "bramble_warden" } }],
  "characters": [{ "name": "Mira", "classes": "Druid 5", "overlay": "thornbound" }] }
```

A file that is one overlay definition, a list of them or `{ "overlays": [...] }` (a
`.overlay.json` file) is read as a bundle of overlays, alone or in a folder import.

## Campaign sections

```json
{ "characters": [{ "name": "Mira", "player": "Sam", "species": "High Elf", "classes": "Wizard 5",
                   "ac": 12, "hpMax": 27, "speed": 30, "abilities": { "str": 8, "int": 18 },
                   "coins": { "gp": 120 }, "notes": "…",
                   "spells": ["Fire Bolt", "Fireball", { "name": "Shield", "prepared": true }] }],
  "encounters": [{ "name": "Cragmaw ambush", "creatures": ["4 goblins", { "name": "Bugbear", "count": 1 }],
                   "notes": "…" }],
  "events":     [{ "title": "Greengrass", "month": "Tarsakh", "day": 30, "year": null, "yearly": true }],
  "handouts":   [{ "title": "Letter from Gundren", "text": "…" },
                 { "title": "Wanted poster", "image": "Handouts/Wanted poster.png", "campaignOnly": true }] }
```

- **Characters** take `level` from `classes` when it is missing; initiative defaults to the Dex
  modifier and passive scores to 10 + the Wisdom/Intelligence modifier. Spell slots come from
  `classes` (e.g. `"Paladin 4 / Warlock 2"`) and the campaign's rules.
- **Professions** on a character are `{ "name", "xp", "gear", "bookOnly", "fieldMinutes", "unlocked", "bonus" }`
  (`gear` = a gear tier id of the professions rule, `unlocked` = the gated ranks whose breakthrough
  is made, `bonus` = any other bonus); only `name` is required.
- **Spells** are names or `{ name, level, prepared, concentration }`. The import dialog matches
  names to the SRD compendium of the campaign's rules edition (case and punctuation ignored), which
  fills in the level and concentration and links the spell; other names are kept as homebrew spells
  (level 1 unless given). Cantrips are always prepared.
- **Encounter creatures** are `"4 goblins"`-style strings (digits or number words, plurals fine)
  or `{ name, count, stats }`. A name matches an NPC/monster in the bundle or the world (singular
  or plural); otherwise the creature's `stats` are used, else it becomes a blank custom combatant.
  The DM's import dialog also fills in SRD stat blocks for the campaign's rules edition.
- **Events** use the campaign's calendar (the bundle's own calendar when it has one): `month` is a
  month name (a unique prefix is enough) or its number. Without `year` the event goes in the
  current year.
- **3.5e stat blocks:** a creature's `stats` can carry a `d35` object (initiative, touch and
  flat-footed AC, base attack, grapple, attack and full attack lines, space/reach, special attacks and
  qualities, Fort/Ref/Will with `null` for no save, feats, environment, organization, treasure,
  advancement, level adjustment and `nonabilities` such as `["con"]`). Hit dice go in `hitDice`
  ("3d12 (19 hp)") and the CR stays as printed ("1/3"). Without `d35` a stat block is 5e. The
  offline analyzer and *Analyze with Claude* read 5e stat blocks only; 3.5e ones come from bundles
  (ask Claude chat for 3.5e) or the bundled SRD 3.5.
- **Spells** in a 3.5e campaign match the SRD 3.5; spells per day are not set from `classes` in
  3.5e (the DM sets them on the character).
- **Handouts** need `text` or a PNG/JPEG/WebP/GIF `image` (an image file next to the bundle, or a
  data URL; see *Portraits and handout images*). They are world handouts unless `campaignOnly` is true.
- **Quests** also need an open campaign. `"playerVisible": true` (or `"known": true`) puts a quest
  on the players' quest board in the Player View (title, status, summary, giver and the stages not
  marked `hidden`); it defaults to false.

## Portraits and handout images

NPCs, monsters and player characters can bring a portrait, and handouts an image, as a file next to
the bundle (found the same way as map images, see *Image files*) or as a data URL:

```json
{ "npcs": [{ "name": "Mira Thatch", "portrait": "Portraits/Mira Thatch.png" },
           { "name": "Old Bram", "portrait": { "file": "art/bram.webp" } }],
  "monsters": [{ "name": "Mire Hag", "portrait": "mire-hag.gif", "stats": { … } }],
  "characters": [{ "name": "Ash", "classes": "Wizard 3", "portrait": "Party/Ash.jpg" }],
  "handouts": [{ "title": "Wanted poster", "image": "Handouts/Wanted poster.png" }] }
```

- `portrait` may also be written `portraitFile`, `picture`, `image` or `img`; a handout's `image` may
  be `imageFile` or `file`. Each is a file name or path (a string or `{ "file": … }`), or a
  `data:image/…;base64,…` URL.
- PNG, JPEG, WebP and GIF files are read (not SVG), up to 40 MB each; they count toward the
  bundle's 300 MB of images. Portraits are stored with the world's tokens, handout images with its
  handouts, the same as choosing them in the app.
- A file that can't be found or read leaves the NPC or character without a portrait (with a note in
  the review). A handout keeps its text, or is skipped when it has none.
- **Adding portraits to entries you already have:** an NPC, monster or character whose name the
  world (or the open campaign) already has, and that brings a portrait, gives that portrait to the
  existing entry instead of adding a second one, if it has none yet. The rest of the entry is not
  imported. The review marks those rows *adds its portrait*; rename a row to add it as a new entry
  instead. A bundle can say so itself with `"portraitOnly": true`. So a bundle such as
  `{ "npcs": [{ "name": "Mira Thatch", "portrait": "Mira Thatch.png" }] }` next to a folder of
  pictures gives portraits to the NPCs you already have.
- **Notes:** an NPC or monster note's portrait is the image in its front matter (`portrait:`,
  `image:`, `picture:`, `token:` or `cover:`; a file name, a path or `[[Mira.png]]`), else the first
  image the note shows (`![[Mira.png]]`, `![](art/Mira.png)`). A folder import reads that image from
  the folder.
- In a folder import, the image files a bundle or note uses this way start unticked as image rows of
  their own, so they aren't also imported as maps or handouts.

## Calendar

A bundle can bring the setting's calendar. It becomes the **world calendar**: every campaign that
follows it reads its dates in it, each with its own *today*. With `"scope": "campaign"` (or
`"for": "campaign"`) it is only the open campaign's own calendar, and the world and the other
campaigns keep theirs; that needs an open campaign. The campaign clock doesn't move: *today* is
renamed to the bundle's `today` (or keeps its date number when there is none), so events, trackers
and the timeline stay where they were. On the World Hub (no campaign open) a world calendar is
saved and new campaigns start on `today`.

With a world calendar, the bundle's **yearly** events become World History holidays (shared by every
campaign); one-off events stay events of the open campaign.

```json
{ "calendar": {
    "calendar": {
      "name": "Velmoran Reckoning",
      "months": [ { "name": "Frostmoon", "days": 30 },
                  { "name": "Lanternfast", "days": 1, "intercalary": true },
                  { "name": "Seedmoon", "days": 30, "leapDays": 1 } ],
      "weekdays": ["Moonday", "Tirsday", "Wendday", "Thorday", "Freyday"],
      "weekMode": "continuous",
      "leapRule": "every4",
      "yearSuffix": "AC"
    },
    "today": { "year": 1024, "monthIndex": 0, "day": 3, "minuteOfDay": 540 } },
  "events": [ { "title": "Founding Day", "month": "Seedmoon", "day": 12, "yearly": true } ] }
```

- `months`: `days` each year, `leapDays` added in leap years (a month of `"days": 0, "leapDays": 1`
  only comes in leap years), `intercalary` for festival days outside the months. Strings such as
  `"Frostmoon (30)"` work too.
- `weekMode`: `continuous` (weeks run across months) or `perMonth` (each month starts a new week);
  `weekdayOffset` shifts which weekday year 0 starts on, `firstWeekday` (a weekday name or number)
  sets the one year 1 starts on.
- `leapRule`: `none`, `every4` or `gregorian`.
- `today`: `monthIndex` counts from 0; `month` (a name or a number from 1) and `time` (`"18:45"`)
  are accepted too.
- A calendar JSON file on its own (`{ "months": [...], "weekdays": [...] }`) is read the same way.

The Calendar page's **Import calendar…** button and the import dialog also read:

- **Fantasy-Calendar** exports (`static_data.year_data`): months (timespans), leap days (an
  intercalary leap day becomes a festival day in leap years), the week, `first_day`, a single era as
  the year suffix, the current date (`dynamic_data`) and events dated on a day or repeating on a
  month and day. Other repeat rules, moons, seasons, per-month weeks and days that aren't 24 hours
  are left out with a warning; leap rules other than every 4 years or the Gregorian rule are read as
  every 4 years.
- **Simple Calendar** (Foundry VTT) exports: months (with leap-year lengths), weekdays, the leap
  rule, the year postfix, the first weekday and the current date. Notes are left out.
- **Documents** (Word, PDF, text, markdown) with a calendar: a month list or table (`1. Frostmoon
  (30 days)`, `Frostmoon: 30 days`, `| Month | Days |`), or "N months of M days" with the names
  listed; festival days ("1 day", *festival*, *holiday*); leap days ("31 days (32 in leap years)",
  "every fourth year"); the week ("Days of the week: …", a list under a *Week* heading, "each month
  starts a new week"); today ("The current date is the 3rd of Thawmoon, 1024 AC") and holidays
  listed under a *Holidays* or *Festivals* heading, which become yearly events. A document titled as
  a calendar (or named *calendar* / *reckoning*) becomes the calendar plus a lore page with its
  text; a *Calendar* section in another document sets the calendar and the rest is read as usual. A
  note named or filed as a calendar in a notes folder does the same.

## World History

`history` lists the world's past. It is world content: shared by every campaign and imported on the
World Hub too. Dates are in the world calendar.

```json
{ "history": [
    { "kind": "era", "title": "The Age of Ash", "year": 1201, "endYear": 1240, "content": "An age of fire." },
    { "kind": "event", "title": "The Fall of Highkeep", "year": 1210, "month": "Secondmonth", "day": 15,
      "content": "A dragon burned [[Highkeep]]." },
    { "kind": "event", "title": "The Long Siege", "year": 1250, "endYear": 1255 },
    { "kind": "event", "title": "The First Song", "era": "The Age of Ash" },
    { "kind": "holiday", "title": "Lantern Night", "month": "Firstmonth", "day": 15 }
  ] }
```

- `kind`: `event` (default), `era` (also `age`, `epoch`, `period`, `reign`, `dynasty`) or `holiday`
  (also `festival`, `feast`, `observance`; or `"yearly": true`).
- Events are dated as exactly as they say: `year` (a number or text such as `"1024 DR"`, `"Year
  312"`, negative before year 0), `month` (a name in the world calendar or a number from 1) and
  `day`; `precision` (`day`, `month`, `year`, `era`) is worked out from what is given. A month the
  calendar doesn't have dates the event to its year, with a warning. `endYear` for events that lasted
  years. An event known only by its era names it in `era` (an era of this bundle or of the world).
- Eras have `year` (first year) and `endYear` (last year; leave it out while the era goes on).
  `start`/`end`, `from`/`to` and a `date` object are accepted too.
- Holidays need `month` and `day`.
- `content` is markdown; `[[links]]` resolve like wiki content, and the linked pages and NPCs list
  the entry under *In world history*.
- `timeline`, `worldHistory`, `eras` (as eras) and `holidays` (as holidays) are read as `history`.
- An entry with the same kind, title and year as one the world has is skipped with a warning.

**Documents:** a *Timeline*, *Chronology*, *World History* or *History of the world/realm* section
(or a document titled so) becomes World History: lines that start with a date are events
(`Year 312 — the founding of Highkeep.`, `1024 DR: The Fall of Highkeep. A dragon came.`,
`15 Mirtul 1024: …`, `Mirtul 1024: …`, `50 BC: …`, `| 1024 DR | The fall | text |` table rows);
the first sentence is the title and the rest its text, and paragraphs that follow join the entry
above. A range with an era word (`1201–1240: The Age of Ash`) is an era; other ranges are events
that lasted years. A heading with its years (`### The Third Age (1201 DR – present)`) is an era, and
undated list items under it are events of that era. A bare *History* heading inside an entry stays
part of that entry, and a section with no dated lines stays prose.

**Notes:** notes in `History/`, `Timeline/` or `Eras/` folders, or with `type: history`,
`timeline`, `era`, `event` or `holiday`: a note dated in its front matter (`year`/`date`/`start`,
`end`, `month`, `day`, `era`) or its file name (`1024 DR - The Sundering.md`) is one entry with the
note as its text; a timeline note's dated lines are entries of their own; an undated note stays a
lore page.

## Other formats

The import dialog also reads these and turns them into a bundle for review:

- **Documents** (PDF, Word, text, markdown), offline (`src/renderer/lib/docAnalyzer.ts`): headings
  come from Word heading styles, larger or bold short paragraphs, or markdown typed into Word or a
  text file (`#` headings, emphasis and `|` tables are cleaned, `src/shared/docText.ts`). Group
  headings (*Locations*, *Magic Items*, *Bestiary*, *People*, *Quests*, *Factions*…) tell what the
  entries under them are, and the document's own title is not an entry. Detail headings (*History*,
  *Population*, *Notable places*…) stay inside their entry, and so do an entry's parts (*Actions*,
  *Reactions*, *Attunement*, *Additional Details*…) even at the entry's own heading level. Magic items
  are found by their type and rarity line (`Wondrous item, rare (requires attunement)`,
  `Rare wondrous item`, `Ring, uncommon`, `Consumable Common`, `Weapon (sickle) Uncommon`; other
  categories such as *Consumable*, *Adventuring gear* or *Tool* are kept as the item type), labelled
  lines (`Type: … | Rarity: …`), a rarity in the title (`Name (Rare)`, `Name — Ring, rare`) or a
  `Name. Wondrous item, rare. Text…` paragraph. Stat blocks may use `Armor Class: 15`, `AC 15`,
  `Armour Class`, bold labels, a table of ability scores, a score row set as a heading or wrapped
  onto a second line, labels and values on separate lines (PDF columns) and trait names set as
  headings. Places are also known by their names (*Watch Post*, *Redoubt*, *Waystation*,
  *Encampment*, *Gap*, names ending in *-ford*, *-gate*, *-haven*…). Titles written in capitals
  are set in title case. Gods are found by their title (*Solmara, Goddess of the Dawn*: the page
  *Solmara*, known as *Goddess of the Dawn*), their introduction (*Veyrath is a lesser god of
  storms…*), `Domains:` or `Holy symbol:` lines and a *Gods*, *Deities* or *Pantheon* heading; a
  place named after a god (*Shrine of Solmara, the Dawn Goddess*) stays a place. A group's kind
  comes from its `Kind:` line, its name or first lines (*guild*, *church*, *cult*, *a gang of
  smugglers*…) or the heading it is under (*Religions*, *Guilds*, *Noble Houses*, *Cults*…); a
  heading such as *Cities*, *Villages*, *Demigods* or *History* fills a place's kind, a god's rank
  or a lore page's category the same way. `Label: value` lines fill a page's fields: locations' kind,
  population, region and ruler; factions' kind, leader, headquarters, alignment and goals; deities'
  known as, rank, alignment, domains, holy symbol, pantheon, realm and worshippers; lore's category
  and era; items' value and attunement; shops' owner and location.
- **Monster files:** 5etools JSON (`{ "monster": [...] }`, including homebrew), Foundry VTT dnd5e
  actor exports (one actor or a list) and Improved Initiative exports or stat block lists
  (`src/shared/monsterFormats.ts`).
- **Foundry VTT scenes** (a scene's *Export Data*, `fvtt-Scene-….json`; `src/shared/foundryScene.ts`):
  a map with the scene's grid, walls, doors and lights, and its picture: the file named in the
  scene's background, found next to the scene file or in the imported folder like a bundle's image
  file. Walls that don't block sight are left out; door walls become doors, open when the scene has
  them open; lights reach their dim radius, hidden ones are left out. A scene without global light is
  dark, and one without token vision lets the party see through walls. Everything is scaled to the
  picture's real size. Without its picture the scene updates the world's map of the same name (walls
  only where it has none). On the Maps page, pick or drop the scene and its picture together: the
  picture it names, else one named like the scene, else the only picture you picked.
- **Universal VTT files** (`.dd2vtt`, `.uvtt`, `.df2vtt`) go on the Maps page. A dark ambient light
  in the file makes the map dark.
- **Homebrewery** markdown (`{{monster,frame …}}` or the legacy `> ## Name` layout) in `.md`/`.txt`
  files is rewritten into the printed stat block layout and read by the offline analyzer.
- **Notes folders / Obsidian vaults** (inside any folder you import): each note becomes an
  entry named after its file, so `[[links]]` keep working (`[[Note#Heading|label]]` → `[[Note|label]]`,
  embedded images dropped from the text; an NPC note's image becomes its portrait, see *Portraits and
  handout images*). The kind comes from front matter `type:`/`category:`, tags, or folder
  names such as `NPCs/`, `Locations/`, `Quests/`, `Factions/`, `Gods/`, `Shops/`, `Items/`, `Spells/`,
  `Classes/`, `Species/`, `Feats/`. Folder, tag and `type:` words that name a kind of group, place,
  god or lore fill that field too: `Religions/` gives factions of kind *Religious organization*,
  `Guilds/`, `Noble Houses/`, `Cults/`, `Tribes/` likewise, `Cities/` or `Villages/` a place's kind,
  `Saints/` or `Demigods/` a god's rank, `History/` a lore category. A god's or group's front matter
  (`domains: Life, Light`, `symbol: …`, `leader: …`) fills its fields. A note with none of these is read like a document: an item's type
  line, a stat block or a place's `Population:` line decide its kind and fill its fields, and a note
  that holds a whole document (group headings such as `## Locations`) gives all of its entries; anything
  else is lore. A note named like its folder (`Waterdeep/Waterdeep.md`) becomes the parent of the others
  there. NPC/monster notes with a stat block get it parsed; quest notes take their `- [ ]` tasks as
  stages and `giver:`/`status:` from front matter; a `## Reactions` list becomes lore reactions
  (`src/renderer/lib/notesImport.ts`).
- **Character sheets:** fillable PDF character sheets (D&D Beyond's *Export to PDF* and the
  official fillable sheet) are read from their form fields with pdf.js, offline, including the
  spell names on the spell pages (`src/renderer/lib/characterSheet.ts`).
- **Adventure text:** documents are searched for encounters ("4 goblins and a bugbear attack")
  in each section, matched against the world's creatures and the SRD.
- **Images** (PNG, JPEG, WebP, GIF): an image becomes a map or an image handout. In a folder the
  guess comes from the file name, then its folders ("Maps/", "Handouts/"), then its size (2000 px or
  more on the longer side is a map); GIFs are always handouts. The review can switch a plain image
  between map and handout. Images up to 40 MB; import larger maps on the Maps page.
- **Folders** (*Folder…* or drop a folder): every file above in the folder and its subfolders, in
  one review. Hidden files and folders, `node_modules`, links (shortcuts, symlinks) and system files
  are never read. Notes are limited to 5,000 (50 MB); other files to 500 (2 GB, 300 MB of images,
  200 MB each). Files that can't be imported are listed with the reason: Google Docs files (`.gdoc`,
  `.gsheet`, …) are only links on your computer, so download them as `.docx` or PDF first; `.doc`,
  `.odt` and `.rtf` need saving as `.docx`; VTT maps (`.dd2vtt`, `.uvtt`) and SVGs go on the Maps
  page; `.rfcampaign` and `.rfworld` files have their own import buttons. Each entry names the file
  it came from; a later entry with the same kind and name as an earlier one starts unticked, as do
  images that a note shows (`![[Map.png]]`). *Analyze with Claude* sends only the documents' text
  (PDF, Word, text) and asks first, showing about how many tokens and requests it will use.
- **What's in here?** When you know what a file or folder holds, tell the review: *Everything in here
  is* (above the list of entries) sets one kind for the whole import, or for the folder or file
  picked in the list's filter: *Places › City*, *Groups › Religious organization*, *Deities ›
  Demigod*, *Lore › History*, *NPCs*, *Monsters*, *Magic items*, *Shops*, *Quests* or a homebrew
  type. Every entry read from text takes it, with that field. Printed stat blocks stay creatures
  (unless you pick NPCs or Monsters), and maps, tables, characters, encounters, events, handouts,
  rules, overlays and the calendar keep their kind. A folder's choice wins over the whole import's
  and a file's over its folder's; *Mixed* gives every entry back the kind the analysis found.
  *Analyze with Claude* is told the choice made for the whole import.

## Cross-references

Entries refer to each other by **exact name** (case-insensitive):

- quest `giver`
- wiki `parent`
- map `parent`
- pin `link` (a wiki page, NPC, quest, table or map)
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

- `image` is one of:
  - `{ "file": "Maps/Brindle Vale.png" }`: an image file next to the bundle (PNG, JPEG, WebP, GIF or
    SVG), or a map video (MP4 or WebM). See *Image files* and *Animated maps* below.
  - `{ "svg": "<svg …>" }`: SVG markup.
  - `{ "dataUrl": "data:image/png;base64,…" }`: an embedded PNG, JPEG, WebP or GIF. A GIF with more
    than one frame becomes an animated map.
  - A plain string is read as whichever of the three it is: `"image": "Brindle Vale.png"`.
    `imageFile` (or `file`) on the map is read as `{ "file": … }`, and `svg` or `dataUrl` on the map
    as the same object.
- A map with no `image` updates the world's map of the same name. See *Updating maps already in the
  world* below.
- Images are limited to 40 MB each.
- SVGs need an explicit `width`/`height` or a `viewBox`.
- `<script>` elements and `on…=` event attributes are removed. The app also displays SVGs only as
  images, so they can never run code.
- Pin and zone coordinates are image pixels from the top-left. Out-of-range points are clamped.
- Pins in the `location`, `shop` and `npc` categories are shared by the whole world. Other pins
  belong to the active campaign, unless they have dates or versions (see below). Zones are shared by
  the world.
- Set `"campaignOnly": true` or `false` on a pin or zone to choose its scope yourself.
- A zone's `resources` list what can be gathered in it: `{ "name", "profession", "tier", "respawnDays" }`
  (`tier` is a tier id or name of the gathering rule; `respawnDays` overrides the rule's, `null` =
  the rule's). `gathering` is read as the same list.

### Pins and zones over time

A world pin or zone can be on the map only for a while, or change over the years: each campaign
sees the version for its own date (its clock, in its calendar), and the map changes as the clock
passes those dates.

```json
"pins": [
  { "title": "Mill Ford", "x": 180, "y": 300, "until": "3 Highsun 1352",
    "versions": [
      { "from": "3 Highsun 1352", "title": "Burned mill", "description": "Ash and a broken wheel." },
      { "from": 1360, "removed": true }
    ] },
  { "title": "Flood camp", "x": 420, "y": 610, "era": "The Long Rain" }
],
"zones": [
  { "name": "Thornwood", "points": [100,100, 400,80, 420,300, 90,320],
    "versions": [{ "from": 1352, "name": "Ash fields", "table": "Ash Encounters" }] }
]
```

- `from` is the first date the item is on the map; `until` is the first date it is gone. Leave both
  out for always. `validFrom` / `since` / `start` and `validUntil` / `end` are read the same.
- A date is a year (`1352`, `"1352"`, `"1352 DR"`), a month and a year (`"Highsun 1352"`), a day
  (`"3 Highsun 1352"`, `"Highsun 3, 1352"`), `"1352-03"` / `"1352-03-07"` (month numbers from 1), or
  `{ "year": 1352, "month": "Highsun" or 3, "day": 3 }`. Month names are the world calendar's; a
  month it doesn't have leaves the year, with a warning.
- `era` (or `during`) names a World History era, of this bundle or the world: the item is there
  from the era's first year to the end of its last, and moves when the era's years change.
- `versions` (or `changes`, up to 50) are later versions, in any order. Each has `from` and only
  the fields that change: for pins `title`, `x`, `y`, `category`, `description`, `playerVisible`,
  `link`, `layer`; for zones `name`, `points`, `color`, `notes`, `playerVisible`, `table`,
  `resources`. The version before ends that day. `"removed": true` ends the item at that date; a
  later version after it brings it back.
- Dates and versions are for world pins and zones. A dated pin is a world pin unless it says
  `"campaignOnly": true`, and then its dates are left out with a warning.
- A campaign changes or removes a world pin or zone for itself in the app (*Change for this
  campaign*, *Remove from this campaign*), not in bundles.

### Image files

A bundle can name its map images instead of embedding them, so it stays small and readable:

```json
"maps": [
  { "name": "Valdorn Map", "image": { "file": "Maps/Valdorn Map.png" }, "layer": "world" },
  { "name": "Brindle Vale Map", "image": "Brindle Vale Map.png", "parent": "Valdorn Map" }
]
```

- `file` is a file name or a path relative to the bundle's folder, with `/` or `\`. Drive letters,
  paths that start with `/`, `..` and hidden folders (names that start with a dot) are refused with a
  warning.
- Web addresses are refused with a warning: RealmForge works offline. Save the image next to the
  bundle and give its file name.
- RealmForge looks for the file in this order:
  1. At that path from the bundle's folder.
  2. At that path from the imported folder (folder import), if the bundle sits deeper inside it.
  3. By its file name anywhere in that folder and the folders inside it, ignoring upper or lower case.
  4. By its name with another image extension (`Coast.jpg` finds `Coast.png`).
- When several files match, the one whose folders match the path wins, then the one closest to the
  top. The import notes name the file used.
- The search skips hidden folders, `node_modules` and links (shortcuts), and looks 6 folders deep at
  most. Only files inside the folder are read, never through a link.
- PNG, JPEG, WebP, GIF and SVG files are read. Each image may be up to 40 MB, and one bundle's images
  up to 300 MB together. Files that aren't images are refused. When the name is found only with
  another extension, a still picture is preferred to a GIF (and a GIF to a still when a GIF is named).
- MP4 and WebM files are map videos: see *Animated maps* below.
- A file that can't be found or read leaves the map without an image, with a note in the review that
  names it. That map then updates a world map of the same name, or is unticked.
- In a folder import, the image files a bundle uses also show up as image rows of their own. They
  start unticked ("Another file in this folder uses this image"), so the map isn't imported twice.
  Tick one to import the picture on its own as well.
- Portraits and handout images name their files the same way; see *Portraits and handout images*.

### Animated maps

A map's picture can move: an **MP4** (H.264) or **WebM** (VP8, VP9, AV1) video, or an **animated
GIF**. It plays muted and on a loop on the DM's map and the Player View, under the same grid, fog,
pins, zones and tokens as any map.

```json
"maps": [
  { "name": "Mill Race", "image": { "file": "Maps/Mill Race.webm" }, "parent": "Brindle Vale Map" },
  { "name": "Torchlit Crypt", "image": "Crypt.gif" }
]
```

- A video is named by `file` like an image (the same search, with `.mp4`, `.m4v` and `.webm`), but it
  is never embedded in the bundle: RealmForge checks it and copies it into the world when you import.
  Videos may be up to 1 GB each.
- AVI, MKV, MOV, WMV and other video files are refused with a note: convert them to MP4 (H.264) or
  WebM first. A video this PC can't play (for example an HEVC MP4 without an HEVC decoder) is still
  imported, and the map says why it doesn't move.
- **Video and VTT pairs:** a `.dd2vtt`, `.uvtt` or `.df2vtt` file with the same name next to a video
  (`Mill Race.webm` and `Mill Race.dd2vtt`) gives that map its grid, walls and lights; the VTT's own
  picture isn't used. This works on the Maps page (pick or drop both files) and in folder imports,
  where the VTT is listed as skipped with the reason.
- In a folder import, videos are listed as map rows without being read; the review shows their size,
  length and picture size.
- The map's still frame (for the floor below, placing it on its parent, players whose copy of a video
  over 60 MB can't be sent) is made after the import.

### Updating maps already in the world

A map entry with no `image` (or whose image file wasn't found) updates the world's map of the same
name (case doesn't matter) instead of adding a new one. Its image stays as it is.

- `parent`, `footprint`, `layer`, `layerZoom`, `grid`, `lighting` and `wallsBlockSight` are applied
  when the entry gives them. A `parent` that would put the map inside itself is refused with a
  warning.
- `walls` are added only to a map that has no walls, doors or lights yet. A map with its own keeps
  them, with a warning, so walls you drew or corrected stay.
- New `pins` are added. A pin with the same title as one already on the map keeps its place: only an
  empty description, a missing layer or a missing link is filled in. If that pin has no dates or
  versions yet, it takes the entry's `from`, `until`, `era` and `versions`.
- New `zones` are added. A zone with the same name as one already on the map is skipped, except that
  a zone with no dates or versions yet takes the entry's.
- An entry with no image and no world map of that name is skipped with a warning.
- Importing the same bundle again (with its images) works the same way. When a map's name is already
  in the world, the review marks the row "updates" and the map is updated, not copied. Only a map that
  says where it sits or what is on it (`parent`, `layer`, `footprint`, `layerZoom`, `grid`, `pins`,
  `zones`, `walls`, `lighting` or `wallsBlockSight`) is treated this way. A bare picture with a taken name is a new map, unticked. Rename the row to update
  another map, or to add a copy.

```json
"maps": [
  { "name": "Brindle Vale Map", "parent": "Valdorn Map",
    "footprint": { "x": 300, "y": 200, "width": 400, "height": 250 },
    "pins": [{ "title": "Mill Ford", "x": 180, "y": 300, "layer": "local" }] }
]
```

### Walls, doors and light

Walls and closed doors stop the party's sight on the DM's map and the Player View. A map entry may
carry them, and say how the map is lit:

```json
"maps": [
  {
    "name": "Old Mill",
    "image": { "file": "Old Mill.webp" },
    "grid": { "type": "square", "size": 100, "distancePerCell": 5, "offsetX": 0, "offsetY": 0 },
    "lighting": "dark",
    "walls": {
      "walls": [{ "points": [0, 0, 500, 0, 500, 500] }],
      "portals": [{ "bounds": [{ "x": 200, "y": 500 }, { "x": 300, "y": 500 }], "closed": true }],
      "lights": [{ "position": { "x": 200, "y": 200 }, "range": 400, "color": "#ff9900" }]
    }
  }
]
```

- `walls` holds `walls` (lines as `[x1, y1, x2, y2, …]` in `points`), `portals` (doors: the two ends
  in `bounds`, `closed` true or false; `doors` is read as the same list) and `lights` (`position`,
  `range` in pixels, `color`, `shadows` false for a light that shines through walls). A plain list of
  lines (`"walls": [[0, 0, 500, 0], …]`) is read as walls. `vtt` is read as `walls`. Points are image
  pixels, like pins.
- `lighting`: `"day"` (or left out) = the party sees as far as their line of sight goes; `"dark"`
  (also `night`) = only their own range and lit areas; `"clock"` (also `time`) = day from 06:00 to
  18:00 on the campaign's clock.
- `wallsBlockSight`: `false` lets the party see through walls (they still show on the DM's map).
- `grid.offsetX` / `offsetY` move the grid's first line from the image's corner, in pixels.
- `sceneSize` (`{ "width", "height" }`) says the walls, grid and lights were drawn for a picture of
  that size (another tool's scene). They are scaled to the image you import with them.
- Doors open and lights switched off are kept per campaign, not in the bundle.

### Map layers

A map can say which layer of the setting it shows, so that scrolling in on a world map shows each
closer layer's markers in turn and carries on into the sub-maps placed on it.

- `layer` (also `scale` or `level`): `world`, `region`, `local`, `place` or `site`, a number 0–4, or a
  word such as `continent`, `kingdom`, `province`, `district`, `city`, `town`, `village`, `dungeon`,
  `tavern`, `inn`, `building`, `room` or `battle map` (a trailing "scale", "layer", "level" or "map" is
  ignored). No layer: the map's markers show at every zoom. A map with a `parent` and no layer of its
  own takes the layer after its parent's.
- `layerZoom` (also `zoomPerLayer`): how many times closer each layer is, 1.25–16 (default 2;
  `"×4"` is read as 4).
- `footprint` (also `placement` or `area`): where the map sits on its `parent`, in the parent's image
  pixels: `{ "x", "y", "width", "height" }` (`w`/`h` accepted) or `[x, y, width, height]`. Scrolling in
  on that box goes into the map; scrolling out of the map lands back on the box. A footprint without a
  `parent` is skipped with a warning, and so is a `parent` that would put a map inside itself.
- A pin's `layer` (same values) shows it only at that layer's zoom. Pins without one show at every
  zoom. A pin with `link` to another map also lets the DM scroll into that map from the pin.

```json
"maps": [
  { "name": "Valdorn", "image": { "svg": "…" }, "layer": "world",
    "pins": [{ "title": "Capital", "x": 200, "y": 200, "layer": "world" },
             { "title": "Old mill", "x": 260, "y": 240, "layer": "region" }] },
  { "name": "Brindle Vale", "parent": "Valdorn", "image": { "svg": "…" },
    "footprint": { "x": 525, "y": 360, "width": 350, "height": 280 } }
]
```

### Floors of a building

A building with several floors is one map per floor. The **main floor** (usually the ground floor)
sits on the town or region map like any sub-map, with its `parent` and `footprint`; the other floors
belong to it and take its parent and layer (their own `parent`, `layer` and `footprint` are not
used). The DM moves between floors with the floor buttons on the map, `PageUp`/`PageDown` or stairs.

- `floorOf` (also `building`): the name of the building's main floor, a map in this bundle or
  already in the world. A map that names a main floor becomes one of its floors.
- `floor` (also `storey`): the floor's number, -20 to 50: `0` the ground floor, `1` the floor above,
  `-1` the first basement. Words work too: `"ground"`, `"G"`, `"basement"`, `"basement 2"`, `"B1"`,
  `"cellar"`, `"floor 3"`, `"level -1"`, `"2nd floor"`. Give it to the main floor as well when it
  isn't the ground floor. A number given twice stays with the first map; the other moves to a free number, with a warning.
  Without a number a floor goes above the highest one.
- `floorName` (also `floorLabel`): what the floor is called (`"Loft"`, `"Wine cellar"`). Without
  one it reads "Ground floor", "Floor 2", "Basement" or "Basement 2".
- `align` (also `floorAlign`): where the floor's image sits on the main floor's, in the main floor's
  pixels: `{ "x", "y", "scale" }` (`scale` = main-floor pixels per floor pixel). Leave it out when
  every floor is drawn in the same frame at the same size, which is easiest: the floors then line up
  pixel for pixel. The DM can also line floors up on the map (*Line up* in the Layers panel).
- `floors`: instead of separate entries, the main floor may list its floors inside it, each a map
  entry of its own (`floor`, `floorName`, `align`, `image`, `pins`, `zones`…) without `floorOf`. A
  floor with no `name` is called after the building, as "Old Mill – Loft". A floor can't list floors.
- Stairs are pins with `link` to the floor they lead to. Following them keeps the spot on the map:
  a stairs pin on the other floor that links back is where the party lands.
- A map with `floor` that no other map names in `floorOf` stays a map of its own, with a warning.
  So does a floor whose main floor isn't found.
- Importing the bundle again changes nothing: floors already in that building keep their place and
  only take the numbers, names and alignment the entries give.
- Folder import: images named like the floors of one building, such as `Old Mill.png`,
  `Old Mill - Loft.png`, `Old Mill (Cellar).png`, `Tower_L2.png` or `Tower B1.png`, or a folder
  `Old Mill/` holding `Ground.png` and `Upstairs.png`, are suggested as one building in the review
  (the floor nearest the ground leads). Renaming the main floor's row keeps its floors with it.

```json
"maps": [
  { "name": "Old Mill", "parent": "Hilltop", "image": { "file": "old-mill.png" },
    "footprint": { "x": 410, "y": 300, "width": 60, "height": 48 }, "floor": 0,
    "pins": [{ "title": "Stairs up", "x": 820, "y": 140, "link": "Mill loft" },
             { "title": "Trapdoor", "x": 200, "y": 600, "link": "Mill cellar" }] },
  { "name": "Mill loft", "floorOf": "Old Mill", "floor": 1, "floorName": "Loft", "image": { "file": "old-mill-loft.png" },
    "pins": [{ "title": "Stairs down", "x": 820, "y": 140, "link": "Old Mill" }] },
  { "name": "Mill cellar", "floorOf": "Old Mill", "floor": "basement", "image": { "file": "old-mill-cellar.png" },
    "pins": [{ "title": "Ladder up", "x": 200, "y": 600, "link": "Old Mill" }] }
]
```

## Scope

World content goes to the world: wiki pages, creatures, tables, maps, house rules, (unless
`campaignOnly`) handouts and reactions on wiki pages and creatures. Quests, characters, encounters,
the calendar, calendar events and reactions on quests or PCs go to the **active campaign**. If no campaign is open (the World Hub), they are skipped with a warning.

A map whose embedded image can't be read (wrong type, too big, no size) is skipped with a warning. The
rest of the import runs in one database transaction: if anything fails, nothing is added and the
map images already written are deleted.
