# Species adjustment overlays (`realmforge.species_overlay/1`)

An overlay is a change laid over a character's species: a curse, a planar or spiritual
transformation, a template. It scales with the bearer's **total character level** (1–20). RealmForge
reads it from JSON, checks it, and runs it on the character sheet, party cards, combat tracker and
game clock. Nothing about a particular overlay is built into the app. Everything comes from the pack.

- **JSON Schema:** [`schemas/realmforge_species_overlay_v1.schema.json`](../schemas/realmforge_species_overlay_v1.schema.json)
  (draft 2020-12). The app can also save it from the *Species Adjustments* page (*Save JSON Schema…*).
- **Examples:** [`docs/examples/thornbound.overlay.json`](examples/thornbound.overlay.json), a made-up overlay
  with breeds, archetypes, a clock and weaknesses, and [`docs/examples/kettlesoul.overlay.json`](examples/kettlesoul.overlay.json),
  one with a pool that fills by itself and boils over, a scaling die and ability-choice bonuses in the steps.
- **Validation:** `validateOverlay()` in `src/shared/speciesOverlay.ts`. Anything the schema refuses, the
  app refuses too, and the message gives the path (`baseProgression[2].features[0].uses.per: must be one
  of …`). Unknown fields are allowed by the schema: the app warns about them and drops them. Keys that
  start with `$` or `x-` are ignored without a warning, so you can keep your own notes in `x-notes`.
- **Engine:** `src/renderer/lib/speciesOverlays.ts` (pure, unit-tested in `tests/phase17.test.ts`,
  `tests/overlayChoices.test.ts` and `tests/overlayPools.test.ts`).

## Getting overlays into a world

- **Species Adjustments page** › *Import overlay pack…*: a `.overlay.json` file with one definition, a list
  of them or `{ "overlays": [...] }` (up to 50). The dialog lists what passed, what each one replaces and
  every problem. Overlays with errors are left out.
- **Import file / folder:** a `.overlay.json` file (or any `.json` file holding overlays) becomes review rows
  of kind *Species adjustment*, next to everything else in the folder.
- **Bundles:** `"overlays": [ … ]` in a `.rforge.json` bundle, plus `"overlay"` on NPCs and characters (see
  below). Overlays are saved first, so the NPCs and characters in the same bundle can use them.
- **Converting your own documents:** give an AI assistant the JSON Schema and your overlay text, ask for one
  `.overlay.json` per overlay, and import the files. RealmForge checks them on import and lists each
  problem with its path, so you can paste the list back to the assistant to fix.

An overlay's `id` is its identity. Importing an overlay with an id the world already has **replaces**
that overlay; characters that use it keep their state. Deleting an overlay keeps its bearers' states,
and a later import with the same id brings them back. Changing the id in *Edit JSON* moves every
bearer along. Overlays are world content: they are in `.rfworld` files, and `.rfcampaign` files carry
the overlays their characters, NPCs and monsters use.

## The definition

```jsonc
{
  "schema": "realmforge.species_overlay/1",
  "id": "thornbound",                 // a-z, 0-9, _ and -, up to 64 characters
  "version": 2,                       // optional: your own revision number, shown on the pack page
  "name": "Thornbound",
  "category": "cursed",               // cursed | planar | spiritual | template
  "loreSummary": "…",
  "languagesAdded": ["Sylvan"],
  "labels": { … },
  "abilityChoice": { … },
  "breeds": [ … ],
  "archetypes": [ … ],
  "saveDcFormula": { "base": 8, "levelScaling": "proficiency", "ability": "WIS" },
  "scalingDice": [ … ],
  "abilityRules": { "locks": { … }, "substitutions": { … } },
  "resourcePool": { … },
  "exhaustionClock": { … },
  "weaknesses": [ … ],
  "baseProgression": [ … ],
  "forkLevel": 9,
  "variants": [ … ]
}
```

Abilities are written `STR`, `DEX`, `CON`, `INT`, `WIS`, `CHA`. Where the bearer chooses the ability
(see *Ability choice*), the save DC, a step's `abilityBonuses` and the pool's capacity can name the
choice instead:

| Name | Means |
|---|---|
| `CHOICE_PRIMARY` | the first ability of the choice |
| `CHOICE_SECONDARY` | the second ability of a split; with a single ability, that one |
| `CHOICE_LEVEL_BONUS` | the ability picked for a level bonus |

So `"abilityBonuses": { "CHOICE_PRIMARY": 1 }` at level 6 adds 1 to whatever the bearer chose. They need an
`abilityChoice` (the app warns without one).

### Save DC

`base + level part + ability modifier`. The level part is the total level (`total_level`), half of it
rounded down (`half_level`) or the proficiency bonus (`proficiency`). `save_dc` modifiers add to it.
With `"ability": "CHOICE_PRIMARY"` the DC follows the bearer's choice; `fallbackAbility` (an ability) is
used until it is made, otherwise the sheet shows the DC without an ability and asks for the choice.

### Ability rules

- `locks`: `{ "DEX": 12 }` sets a score, after every bonus.
- `substitutions` (from `unlockAtLevel`): `hpPerLevelAbility` (the *Level-up HP* button uses it in place of
  CON), `concentrationAbility` (the concentration save toast names it), `conSaveAbility`, and
  `removesConScore` (shown on the sheet). Each takes `CHA`, `WIS` or `INT`.

### Progression

`baseProgression` is one step per level that brings something. A bearer gets every step up to their
level at once, so a level 7 character who gains the overlay starts with all of levels 1–7.

```jsonc
{ "level": 4, "spikeType": "major",        // major | minor | fork
  "title": "Deep roots",
  "abilityBonuses": { "CON": 1 },
  "naturalArmorBase": 12,                  // AC = base + the full DEX modifier, a shield on top
  "dr": { "value": 3, "bypass": "slashing", "apexBonus": 2 },
  "fastHealingOrRegen": { "value": "2", "tag": "regeneration" },   // or "fast_healing"; a number or dice
  "features": [ … ] }
```

The latest natural armor, DR and healing step counts. Natural armor is used when it beats the AC the
character's armor gives (characters whose AC is worked out from their armor). DR and its apex bonus are
shown on the sheet and in combat: the DM applies them.

### Features

```jsonc
{ "id": "thorn_lash", "name": "Thorn Lash", "description": "…",
  "tags": ["thorns"],                       // weaknesses and thresholds switch features off by tag
  "activation": "action",                   // passive | action | bonus_action | reaction | free | special
  "cost": 2,                                // resource points
  "uses": { "count": "proficiency", "per": "long_rest" },   // a number, "proficiency" or an ability (its modifier, at least 1)
  "save": { "ability": "DEX", "onSuccess": "half damage" }, // against the overlay's save DC
  "damage": { "formula": "2d6", "damageType": "piercing" },
  "range": "15 ft.",
  "modifiers": [ … ],
  "replaces": "thorn_lash_1" }              // the earlier feature it improves is no longer listed
```

`per` is `turn`, `round`, `encounter`, `short_rest`, `long_rest` or `day`. A feature's id also counts as
one of its tags.

A feature can also be written as its id alone: `"features": ["warm_hands", { … }]`. The id must follow
the id rules; the sheet names it from the id (`warm_hands` → *Warm hands*) with no description, so
use the full object for anything the table needs to read.

### Modifiers

| `type` | Fields | What the app does |
|---|---|---|
| `ability` | `ability`, `value`, `max?` | adds to the score (up to `max`) |
| `ac` | `value` | adds to Armor Class |
| `speed` | `value`, `mode?` | walking speed + `value`; `fly`, `climb`, `swim`, `burrow` gained at `value` ft. |
| `save` | `ability` or `"all"`, `value` | added to those saves |
| `attack` | `value` | added to attack rolls |
| `damage` | `formula`, `damageType?` | extra damage, listed |
| `resistance`, `immunity`, `vulnerability` | `damageType` | listed with the defences |
| `condition_immunity` | `condition` | listed with the defences |
| `sense` | `sense`, `range` | listed |
| `skill` | `skill`, `value` | listed |
| `advantage`, `disadvantage` | `on` | listed |
| `hp_max` | `value`, `perLevel?` | hit point maximum (per total level with `perLevel`), shown |
| `save_dc` | `value` | added to the overlay's save DC |
| `note` | `text` | listed |

### Resource pool and tiers

```jsonc
"resourcePool": {
  "id": "sap", "name": "Sap", "decayRule": "Loses 1 point at each dawn.",
  "baseCapsByLevel": { "1": 2, "4": 4, "8": 6 },     // the highest key at or below the level counts
  "tiers": [ { "id": "budding", "name": "Budding", "minPoints": 2, "maxPoints": 4, "unlockAtLevel": 1,
               "modifiers": [ { "type": "speed", "value": 5 } ], "description": "…" } ] }
```

Only `id` and `name` are required. The bearer's points are set on the sheet (or with − / +), up to the
cap. The highest unlocked tier the points reach is in force. The `resource_tiers` tag switches every
tier off. A tier needs `minPoints` or `minFraction`; `unlockAtLevel` defaults to 1 and `modifiers` to none.

**Capacity from a formula** (in place of `baseCapsByLevel`):

```jsonc
"capacity": { "base": 0,
              "abilities": ["CON", "WIS", "CHA"], "pick": "chosen",   // or "best" (the default)
              "proficiency": true, "perLevel": 0.5, "min": 2, "max": 12 }
```

The cap is `base` + an ability modifier + the proficiency bonus (with `proficiency`) + `perLevel` × the
total level (rounded down), then held between `min` and `max` and never below 0. With `"pick": "best"`
the highest modifier of `abilities` counts; with `"chosen"` the sheet lets the bearer choose one of them
(the first until then). `abilities` may name the choice (`CHOICE_PRIMARY`). The modifier is taken from
the bearer's scores with the overlay's bonuses, but before tier modifiers. A variant's
`resourceCapBonusPerLevelAbove8` and `resourceCapMax` apply on top of either way of giving the cap.

**Stages by fraction:** `"minFraction": 0.5` puts a tier in force from half the cap (rounded up) and
`1` at the full cap, so the stages follow the cap as it grows.

**Filling by itself:**

```jsonc
"gain": { "perTurn": 1, "everyHours": 4, "amount": 1, "description": "…" }
```

`perTurn` points are added at the start of each of the bearer's turns in the combat tracker. `amount`
points (1 by default) are added every `everyHours` of game time for player characters; the clock carries
the part of a period already passed (`resourceHours` on the state), and the past view does the same.

**Past the top:**

```jsonc
"overflow": { "name": "Boil over", "description": "…",
              "resetTo": 0,                           // the points left after it (0 by default)
              "diePerPoint": "steam_die",            // a scaling die, rolled once per point released
              "damageType": "fire",
              "selfDamage": "half",                   // none | half | full: the bearer's share
              "selfSave": { "ability": "CON", "base": 10, "perPoint": 1 } }   // the bearer's save DC
```

With an `overflow`, adding a point at the cap releases the whole pool (the cap + 1 points): the app rolls
the die once per point released, toasts the damage, the bearer's share and save DC, writes it to the
session log and sets the pool to `resetTo`. On the sheet and in the combat tracker the bearer's share comes
off its hit points; when game time sets it off, the toast says it and the DM applies it. Creatures around
it are damaged by the DM. Without an `overflow` the pool simply stops at the cap.

### Scaling dice

```jsonc
"scalingDice": [ { "id": "steam_die", "name": "Steam die",
                   "byLevel": { "1": "1d4", "5": "1d6", "11": "1d8", "17": "1d10" } } ]
```

A die that grows with the total level (the highest key at or below it counts). The sheet shows it with a
roll button, and an overflow can roll it per point. Formulas are dice like `2d8` or `1d6+1`, or a number.

### Exhaustion clock

```jsonc
"exhaustionClock": {
  "id": "wilting", "name": "Wilting",
  "initialGraceHours": 48, "stepHours": 24, "maxLevelBeforeStasis": 4,
  "clearedByLongRest": false, "clearRule": "Feeding resets the hours; each feeding removes one level.",
  "thresholdEffects": [ { "minExhaustionLevel": 3, "suppressesTags": ["resource_tiers"], "description": "…" } ],
  "frenzyRule": { "triggerSummary": "…", "restraintRoll": { "die": "1d20", "failMax": 5, "passMin": 15 }, "failEffect": "…" },
  "maxLevelOutcome": { "type": "torpor" } }
```

- The clock runs on the campaign's game clock. When time moves forward, each PC's hours since feeding
  grow. A level is added at `initialGraceHours`, then one every `stepHours`, up to `maxLevelBeforeStasis`.
  A notice and a session log entry come with each level. *Fed* on the sheet resets the hours and keeps
  the levels. The DM lowers the level by hand, as the `clearRule` says. NPC and monster overlays are set
  by hand.
- `thresholdEffects` switch tags off from a level on.
- `frenzyRule` gives a *Restraint roll* button: `failMax` or less fails, `passMin` or more holds.
- `maxLevelOutcome` is what the last level means:
  - `torpor` (the default): the bearer is in stasis until fed.
  - `soul_consumption`: the bearer is dying. After `graceHoursBeforeFatal` hours at the last level the
    outcome is fatal; with no grace hours, it is fatal at once. `recoveryRequirement` and `fatalNote`
    are shown with the countdown and in the notices.
- Taking the clock back (the past view) shows the clock as it was, and changes nothing.

### Weaknesses

```jsonc
{ "id": "salt", "name": "Salt", "triggerTag": "salt_ground",
  "suppressesTags": ["regeneration"],
  "duration": "while_exposed",              // while_exposed | until_next_turn | instant
  "damageByLevel": [ { "minLevel": 1, "maxLevel": 8, "formula": "1d4", "damageType": "necrotic" } ],
  "planeExceptions": [ { "planeTag": "thornwild", "note": "…" } ],
  "description": "…" }
```

- **while_exposed:** the weakness is on while the bearer's surroundings include `triggerTag`. Toggle it
  with the weakness button or the surroundings tags on the sheet or combat row. While exposed, its tags
  are off and its damage is rolled at the start of each of the bearer's turns.
- **until_next_turn:** the button (a hit by the trigger) switches the tags off until the bearer's next
  turn starts in combat. Outside combat they stay off until cleared. Its damage is rolled once.
- **instant:** the damage is rolled once.
- `planeExceptions` notes are shown while the surroundings include their `planeTag`.
- Fast healing and regeneration work at the start of the bearer's turn at 1 HP or more, unless their tag
  (`fast_healing`, `regeneration`) is off.
- Built-in tags: `resource_tiers`, `natural_armor`, `damage_reduction`.

### Variants

```jsonc
"forkLevel": 9,
"variants": [ { "id": "bramble_warden", "name": "Bramble warden", "role": "defender",
                "resourceCapBonusPerLevelAbove8": 1, "resourceCapMax": 10,
                "milestones": [ { "level": 12, "title": "…", "features": [ … ] } ] } ]
```

From `forkLevel` the bearer chooses a variant. The sheet asks for one until then. Milestones may be at
any level from 1 to 20 and stack with the base progression. They count once the variant is chosen, so a
milestone below the fork level waits for it (the app warns). With `"forkLevel": 1` the variant is chosen
with the overlay.

### Ability choice

```jsonc
"abilityChoice": { "name": "Rootbond", "description": "…",
                   "single": 2,                              // the whole bonus on one ability
                   "split": [1, 1],                          // or split over two different abilities
                   "levelBonus": { "level": 4, "value": 1 } } // a later bonus on an ability of the bearer's choice
```

The bearer chooses where the bonus goes: `single` puts it all on one ability, `split` puts the first
number on one ability and the second on another. `levelBonus` adds `value` to one more ability from that
total level on. The choices are made on the sheet; until they are, the sheet and the party card say what
is still to place. The bonuses come after the progression's `abilityBonuses` and before modifiers, so
`locks` still win. Every field has a default (`"Ability choice"`, 2, `[1, 1]`, no level bonus), so
`"abilityChoice": {}` is the usual +2 or +1/+1.

To spread the bonus over levels, put `0` in `single` and `split` and give it in the steps with the choice
names: `{ "level": 6, "abilityBonuses": { "CHOICE_PRIMARY": 1 } }`, `{ "level": 10, "abilityBonuses":
{ "CHOICE_SECONDARY": 1 } }` and `{ "level": 4, "abilityBonuses": { "CHOICE_LEVEL_BONUS": 1 } }` (a pick of its
own, made on the sheet). The sheet's labels add the steps up.

### Breeds

```jsonc
"breeds": [ { "id": "blackthorn", "name": "Blackthorn", "description": "…",
              "progression": [ { "level": 1, "title": "Black bark", "naturalArmorBase": 13, "features": [ … ] },
                               { "level": 6, "title": "Ironwood", "features": [ … ] } ] } ]
```

A breed is a line of the overlay that the bearer has from the start (unlike a variant, chosen at the fork
level). Its steps have the same fields as `baseProgression` steps, but `spikeType` may be left out. They
are added to the base progression: at the same level, a breed's natural armor, DR and healing count over
the base step's. The sheet asks for a breed when the overlay has them. Feature ids should not repeat a
base or variant feature's id (the app warns).

### Archetypes

```jsonc
"archetypes": [ { "id": "warrior", "name": "Warrior", "description": "…",
                  "classes": ["Fighter", "Barbarian", "Monk"] } ]
```

Archetypes group the bearer's classes, so a feature or an exhaustion threshold can work differently for
each group. When the overlay is added to a character, the archetype of the class with the most levels is
suggested (class names are matched as whole words, homebrew classes too); the DM can pick another.
Features and threshold effects say what changes with `byArchetype`, keyed by archetype id:

```jsonc
"byArchetype": {
  "warrior": { "description": "Grapplers take 1d4 piercing damage instead.",
               "modifiers": [ { "type": "skill", "skill": "Athletics", "value": 1 } ] },
  "scholar": { "description": "…" } }
```

The bearer's archetype part is shown under the feature or threshold, and its modifiers count while the
feature is in force (a suppressed feature's part is off too) or, on a threshold, from that exhaustion
level on. Archetypes without an entry use the feature as written. A key that isn't one of the overlay's
archetypes is warned about.

### Labels

```jsonc
"labels": { "variant": "Path", "breed": "Seedline", "archetype": "Calling" }
```

The words the sheet, the party card and the pack page use for variants, breeds and archetypes. Without
them the app says *Variant*, *Breed* and *Archetype*. Name the ability choice with `abilityChoice.name`.

## On a character

Characters (campaign content), NPCs and monsters (world content) and monsters in a fight each hold a
state. A monster added to an encounter gets its own copy, so each goblin has its own points and exposure.

```jsonc
{ "overlayId": "thornbound",          // the definition's id
  "selectedVariantId": null,
  "selectedBreedId": null,            // a breed id
  "classArchetype": null,             // an archetype id
  "abilityChoice": { "mode": "split", "primaryAbility": "WIS", "secondaryAbility": "CON",
                     "levelBonusAbility": "STR" },   // single: no secondaryAbility
  "currentResourcePoints": 0,
  "resourceAbility": null,            // the ability the pool's capacity uses ("pick": "chosen")
  "resourceHours": 0,                 // game hours toward the pool's next timed gain
  "hoursSinceLastFed": 0,
  "overlayExhaustionLevel": 0,
  "hoursAtMaxLevel": 0,               // soul consumption countdown
  "activeEnvironmentalTags": [],      // surroundings (weakness triggers, planes)
  "activeRoundSuppressions": [ { "tag": "regeneration", "expiresAtTurnStartOfCombatantId": "…" } ],
  "sanctuaryLocations": [ { "name": "…", "plane": "material" } ],   // or plane_of_shadow
  "customNotes": "",
  "level": 11 }                       // NPCs and monsters only; PCs use their own level
```

In a bundle, `"overlay"` on an NPC or character may be the id alone (`"overlay": "thornbound"`) or an
object with `id`, `variant`, `breed`, `archetype`, `level` (NPCs), `resourcePoints`, `hoursSinceFed`,
`exhaustionLevel` and `abilityChoice`, or the field names above. In `abilityChoice`, abilities may be
written `WIS`, `wis` or `Wisdom`, and `primary`, `secondary` and `levelBonus` (or `level4BonusAbility`)
are read too.
