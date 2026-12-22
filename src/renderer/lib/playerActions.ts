/**
 * Players acting on their own character (Phase 22b), the pure part: checking an action against the
 * character and the running fight, the new values it leads to, the words for the activity list and
 * the session log, and what to keep for undo. The DM's window applies the result through the same
 * store functions as the DM's own tools (`stores/playerActions.ts`).
 */
import type { CharacterRecord, Combatant, CombatToken, EncounterRecord } from '@shared/domain'
import type { HostActionRequest, PlayerAction } from '@shared/gameProtocol'
import { castSpell, ordinal, type CharacterSpell, type Spellcasting } from '@shared/spellcasting'
import { CONDITIONS } from './dnd'

export type ActionCheck = { ok: true } | { ok: false; reason: string }

const no = (reason: string): ActionCheck => ({ ok: false, reason })
const yes: ActionCheck = { ok: true }

/** Conditions a player may set on their own character (HP looks after Unconscious, spells after concentration). */
export const PLAYER_CONDITIONS: readonly string[] = CONDITIONS.filter((c) => c !== 'Unconscious' && c !== 'Concentrating')

/** What the action does, after the character's name ("takes 7 damage"). */
export function describeAction(a: PlayerAction, extra: { item?: string; shop?: string } = {}): string {
  switch (a.kind) {
    case 'move':
      return 'moves their token'
    case 'hp':
      return a.change === 'damage' ? `takes ${a.amount} damage${a.crit ? ' (critical hit)' : ''}` : a.change === 'heal' ? `heals ${a.amount} HP` : `gains ${a.amount} temporary HP`
    case 'condition':
      return a.on ? `is ${a.name}` : `is no longer ${a.name}`
    case 'slot':
      return `${a.spend ? 'spends' : 'gets back'} a ${a.pact ? 'pact slot' : `${ordinal(a.level)}-level slot`}`
    case 'cast':
      return `casts ${a.spell}${a.slot ? (a.slot.pact ? ` with a pact slot (level ${a.slot.level})` : ` at level ${a.slot.level}`) : ''}`
    case 'endConcentration':
      return 'stops concentrating'
    case 'deathSave':
      return 'rolls a death save'
    case 'inspiration':
      return a.on ? 'takes Heroic Inspiration' : 'uses Heroic Inspiration'
    case 'roll':
      return `rolls ${a.label ? `${a.label} (${a.expr})` : a.expr}${a.mode !== 'normal' ? ` with ${a.mode}` : ''}`
    case 'buy':
      return `asks to buy ${a.qty > 1 ? `${a.qty} × ` : ''}${extra.item ?? 'an item'}${extra.shop ? ` from ${extra.shop}` : ''}`
  }
}

/** "Pip (Kit) takes 7 damage": the activity line for a request. */
export function requestLine(req: Pick<HostActionRequest, 'characterName' | 'player' | 'action'>, extra?: { item?: string; shop?: string }): string {
  return `${req.characterName} (${req.player}) ${describeAction(req.action, extra)}`
}

/** The character's combatant with a token in the running fight. */
export function playerCombatant(enc: EncounterRecord | undefined, characterId: string): (Combatant & { token: CombatToken }) | undefined {
  if (!enc || enc.status !== 'running') return undefined
  return enc.combatants.find((c): c is Combatant & { token: CombatToken } => c.kind === 'pc' && c.refId === characterId && !!c.token)
}

/** A token move: the character has a visible token in the running fight and, if moves wait for turns, it is their turn. */
export function checkMove(enc: EncounterRecord | undefined, characterId: string, moveOnTurn: boolean): ActionCheck {
  const c = playerCombatant(enc, characterId)
  if (!c || c.hidden || c.token.hidden) return no('Your token isn’t on the battle map.')
  if (c.defeated) return no('Your character is out of the fight.')
  if (moveOnTurn && enc!.turnId !== c.id) return no('You can move your token on your turn.')
  return yes
}

export function findSpell(sc: Spellcasting, name: string): CharacterSpell | undefined {
  const n = name.trim().toLowerCase()
  return sc.spells.find((s) => s.name.trim().toLowerCase() === n)
}

/** Spending or getting back one slot: the new spellcasting, or why not. */
export function slotsAfter(sc: Spellcasting, level: number, pact: boolean, spend: boolean): Spellcasting | string {
  if (pact) {
    if (!sc.pact) return 'You have no pact slots.'
    const used = sc.pact.used + (spend ? 1 : -1)
    if (used < 0) return 'Every pact slot is already there.'
    if (used > sc.pact.max) return 'No pact slot left.'
    return { ...sc, pact: { ...sc.pact, used } }
  }
  const i = level - 1
  const max = sc.slots[i] ?? 0
  if (max <= 0) return `You have no ${ordinal(level)}-level slots.`
  const used = (sc.used[i] ?? 0) + (spend ? 1 : -1)
  if (used < 0) return `Every ${ordinal(level)}-level slot is already there.`
  if (used > max) return `No ${ordinal(level)}-level slot left.`
  return { ...sc, used: sc.used.map((u, j) => (j === i ? used : u)) }
}

/** Casting one of the character's own spells with a slot of its level or higher (or none for cantrips and free casts). */
export function checkCast(sc: Spellcasting, name: string, slot: { level: number; pact: boolean } | null): { ok: true; spell: CharacterSpell } | { ok: false; reason: string } {
  const spell = findSpell(sc, name)
  if (!spell) return { ok: false, reason: `${name} isn’t on your spell list.` }
  if (slot) {
    if (spell.level === 0) return { ok: false, reason: `${spell.name} is a cantrip: it needs no slot.` }
    const level = slot.pact ? (sc.pact?.level ?? 0) : slot.level
    if (level < spell.level) return { ok: false, reason: `${spell.name} needs a slot of level ${spell.level} or higher.` }
    try {
      castSpell(sc, spell, slot.pact ? { level, pact: true } : slot, null)
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    }
  }
  return { ok: true, spell }
}

/** A condition on or off: the new list, or why not. */
export function conditionsAfter(conditions: readonly string[], name: string, on: boolean): string[] | string {
  const known = PLAYER_CONDITIONS.find((c) => c.toLowerCase() === name.toLowerCase())
  const has = conditions.find((c) => c.toLowerCase() === name.toLowerCase())
  if (on) {
    if (!known) return `${name} isn’t a condition you can set.`
    return has ? [...conditions] : [...conditions, known]
  }
  if (!has) return [...conditions]
  if (!known) return `Ask the DM to end ${has}.`
  return conditions.filter((c) => c !== has)
}

/** Character fields an action can change: kept before it applies, put back by undo. */
export const UNDO_FIELDS = ['hpCurrent', 'hpTemp', 'conditions', 'sheet', 'spellcasting', 'inspiration'] as const
export type UndoFields = Pick<CharacterRecord, (typeof UNDO_FIELDS)[number]>

export function undoFieldsOf(pc: CharacterRecord): UndoFields {
  return {
    hpCurrent: pc.hpCurrent,
    hpTemp: pc.hpTemp,
    conditions: [...pc.conditions],
    sheet: structuredClone(pc.sheet),
    spellcasting: structuredClone(pc.spellcasting),
    inspiration: pc.inspiration
  }
}

/** Only the fields the action changed (so undo leaves everything else as it is now). */
export function changedFields(before: UndoFields, after: UndoFields): Partial<UndoFields> {
  const out: Partial<UndoFields> = {}
  for (const k of UNDO_FIELDS) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) (out as Record<string, unknown>)[k] = before[k]
  return out
}
