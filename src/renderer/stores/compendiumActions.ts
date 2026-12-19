import { compendiumId, type SrdEdition, type SrdMagicItem, type SrdSpell } from '@shared/compendium'
import type { CharacterRecord, WikiPageRecord } from '@shared/domain'
import { markdownToDoc } from '@shared/markdown'
import type { AbilityKey } from '@shared/statblock'
import { castSpell, normalizeSpellcasting, type CharacterSpell, type Spellcasting } from '@shared/spellcasting'
import { COMPENDIUM_LINK_TOKEN, itemPageFields, itemPageMarkdown, itemValueGp, itemWeightLb } from '../lib/compendium'
import { concentrationDc } from '../lib/encounter'
import { conSaveAbility } from '../lib/speciesOverlays'
import { useLoot, useParty, useWiki } from './codexStores'
import { currentRules } from './houseRulesStore'
import { loreCast } from './loreStore'
import { currentOverlayView } from './overlayStore'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/** The active campaign's in-game minute (null when it has no time set). */
function gameNow(): number | null {
  const session = useWorld.getState().session
  return session?.campaigns.find((c) => c.id === session.activeCampaignId)?.gameTime ?? null
}

/** The active campaign's game rules (null on the World Hub). */
function activeRules() {
  const session = useWorld.getState().session
  return session?.campaigns.find((c) => c.id === session.activeCampaignId)?.rules ?? null
}

/** A spell from the compendium as an entry of a character's spell list (prepared: the DM adds what the character can cast). */
export function characterSpellFrom(edition: SrdEdition, spell: SrdSpell): CharacterSpell {
  return { ref: compendiumId('spell', edition, spell.slug), name: spell.name, level: spell.level, prepared: true, concentration: spell.concentration }
}

/** Adds a spell to a character's list (once per spell). Returns false when it was already there. */
export function addSpellToCharacter(pc: CharacterRecord, spell: CharacterSpell): boolean {
  if (blockedInPast()) return false
  const sc = pc.spellcasting
  const same = (s: CharacterSpell) => (spell.ref ? s.ref === spell.ref : !s.ref && s.name.toLowerCase() === spell.name.toLowerCase())
  if (sc.spells.some(same)) {
    useUi.getState().toast(`${pc.name} already has ${spell.name}`, 'info')
    return false
  }
  const spells = [...sc.spells, spell].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  useParty.getState().update(pc.id, { spellcasting: { ...sc, spells } }, true)
  useUi.getState().toast(`${spell.name} added to ${pc.name}'s spells`, 'success')
  return true
}

/** Saves a character's spellcasting right away (slots and concentration change mid-fight). */
export function setSpellcasting(pc: CharacterRecord, spellcasting: Spellcasting): void {
  useParty.getState().update(pc.id, { spellcasting: normalizeSpellcasting(spellcasting) }, true)
}

/** Casts one of a character's spells with a slot (null: cantrip, ritual or free cast). */
export function castCharacterSpell(pc: CharacterRecord, spell: CharacterSpell, slot: { level: number; pact: boolean } | null): void {
  if (blockedInPast()) return
  try {
    const now = gameNow()
    const { spellcasting, endedConcentration } = castSpell(pc.spellcasting, spell, slot, now)
    setSpellcasting(pc, spellcasting)
    const how = slot ? (slot.pact ? ` with a pact slot (level ${slot.level})` : ` at level ${slot.level}`) : ''
    const conc = spell.concentration ? (endedConcentration ? ` · ends concentration on ${endedConcentration}` : ' · concentrating') : ''
    useUi.getState().toast(`${pc.name} casts ${spell.name}${how}${conc}`, 'info')
    loreCast({ id: pc.id, name: pc.name }, spell)
  } catch (err) {
    useUi.getState().toast(err instanceof Error ? err.message : String(err), 'error')
  }
}

/** Ends a character's concentration (also from combat). */
export function endConcentration(pc: CharacterRecord): void {
  if (blockedInPast() || !pc.spellcasting.concentration) return
  setSpellcasting(pc, { ...pc.spellcasting, concentration: null })
}

/**
 * Toasts the CON save DC when a concentrating character takes damage. `ability` is the save's
 * ability when a species adjustment overlay replaces CON for concentration.
 */
export function concentrationCheck(name: string, concentratingOn: string | null, damage: number, ability: AbilityKey = 'con'): void {
  if (damage <= 0 || concentratingOn === null) return
  // 3.5e: a Concentration check against 10 + damage + the spell's level; 5e: a CON save.
  const check =
    activeRules() === '3.5e'
      ? `Concentration check DC ${10 + damage} + spell level`
      : `${ability.toUpperCase()} save DC ${concentrationDc(damage, currentRules().concentration)}${ability !== 'con' ? ' (species adjustment)' : ''}`
  useUi.getState().toast(`${name} took ${damage} damage while concentrating${concentratingOn ? ` on ${concentratingOn}` : ''}: ${check}`, 'info')
}

/**
 * Finds the world's magic item page for a compendium item (a page of type "item" with the same
 * title), or creates one from the SRD text, linked back to the compendium entry.
 */
export async function itemPageFor(edition: SrdEdition, item: SrdMagicItem): Promise<WikiPageRecord | null> {
  const wiki = useWiki.getState()
  const existing = wiki.items.find((p) => p.type === 'item' && p.title.trim().toLowerCase() === item.name.toLowerCase())
  if (existing) return existing
  const ref = compendiumId('item', edition, item.slug)
  const content = markdownToDoc(itemPageMarkdown(item, edition), (name) => (name === COMPENDIUM_LINK_TOKEN ? { kind: 'compendium', id: ref, label: item.name } : null))
  return wiki.create({ type: 'item', title: item.name, content, data: { fields: itemPageFields(item) }, tags: ['SRD'] })
}

/**
 * Puts a compendium magic item into the campaign's loot (party stash or a character), with its
 * suggested value and attunement, linked to the world's page for the item (created if needed).
 */
export async function addItemToLoot(edition: SrdEdition, item: SrdMagicItem, ownerId: string | null = null): Promise<boolean> {
  if (blockedInPast()) return false
  const page = await itemPageFor(edition, item)
  const row = await useLoot.getState().create({
    name: item.name,
    qty: 1,
    valueGp: itemValueGp(item),
    weightLb: itemWeightLb(item.weight),
    ownerId,
    requiresAttunement: !!item.attunement,
    wikiId: page?.id ?? null
  })
  if (!row) return false
  const owner = ownerId ? useParty.getState().items.find((p) => p.id === ownerId)?.name : null
  useUi.getState().toast(`${item.name} added to ${owner ? `${owner}'s items` : 'the party stash'}`, 'success')
  return true
}

/**
 * After a character's HP changed: damage while concentrating toasts the CON save DC, and
 * dropping to 0 HP (Incapacitated) ends concentration.
 */
export function applyDamageToConcentration(pc: CharacterRecord, next: { hpCurrent: number; hpTemp: number }, taken?: number): void {
  const c = pc.spellcasting.concentration
  if (!c) return
  // `taken`: the hit's damage when temp HP was lost too (critical shatter isn't damage).
  const damage = taken ?? pc.hpCurrent + pc.hpTemp - (next.hpCurrent + next.hpTemp)
  if (damage <= 0) return
  if (next.hpCurrent <= 0) {
    endConcentration(pc)
    useUi.getState().toast(`${pc.name} drops to 0 HP: concentration${c.name ? ` on ${c.name}` : ''} ends`, 'info')
    return
  }
  concentrationCheck(pc.name, c.name, damage, conSaveAbility(currentOverlayView(pc.overlay, { abilities: pc.abilities, level: pc.level }), true))
}
