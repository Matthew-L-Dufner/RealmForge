import type { CharacterRecord } from '@shared/domain'
import type { DeathSaves } from '@shared/pcSheet'
import { roll } from '../lib/diceEngine'
import { pcHpPatch, rollDeathSave } from '../lib/houseRules'
import { useParty } from './codexStores'
import { applyDamageToConcentration } from './compendiumActions'
import { logToLiveSession } from './sessionLogStore'
import { useUi } from './uiStore'

const latest = (pc: CharacterRecord) => useParty.getState().items.find((p) => p.id === pc.id) ?? pc

/** HP change on a PC: death saves, Unconscious and concentration follow. */
export function applyPcHp(pc: CharacterRecord, next: { hpCurrent: number; hpTemp: number }, crit = false): void {
  const cur = latest(pc)
  useParty.getState().update(cur.id, pcHpPatch(cur, next, crit), true)
  applyDamageToConcentration(cur, next)
}

export function setDeathSaves(pc: CharacterRecord, deathSaves: DeathSaves): void {
  const cur = latest(pc)
  useParty.getState().update(cur.id, { sheet: { ...cur.sheet, deathSaves } }, true)
}

/** Rolls a death save for a PC at 0 HP and applies it (a natural 20 brings them back with 1 HP). */
export function rollPcDeathSave(pc: CharacterRecord): void {
  const cur = latest(pc)
  const natural = roll('1d20').total
  const r = rollDeathSave(cur.sheet.deathSaves, natural)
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
