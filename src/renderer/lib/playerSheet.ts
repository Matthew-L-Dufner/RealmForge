import type { CharacterRecord, EncounterRecord, LootItemRecord, XpMode } from '@shared/domain'
import type { PlayerSheet } from '@shared/gameProtocol'
import { normalizeSheet } from '@shared/pcSheet'
import { normalizeSpellcasting } from '@shared/spellcasting'

/**
 * A player's own character as their app shows it (Phase 22a): everything on the party card plus
 * abilities, spells, slots, coins and what they carry. Only ever sent to that player. Never the
 * DM's notes, item notes or anything about other characters.
 */
export function buildPlayerSheet(
  c: CharacterRecord,
  loot: LootItemRecord[],
  opts: { xpMode: XpMode; deathSaves: boolean; /** The running fight (players' own token and turn). */ encounter?: EncounterRecord | null }
): PlayerSheet {
  const sc = normalizeSpellcasting(c.spellcasting)
  const fight = opts.encounter?.status === 'running' ? opts.encounter : null
  const combatant = fight?.combatants.find((x) => x.kind === 'pc' && x.refId === c.id) ?? null
  const sheet = normalizeSheet(c.sheet)
  const ds = sheet.deathSaves
  return {
    id: c.id,
    name: c.name,
    species: c.species,
    classes: c.classes,
    level: c.level,
    portraitPath: c.portraitPath ?? null,
    hp: { current: c.hpCurrent, max: c.hpMax, temp: c.hpTemp },
    ac: c.ac,
    speed: c.speed,
    initiativeBonus: c.initiativeBonus,
    passives: { perception: c.passivePerception, insight: c.passiveInsight, investigation: c.passiveInvestigation },
    spellSaveDc: c.spellSaveDc,
    senses: c.senses,
    abilities: { ...c.abilities },
    xp: opts.xpMode === 'milestone' ? null : c.xp,
    coins: { ...c.coins },
    inspiration: c.inspiration,
    exhaustion: c.exhaustion,
    conditions: [...(c.conditions ?? [])],
    concentration: sc.concentration ? sc.concentration.name || 'Concentrating' : null,
    deathSaves: opts.deathSaves && c.hpMax > 0 && c.hpCurrent <= 0 ? { success: ds.success, fail: ds.fail, stable: ds.stable } : null,
    slots: sc.slots.flatMap((max, i) => (max > 0 ? [{ level: i + 1, max, used: Math.min(max, sc.used[i] ?? 0) }] : [])),
    pact: sc.pact ? { ...sc.pact } : null,
    spells: [...sc.spells]
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
      .map((s) => ({ name: s.name, level: s.level, prepared: s.prepared, concentration: s.concentration })),
    items: loot
      .filter((l) => l.ownerId === c.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((l) => ({ name: l.name, qty: l.qty, attuned: l.attuned })),
    languages: [...sheet.languages],
    token: combatant?.token && !combatant.hidden ? { id: combatant.id, mapId: combatant.token.mapId } : null,
    myTurn: !!combatant && fight?.turnId === combatant.id
  }
}
