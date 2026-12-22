import type { CharacterRecord, LootItemRecord } from '@shared/domain'
import type { DeathSaves } from '@shared/pcSheet'
import { roll } from '../lib/diceEngine'
import { applyHpChange, type HpNext } from '../lib/dnd'
import { critHealText, critHealThreshold, pcHpPatch, rollCritHeal, rollDeathSave } from '../lib/houseRules'
import { potionHealing, type HealingPotion, type PotionUse } from '../lib/variantRules'
import { useLoot, useParty } from './codexStores'
import { currentRules } from './houseRulesStore'
import { applyDamageToConcentration } from './compendiumActions'
import { logToLiveSession } from './sessionLogStore'
import { useUi } from './uiStore'

const latest = (pc: CharacterRecord) => useParty.getState().items.find((p) => p.id === pc.id) ?? pc

/**
 * HP change on a PC: death saves, Unconscious and concentration follow. `taken` is the hit's
 * damage when it differs from the HP lost (temp HP shattered by a critical hit).
 */
export function applyPcHp(pc: CharacterRecord, next: HpNext, crit = false, taken?: number): void {
  const cur = latest(pc)
  useParty.getState().update(cur.id, pcHpPatch(cur, next, crit), true)
  applyDamageToConcentration(cur, next, taken)
}

export function setDeathSaves(pc: CharacterRecord, deathSaves: DeathSaves): void {
  const cur = latest(pc)
  useParty.getState().update(cur.id, { sheet: { ...cur.sheet, deathSaves } }, true)
}

/** Rolls a death save for a PC at 0 HP and applies it (a natural 20 brings them back with 1 HP). Returns what happened. */
export function rollPcDeathSave(pc: CharacterRecord): string {
  const cur = latest(pc)
  const natural = roll('1d20').total
  const r = rollDeathSave(cur.sheet.deathSaves, natural, currentRules().deathSaves?.dc ?? 10)
  const update = useParty.getState().update
  if (r.result === 'conscious') {
    update(cur.id, { ...pcHpPatch(cur, { hpCurrent: r.regain, hpTemp: cur.hpTemp }), sheet: { ...cur.sheet, deathSaves: r.saves } }, true)
  } else update(cur.id, { sheet: { ...cur.sheet, deathSaves: r.saves } }, true)
  const text =
    r.result === 'conscious'
      ? `${cur.name} rolls a natural 20 on a death save and is back up with ${r.regain} HP`
      : r.result === 'dead'
        ? `${cur.name} fails a third death save (${natural}) and dies`
        : r.result === 'stable'
          ? `${cur.name} succeeds on a third death save (${natural}) and is stable`
          : `${cur.name} ${r.outcome === 'nat1' ? 'rolls a natural 1: two failed death saves' : r.outcome === 'success' ? `succeeds on a death save (${natural})` : `fails a death save (${natural})`}`
  useUi.getState().toast(text, r.result === 'dead' || r.outcome === 'nat1' || r.outcome === 'failure' ? 'error' : 'success')
  logToLiveSession('combat', text)
  return text
}

/** The downed house rule: stabilize, or give an ally Heroic Inspiration (instead of a death save). */
export function takeDownedOption(pc: CharacterRecord, option: 'stabilize' | 'inspire', allyId?: string): void {
  const cur = latest(pc)
  const ds = cur.sheet.deathSaves
  const party = useParty.getState()
  if (option === 'stabilize') {
    party.update(cur.id, { sheet: { ...cur.sheet, deathSaves: { ...ds, stable: true, optionUsed: true } } }, true)
    const text = `${cur.name} stabilizes while downed`
    useUi.getState().toast(text, 'success')
    logToLiveSession('combat', text)
    return
  }
  const ally = party.items.find((p) => p.id === allyId)
  if (!ally) return
  party.update(ally.id, { inspiration: true }, true)
  party.update(cur.id, { sheet: { ...cur.sheet, deathSaves: { ...ds, optionUsed: true } } }, true)
  const text = `${cur.name}, downed, gives ${ally.name} Heroic Inspiration`
  useUi.getState().toast(text, 'success')
  logToLiveSession('combat', text)
}

/**
 * A PC drinks a potion of healing: heals the roll (or the maximum, by the potions rule) and,
 * when it came from loot, uses one up. Death saves and Unconscious follow the HP change.
 */
export function drinkPotion(pc: CharacterRecord, potion: HealingPotion, use: PotionUse, item?: LootItemRecord): number {
  const cur = latest(pc)
  const rules = currentRules()
  const rolled = potionHealing(potion, use.max)
  // Critical healing: the drinker's own check (their threat range), unless the rule leaves potions out.
  const check = rules.critHealing?.potions && cur.hpCurrent < cur.hpMax ? rollCritHeal({ base: rolled, rule: rules.critHealing, threshold: critHealThreshold(cur, rules) }) : null
  const amount = check ? check.total : rolled
  applyPcHp(cur, applyHpChange(cur, { kind: 'heal', amount }))
  if (item) {
    const loot = useLoot.getState()
    const now = loot.items.find((l) => l.id === item.id)
    if (now && now.qty > 1) loot.update(now.id, { qty: now.qty - 1 }, true)
    else if (now) void loot.remove(now.id)
  }
  const text = `${check?.crit ? 'Critical heal! ' : ''}${cur.name} drinks a ${potion.name} (${use.label.toLowerCase()}): +${amount} HP${check ? ` (${critHealText(check)})` : ''}`
  useUi.getState().toast(text, 'success')
  logToLiveSession('combat', text)
  return amount
}
