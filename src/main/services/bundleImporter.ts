import { randomUUID } from 'node:crypto'
import { harptos, normalizeCalendar, minutesToDate, dateToDay, dateToMinutes, redateCalendar, type CalendarConfig } from '../../shared/calendar'
import { emptySpellcasting } from '../../shared/spellcasting'
import { emptySheet } from '../../shared/pcSheet'
import { rulesEdition, type Combatant, type EntityKind, type EntityRef, type MapMedia, type MapPatch, type MapRecord, type MarkerKind, type PinCategory, type PinPatch, type ReactionSourceKind, type VttData, type ZonePatch } from '../../shared/domain'
import {
  MAX_BUNDLE_IMAGE_BYTES,
  type BundleApplyResult,
  type BundleCharacter,
  type BundleCreature,
  type BundleEncounter,
  type BundleEvent,
  type BundleHandout,
  type BundlePicture,
  type BundleHistoryEntry,
  type BundleMap,
  type BundleMarkerDate,
  type BundlePinVersion,
  type BundleZoneVersion,
  type ImportBundle,
  nameVariants
} from '../../shared/importBundle'
import { markdownToDoc, type LinkResolver } from '../../shared/markdown'
import { layerAfter } from '../../shared/mapLayers'
import { buildingIdOf } from '../../shared/floors'
import { hasWalls, scaleVtt } from '../../shared/walls'
import { compareMarkerDates, formatMarkerDate, splitWindow, windowOf, type MarkerDate } from '../../shared/markerVersions'
import type { StatBlock } from '../../shared/statblock'
import { abilityMod, levelFromClasses } from '../../renderer/lib/dnd'
import { blankCombatant, combatantFromStats, copyNames } from '../../renderer/lib/encounter'
import type { WorldDb } from '../db/client'
import * as repo from '../db/repo'
import { deleteAssetFile, importAssetFile, writeAssetBuffer } from './assetStore'
import { readImageInfo } from './imageInfo'
import { readMapVideo } from './mapImporter'
import { gifFrameCount } from './videoInfo'
import { videoStage, type VideoStage } from './videoStage'

export type { BundleApplyResult }

/** Pins of these categories default to the shared world layer; the rest belong to the campaign. */
const WORLD_PIN_CATEGORIES: PinCategory[] = ['location', 'shop', 'npc']

/** A map image carried inside the bundle (files named by a bundle are read into one of these when it is opened). */
type EmbeddedMapImage = { svg: string } | { dataUrl: string }

/** Turns an embedded map image into file bytes. Throws with a user-facing message. */
export function decodeMapImage(image: EmbeddedMapImage): { data: Buffer; ext: string; width: number; height: number; animated: boolean } {
  let data: Buffer
  if ('svg' in image) {
    // Map images are only ever shown through <img>/canvas, where scripts never run; strip them anyway.
    const svg = image.svg
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .trim()
    data = Buffer.from(svg, 'utf8')
  } else {
    const b64 = image.dataUrl.slice(image.dataUrl.indexOf(',') + 1)
    if (b64.length > (MAX_BUNDLE_IMAGE_BYTES * 4) / 3 + 4) throw new Error('the image is larger than 40 MB')
    data = Buffer.from(b64, 'base64')
  }
  if (data.length > MAX_BUNDLE_IMAGE_BYTES) throw new Error('the image is larger than 40 MB')
  const info = readImageInfo(data)
  if (!info) throw new Error('the image could not be read')
  // Phase 25: an animated GIF moves on the map.
  return { data, ext: info.format, width: info.width, height: info.height, animated: info.format === 'gif' && gifFrameCount(data, 2) > 1 }
}

/** Decodes a portrait or handout image data URL (PNG/JPEG/WebP/GIF; never SVG). Throws with a user-facing message. */
export function decodePicture(image: BundlePicture): { data: Buffer; ext: string } {
  // Files are read into data URLs when the bundle is opened; one that wasn't has nothing to import.
  if (!('dataUrl' in image)) throw new Error(`the image file "${image.file}" was not read`)
  const b64 = image.dataUrl.slice(image.dataUrl.indexOf(',') + 1)
  if (b64.length > (MAX_BUNDLE_IMAGE_BYTES * 4) / 3 + 4) throw new Error('the image is larger than 40 MB')
  const data = Buffer.from(b64, 'base64')
  const info = readImageInfo(data)
  if (!info || info.format === 'svg') throw new Error('the image is not a PNG, JPEG, WebP or GIF file')
  return { data, ext: info.format }
}

/** Month index for a month name (unambiguous prefix) or 1-based number; null if not found. */
export function resolveMonth(cal: CalendarConfig, month: string): number | null {
  const m = month.trim().toLowerCase()
  if (/^\d{1,2}$/.test(m)) {
    const n = Number(m) - 1
    return n >= 0 && n < cal.months.length ? n : null
  }
  const exact = cal.months.findIndex((x) => x.name.toLowerCase() === m)
  if (exact >= 0) return exact
  const starts = cal.months.map((x, i) => [x.name.toLowerCase(), i] as const).filter(([name]) => name.startsWith(m) || m.startsWith(name.split(/[\s,(]/)[0]!))
  return starts.length === 1 ? starts[0]![1] : null
}

/** Absolute day of a bundle event in the campaign's calendar, or an error message. */
export function eventDay(cal: CalendarConfig, currentYear: number, ev: BundleEvent): number | string {
  const monthIndex = resolveMonth(cal, ev.month)
  if (monthIndex === null) return `month "${ev.month}" is not in the ${cal.name} calendar`
  const year = ev.year ?? currentYear
  const days = cal.months[monthIndex]!.days + (cal.months[monthIndex]!.leapDays ?? 0)
  if (ev.day > Math.max(1, days)) return `${cal.months[monthIndex]!.name} has only ${days} day${days === 1 ? '' : 's'}`
  return dateToDay(cal, year, monthIndex, ev.day)
}

/**
 * The calendar a bundle gives the campaign: today (the campaign's clock) is renamed to the
 * bundle's "today" without moving time; a campaign whose clock never started starts on it.
 */
export function importedCalendar(imported: NonNullable<ImportBundle['calendar']>, gameTime: number | null): CalendarConfig {
  const cal = normalizeCalendar({ ...imported.calendar, dayOffset: 0 })
  const t = imported.today
  if (!t) return cal
  if (gameTime === null) return { ...cal, start: dateToMinutes(cal, t.year, t.monthIndex, t.day, t.minuteOfDay ?? 8 * 60) }
  return redateCalendar(cal, gameTime, t.year, t.monthIndex, t.day)
}

/** Builds a character row from a bundle entry, filling derived numbers (level, initiative, passives). */
export function characterInput(c: BundleCharacter) {
  const mod = (k: keyof BundleCharacter['abilities']) => abilityMod(c.abilities[k])
  const level = c.level ?? levelFromClasses(c.classes) ?? 1
  return {
    name: c.name,
    player: c.player,
    species: c.species,
    classes: c.classes,
    level,
    ac: c.ac,
    hpMax: c.hpMax,
    hpCurrent: c.hpMax,
    speed: c.speed,
    initiativeBonus: c.initiativeBonus ?? mod('dex'),
    passivePerception: c.passivePerception ?? 10 + mod('wis'),
    passiveInsight: c.passiveInsight ?? 10 + mod('wis'),
    passiveInvestigation: c.passiveInvestigation ?? 10 + mod('int'),
    spellSaveDc: c.spellSaveDc,
    senses: c.senses,
    abilities: c.abilities,
    xp: c.xp,
    coins: c.coins,
    // Slots are added from the classes by createCharacter.
    spellcasting: {
      ...emptySpellcasting(),
      spells: c.spells.map((s) => ({ ref: s.ref, name: s.name, level: s.level ?? 1, prepared: s.prepared || s.level === 0, concentration: s.concentration ?? false }))
    },
    overlay: c.overlay ?? null,
    ...(c.professions?.length ? { sheet: { ...emptySheet(), professions: c.professions } } : {})
  }
}

const hasTime = (o: { from?: unknown; until?: unknown; era?: unknown; versions?: unknown[] }) => !!(o.from || o.until || o.era || o.versions?.length)

/** A bundle date in the world calendar; a month it doesn't have (or a day past the month's end) is dropped with a warning. */
export function bundleDateIn(cal: CalendarConfig, d: BundleMarkerDate, warnings: string[], label: string): MarkerDate {
  if (!d.month) return { year: d.year, month: null, day: null }
  const m = resolveMonth(cal, d.month)
  if (m === null) {
    warnings.push(`${label}: month "${d.month}" is not in the ${cal.name} calendar, so the date is the year ${d.year}.`)
    return { year: d.year, month: null, day: null }
  }
  const month = cal.months[m]!
  const days = Math.max(1, month.days + (month.leapDays ?? 0))
  if (d.day !== null && d.day > days) warnings.push(`${label}: ${month.name} has only ${days} day${days === 1 ? '' : 's'}, so the date is the whole month.`)
  return { year: d.year, month: m, day: d.day !== null && d.day <= days ? d.day : null }
}

/**
 * Gives a world pin or zone its dates or era and its later versions, in date order: each version starts at its
 * date (the one before ends there) with the fields it names; `removed` ends the item then, and a later version
 * after it starts it again. Versions outside the item's time are skipped with a warning.
 */
function applyMarkerTime<V extends BundlePinVersion | BundleZoneVersion>(
  db: WorldDb,
  kind: MarkerKind,
  id: string,
  src: { from?: BundleMarkerDate | null; until?: BundleMarkerDate | null; era?: string | null; versions?: V[] },
  label: string,
  ctx: { cal: CalendarConfig; eras: Map<string, string>; warnings: string[] },
  patchOf: (v: V) => PinPatch | ZonePatch
): void {
  const update = (rowId: string, patch: PinPatch | ZonePatch) =>
    kind === 'pin' ? repo.updatePin(db, rowId, patch as PinPatch) : repo.updateZone(db, rowId, patch as ZonePatch)
  const at = (d: BundleMarkerDate) => bundleDateIn(ctx.cal, d, ctx.warnings, label)
  const fmt = (d: MarkerDate) => formatMarkerDate(d, ctx.cal)
  const window: { validFrom?: MarkerDate; validUntil?: MarkerDate; eraId?: string } = {}
  if (src.era) {
    const eraId = ctx.eras.get(src.era.trim().toLowerCase())
    if (eraId) window.eraId = eraId
    else ctx.warnings.push(`${label}: the era "${src.era}" was not found${src.from || src.until ? ', so its dates are used' : ''}.`)
  }
  if (!window.eraId) {
    if (src.from) window.validFrom = at(src.from)
    if (src.until) window.validUntil = at(src.until)
    if (window.validFrom && window.validUntil && compareMarkerDates(window.validFrom, window.validUntil) >= 0) {
      ctx.warnings.push(`${label}: it ends (${fmt(window.validUntil)}) before it starts (${fmt(window.validFrom)}), so it has no end.`)
      delete window.validUntil
    }
  }
  if (Object.keys(window).length) update(id, window)

  let current = repo.getMarker(db, kind, id)!
  const versions = (src.versions ?? []).map((v) => ({ v, d: at(v.from) })).sort((a, b) => compareMarkerDates(a.d, b.d))
  for (const { v, d } of versions) {
    const eras = repo.eraSpans(db)
    const split = splitWindow(current, d, eras)
    if (v.removed) {
      if (split) update(current.id, split.before)
      else ctx.warnings.push(`${label}: "removed" from ${fmt(d)} is outside its time, so it was left out.`)
      current = repo.getMarker(db, kind, current.id)!
      continue
    }
    const ended = windowOf(current, eras).until
    let next
    if (split) next = repo.addMarkerVersion(db, kind, current.id, d).after
    else if (ended && compareMarkerDates(d, ended) >= 0) next = repo.appendMarkerVersion(db, kind, current.id, d)
    else {
      ctx.warnings.push(`${label}: the version from ${fmt(d)} starts before the one it follows, so it was left out.`)
      continue
    }
    const patch = patchOf(v)
    if (Object.keys(patch).length) update(next.id, patch)
    current = repo.getMarker(db, kind, next.id)!
  }
}

/**
 * Writes a (reviewed) bundle into the open world. All database rows are created in one
 * transaction: an error part-way leaves the world unchanged (and removes copied images).
 * Names in the bundle resolve to entities created here first, then to existing ones.
 */
export function applyBundle(db: WorldDb, worldDir: string, campaignId: string | null, bundle: ImportBundle, stage: VideoStage = videoStage): BundleApplyResult {
  const result: BundleApplyResult = {
    counts: { wiki: 0, creatures: 0, portraits: 0, quests: 0, tables: 0, maps: 0, mapUpdates: 0, floors: 0, pins: 0, zones: 0, characters: 0, encounters: 0, events: 0, handouts: 0, reactions: 0, houseRules: 0, overlays: 0, calendar: 0, history: 0 },
    created: [],
    warnings: []
  }

  // Images first: file writes can't be rolled back by SQLite, so they're tracked and removed on failure.
  const written: string[] = []
  const images = new Map<BundleMap, { path: string; width: number; height: number; media: MapMedia | null; vtt: { gridSize: number; data: VttData } | null }>()
  /** Maps whose embedded image failed: skipped, not turned into updates of a world map. */
  const badImages = new Set<BundleMap>()
  for (const m of bundle.maps) {
    // No image (or a file that was never read): the entry updates the world's map of that name.
    if (!m.image || 'file' in m.image) continue
    try {
      if ('video' in m.image) {
        // Phase 25: a map video the import read and checked: copied from disk now (checked again first).
        const staged = stage.get(m.image.video)
        if (!staged) throw new Error('its video was not found (read the folder or file again)')
        const video = readMapVideo(staged.file, staged.vtt)
        const path = importAssetFile(worldDir, staged.file, 'maps')
        written.push(path)
        images.set(m, { path, width: video.picture.width, height: video.picture.height, media: 'video', vtt: video.vtt ? { gridSize: video.vtt.gridSize, data: video.vtt.data } : null })
        continue
      }
      const img = decodeMapImage(m.image)
      const path = writeAssetBuffer(worldDir, img.data, 'maps', img.ext)
      written.push(path)
      images.set(m, { path, width: img.width, height: img.height, media: img.animated ? 'gif' : null, vtt: null })
    } catch (err) {
      result.warnings.push(`Map "${m.name}" was skipped: ${err instanceof Error ? err.message : String(err)}.`)
      badImages.add(m)
    }
  }
  const handoutImages = new Map<BundleHandout, string>()
  for (const h of bundle.handouts) {
    if (!h.image || (h.campaignOnly && !campaignId)) continue
    try {
      const img = decodePicture(h.image)
      const path = writeAssetBuffer(worldDir, img.data, 'handouts', img.ext)
      written.push(path)
      handoutImages.set(h, path)
    } catch (err) {
      result.warnings.push(`Handout "${h.title}": ${err instanceof Error ? err.message : String(err)}; imported without its image.`)
    }
  }
  /** Portraits go into tokens/, like a portrait chosen on an NPC's or character's page. */
  const portraits = new Map<BundleCreature | BundleCharacter, string>()
  for (const [who, label] of [
    ...bundle.creatures.map((c) => [c, `${c.kind === 'npc' ? 'NPC' : 'Monster'} "${c.name}"`] as const),
    ...(campaignId ? bundle.characters.map((c) => [c, `Player character "${c.name}"`] as const) : [])
  ]) {
    if (!who.portrait) continue
    try {
      const img = decodePicture(who.portrait)
      const path = writeAssetBuffer(worldDir, img.data, 'tokens', img.ext)
      written.push(path)
      portraits.set(who, path)
    } catch (err) {
      result.warnings.push(`${label}: ${err instanceof Error ? err.message : String(err)}; imported without its portrait.`)
    }
  }
  /** Portrait files written but not used (the world's entry already had one): removed once the import is saved. */
  const unused: string[] = []

  try {
    db.transaction(() => {
      /* ---- name index: existing entities first, then this bundle's (which win) ---- */
      const index = new Map<string, EntityRef & { label: string }>()
      const key = (s: string) => s.trim().toLowerCase()
      const add = (kind: EntityKind, id: string, label: string) => index.set(key(label), { kind, id, label })
      for (const w of repo.listWikiPages(db)) add('wiki', w.id, w.title)
      for (const c of repo.listCreatures(db)) add('creature', c.id, c.name)
      for (const t of repo.listRandomTables(db)) add('table', t.id, t.name)
      for (const m of repo.listMaps(db)) add('map', m.id, m.name)
      if (campaignId) {
        for (const q of repo.listQuests(db, campaignId)) add('quest', q.id, q.title)
        for (const c of repo.listCharacters(db, campaignId)) add('character', c.id, c.name)
        for (const e of repo.listEncounters(db, campaignId)) add('encounter', e.id, e.name)
      }
      const resolve: LinkResolver = (name) => index.get(key(name)) ?? null
      const find = (name: string | null, kind?: EntityKind) => {
        if (!name) return null
        const ref = index.get(key(name))
        return ref && (!kind || ref.kind === kind) ? ref : null
      }

      /* ---- species adjustment overlays first, so NPCs and characters can use them ---- */
      for (const o of bundle.overlays) {
        const { replaced } = repo.saveSpeciesOverlay(db, o)
        if (replaced) result.warnings.push(`The overlay “${o.name}” (${o.id}) replaced the world's overlay with the same id; characters using it keep their state.`)
        result.counts.overlays++
      }
      const overlayKeys = new Set(repo.listSpeciesOverlays(db).map((o) => o.key))
      const checkOverlay = (who: string, state: { overlayId: string } | null | undefined) => {
        if (state && !overlayKeys.has(state.overlayId))
          result.warnings.push(`${who} uses the overlay “${state.overlayId}”, which isn't in this world yet: import its pack and it applies.`)
      }

      /* ---- pass 1: create everything (text without links) ---- */
      const wiki = bundle.wiki.map((w) => {
        const page = repo.createWikiPage(db, {
          type: w.type,
          title: w.title,
          tags: w.tags,
          data: {
            fields: w.fields,
            ...(w.type === 'shop' && w.inventory.length ? { inventory: w.inventory.map((i) => ({ id: randomUUID(), ...i })) } : {})
          }
        })
        add('wiki', page.id, page.title)
        result.counts.wiki++
        return page
      })
      /** A portrait-only entry: the portrait goes onto the world's NPC or the campaign's character of that name, if it has none. */
      const givePortrait = (kind: 'creature' | 'character', target: { id: string; portraitPath: string | null } | undefined, who: BundleCreature | BundleCharacter, label: string) => {
        const path = portraits.get(who)
        if (!path) return
        if (!target || target.portraitPath) {
          result.warnings.push(
            target
              ? `${label} already has a portrait, so it was kept; change it on its page.`
              : `${label} is not in the ${kind === 'creature' ? 'world' : 'campaign'}, so its portrait was not used.`
          )
          unused.push(path)
          return
        }
        if (kind === 'creature') repo.updateCreature(db, target.id, { portraitPath: path })
        else repo.updateCharacter(db, target.id, { portraitPath: path })
        result.counts.portraits++
      }
      const worldCreatures = new Map<string, { id: string; portraitPath: string | null }>()
      for (const c of repo.listCreatures(db)) if (!worldCreatures.has(key(c.name))) worldCreatures.set(key(c.name), c)
      for (const c of bundle.creatures)
        if (c.portraitOnly) givePortrait('creature', worldCreatures.get(key(c.name)), c, `${c.kind === 'npc' ? 'NPC' : 'Monster'} "${c.name}"`)
      /** New NPCs and monsters (pass 2 matches them by position). */
      const newCreatures = bundle.creatures.filter((c) => !c.portraitOnly)
      const creatures = newCreatures.map((c) => {
        checkOverlay(c.name, c.overlay)
        const rec = repo.createCreature(db, {
          kind: c.kind,
          name: c.name,
          stats: c.stats,
          roleplay: c.roleplay,
          tags: c.tags,
          source: 'Imported',
          overlay: c.overlay ?? null,
          portraitPath: portraits.get(c) ?? null
        })
        add('creature', rec.id, rec.name)
        result.counts.creatures++
        return rec
      })
      const tables = bundle.tables.map((t) => {
        const rec = repo.createRandomTable(db, {
          name: t.name,
          dice: t.dice,
          folder: t.folder,
          description: t.description,
          entries: t.entries.map((e) => ({ id: randomUUID(), ...e }))
        })
        add('table', rec.id, rec.name)
        result.counts.tables++
        return rec
      })
      const quests = campaignId
        ? bundle.quests.map((q) => {
            const rec = repo.createQuest(db, campaignId, {
              title: q.title,
              status: q.status,
              summary: q.summary,
              rewards: q.rewards,
              xp: q.xp,
              playerVisible: q.playerVisible,
              stages: q.stages.map((s) => ({ id: randomUUID(), text: s.text, done: false, hidden: s.hidden }))
            })
            add('quest', rec.id, rec.title)
            result.counts.quests++
            return rec
          })
        : []
      if (!campaignId && bundle.quests.length) result.warnings.push('Quests were skipped: open a campaign to import quests.')
      const campaign = campaignId ? repo.getCampaign(db, campaignId) : undefined
      const partyByName = new Map<string, { id: string; portraitPath: string | null }>()
      if (campaignId) {
        for (const c of repo.listCharacters(db, campaignId)) if (!partyByName.has(key(c.name))) partyByName.set(key(c.name), c)
        for (const c of bundle.characters) if (c.portraitOnly) givePortrait('character', partyByName.get(key(c.name)), c, `Player character "${c.name}"`)
      }
      /** New player characters (pass 2 matches them by position). */
      const newCharacters = bundle.characters.filter((c) => !c.portraitOnly)
      const characters = campaignId
        ? newCharacters.map((c) => {
            checkOverlay(c.name, c.overlay)
            const rec = repo.createCharacter(db, campaignId, { ...characterInput(c), portraitPath: portraits.get(c) ?? null })
            add('character', rec.id, rec.name)
            result.counts.characters++
            return rec
          })
        : []
      if (!campaignId && bundle.characters.length) result.warnings.push('Player characters were skipped: open a campaign to import them.')
      const encounters = campaignId
        ? bundle.encounters.map((e) => {
            const rec = repo.createEncounter(db, campaignId, { name: e.name, rules: rulesEdition(campaign?.rules) })
            add('encounter', rec.id, rec.name)
            result.counts.encounters++
            return rec
          })
        : []
      if (!campaignId && bundle.encounters.length) result.warnings.push('Encounters were skipped: open a campaign to import them.')
      // The calendar first, so the bundle's events are dated in it. It is the world's unless the
      // bundle says it is only the open campaign's; the open campaign's today is renamed to its today.
      let campaignCalendar = campaign?.calendar ?? null
      const worldCalendar = () => normalizeCalendar(repo.getWorldRow(db)?.calendar ?? null)
      /** The world's eras by name (after this bundle's history is written). */
      const eraNames = () => new Map(repo.listHistory(db).filter((e) => e.kind === 'era').map((e) => [key(e.title), e.id]))
      const calendarScope = bundle.calendar?.scope ?? 'world'
      if (bundle.calendar && calendarScope === 'campaign' && !campaign) result.warnings.push('The calendar was skipped: it is for a campaign, so open one first.')
      else if (bundle.calendar) {
        const next = importedCalendar(bundle.calendar, campaign?.gameTime ?? null)
        if (campaignId && campaign) {
          const others = repo.listCampaigns(db).filter((c) => c.id !== campaignId && !c.ownCalendar).length
          const updated = repo.updateCampaign(db, campaignId, { ownCalendar: calendarScope === 'campaign', calendar: next })
          campaignCalendar = updated.calendar
          result.calendar = updated.calendar
          if (calendarScope === 'world' && others) result.warnings.push(`The world calendar changed: ${others} other campaign${others === 1 ? '' : 's'} on it now read${others === 1 ? 's' : ''} its dates in ${next.name}.`)
        } else repo.updateWorldRow(db, { calendar: next })
        if (calendarScope === 'world') result.worldCalendar = worldCalendar()
        result.counts.calendar = 1
      }
      // A world calendar's yearly events are the world's holidays.
      const holidays = calendarScope === 'world' && bundle.calendar ? bundle.events.filter((ev) => ev.yearly) : []
      const history = [
        ...holidays.map((ev): BundleHistoryEntry => ({ title: ev.title, kind: 'holiday', precision: 'day', year: null, month: ev.month, day: ev.day, endYear: null, era: '', content: ev.notes })),
        ...bundle.history
      ]
      const events = bundle.events.filter((ev) => !holidays.includes(ev))
      if (campaignId && campaign) {
        const cal = normalizeCalendar(campaignCalendar ?? harptos())
        const year = minutesToDate(cal, campaign.gameTime ?? cal.start).year
        for (const ev of events) {
          const day = eventDay(cal, year, ev)
          if (typeof day === 'string') {
            result.warnings.push(`Calendar event "${ev.title}" was skipped: ${day}.`)
            continue
          }
          repo.createCalendarEvent(db, campaignId, { title: ev.title, day, yearly: ev.yearly, notes: ev.notes })
          result.counts.events++
        }
      } else if (events.length) result.warnings.push('Calendar events were skipped: open a campaign to import them.')

      /* ---- World History: eras first (events name them), dated in the world calendar ---- */
      const historyRecs: { src: BundleHistoryEntry; id: string }[] = []
      if (history.length) {
        const cal = worldCalendar()
        const existing = repo.listHistory(db)
        const eras = new Map(existing.filter((e) => e.kind === 'era').map((e) => [key(e.title), e.id]))
        const seen = new Set(existing.map((e) => `${e.kind}|${key(e.title)}|${e.year ?? ''}`))
        const ordered = [...history.filter((h) => h.kind === 'era'), ...history.filter((h) => h.kind !== 'era')]
        for (const h of ordered) {
          if (seen.has(`${h.kind}|${key(h.title)}|${h.year ?? ''}`)) {
            result.warnings.push(`World History already has "${h.title}"; it was not added again.`)
            continue
          }
          let month: number | null = null
          if (h.month && (h.kind === 'holiday' || h.precision === 'day' || h.precision === 'month')) {
            month = resolveMonth(cal, h.month)
            if (month === null) {
              if (h.kind === 'holiday') {
                result.warnings.push(`Holiday "${h.title}" was skipped: month "${h.month}" is not in the ${cal.name} calendar.`)
                continue
              }
              result.warnings.push(`"${h.title}": month "${h.month}" is not in the ${cal.name} calendar, so it is dated to the year.`)
            }
          }
          const eraId = h.era ? (eras.get(key(h.era)) ?? null) : null
          if (h.era && !eraId && h.precision === 'era') result.warnings.push(`"${h.title}": the era "${h.era}" was not found.`)
          const rec = repo.createHistoryEvent(db, {
            title: h.title,
            kind: h.kind,
            precision: h.precision === 'era' && !eraId ? 'era' : month === null && (h.precision === 'day' || h.precision === 'month') ? 'year' : h.precision,
            year: h.year,
            month,
            day: h.day,
            endYear: h.endYear,
            eraId
          })
          seen.add(`${h.kind}|${key(h.title)}|${h.year ?? ''}`)
          if (rec.kind === 'era') eras.set(key(rec.title), rec.id)
          add('history', rec.id, rec.title)
          historyRecs.push({ src: h, id: rec.id })
          result.counts.history++
        }
      }
      for (const h of bundle.handouts) {
        if (h.campaignOnly && !campaignId) {
          result.warnings.push(`Handout "${h.title}" was skipped: it belongs to a campaign, so open one first.`)
          continue
        }
        const imagePath = handoutImages.get(h) ?? null
        repo.createHandout(db, {
          title: h.title,
          kind: imagePath ? 'image' : 'text',
          text: h.text,
          notes: h.notes,
          campaignId: h.campaignOnly ? campaignId : null,
          imagePath
        })
        result.counts.handouts++
      }
      // The world's maps by name (before this bundle's), for entries that update one and for parents.
      const worldMaps = new Map<string, MapRecord>()
      for (const rec of repo.listMaps(db)) if (!worldMaps.has(key(rec.name))) worldMaps.set(key(rec.name), rec)
      const maps: { src: BundleMap; rec: MapRecord; update: boolean }[] = []
      for (const m of bundle.maps) {
        if (badImages.has(m)) continue
        const img = images.get(m)
        if (!img) {
          const existing = worldMaps.get(key(m.name))
          if (!existing) {
            result.warnings.push(`Map "${m.name}" was skipped: it has no image, and the world has no map of that name to update.`)
            continue
          }
          maps.push({ src: m, rec: existing, update: true })
          result.counts.mapUpdates++
          continue
        }
        // Phase 26: walls and grid drawn for another tool's scene size are fitted to the picture.
        const fit = m.sceneSize ? img.width / m.sceneSize.width : 1
        const walls = m.walls ? scaleVtt(m.walls, fit) : null
        const rec = repo.insertMap(db, {
          name: m.name,
          parentMapId: null,
          layer: m.layer ?? null,
          ...(m.layerZoom ? { layerZoom: m.layerZoom } : {}),
          kind: img.vtt || walls ? 'vtt' : 'image',
          imagePath: img.path,
          media: img.media,
          width: img.width,
          height: img.height,
          gridType: m.grid?.type ?? 'square',
          // A video's VTT export gives the grid, unless the bundle sets one.
          gridVisible: m.grid?.visible ?? !!img.vtt,
          gridSize: m.grid ? m.grid.size * fit : (img.vtt?.gridSize ?? 70),
          gridOffsetX: (m.grid?.offsetX ?? 0) * fit,
          gridOffsetY: (m.grid?.offsetY ?? 0) * fit,
          gridColor: '#ffffff',
          gridOpacity: 0.25,
          distancePerCell: m.grid?.distancePerCell ?? 5,
          distanceUnit: m.grid?.unit ?? 'ft',
          vtt: walls ?? img.vtt?.data ?? null,
          lighting: m.lighting ?? null,
          wallsBlockSight: m.wallsBlockSight ?? true
        })
        add('map', rec.id, rec.name)
        result.counts.maps++
        maps.push({ src: m, rec, update: false })
      }
      /** A map by name: this bundle's first, then the world's (even when a page of that name hides it in the index). */
      const mapNamed = (name: string | null) => (name ? (find(name, 'map')?.id ?? worldMaps.get(key(name))?.id ?? null) : null)

      /* ---- pass 2: text with [[links]], parents, givers, pins and zones ---- */
      bundle.wiki.forEach((w, i) => {
        const page = wiki[i]!
        const parent = find(w.parent, 'wiki')
        if (w.parent && !parent) result.warnings.push(`"${w.title}": parent page "${w.parent}" was not found.`)
        repo.updateWikiPage(db, page.id, {
          content: markdownToDoc(w.content, resolve),
          parentId: parent && parent.id !== page.id ? parent.id : null
        })
      })
      newCreatures.forEach((c, i) => {
        if (c.notes) repo.updateCreature(db, creatures[i]!.id, { notes: markdownToDoc(c.notes, resolve) })
      })
      for (const { src, id } of historyRecs) if (src.content) repo.updateHistoryEvent(db, id, { content: markdownToDoc(src.content, resolve) })
      quests.forEach((rec, i) => {
        const q = bundle.quests[i]!
        const giver = find(q.giver, 'creature')
        if (q.giver && !giver) result.warnings.push(`"${q.title}": quest giver "${q.giver}" was not found.`)
        repo.updateQuest(db, rec.id, { notes: markdownToDoc(q.notes, resolve), giverId: giver?.id ?? null })
      })
      characters.forEach((rec, i) => {
        const c = newCharacters[i]!
        if (c.notes) repo.updateCharacter(db, rec.id, { notes: markdownToDoc(c.notes, resolve) })
      })
      encounters.forEach((rec, i) => {
        const e = bundle.encounters[i]!
        // Groups named after NPCs & monsters (from this bundle or the world) use their stat blocks.
        const combatants = encounterCombatants(e, (name) => {
          for (const v of nameVariants(name)) {
            const ref = find(v, 'creature')
            const creature = ref ? repo.getCreature(db, ref.id) : undefined
            if (creature) return creature
          }
          return undefined
        })
        repo.updateEncounter(db, rec.id, { combatants, ...(e.notes ? { notes: markdownToDoc(e.notes, resolve) } : {}) })
      })
      for (const entry of maps) {
        const { src, update } = entry
        // An update reads the map fresh: an earlier entry of this bundle may have changed it.
        let rec = update ? (repo.getMap(db, entry.rec.id) ?? entry.rec) : entry.rec
        const parentId = mapNamed(src.parent)
        if (src.parent && !parentId) result.warnings.push(`Map "${src.name}": parent map "${src.parent}" was not found${update ? '' : '; it stays a top-level map'}.`)
        const patch: MapPatch = {}
        if (parentId && parentId !== rec.id && parentId !== rec.parentMapId) {
          patch.parentMapId = parentId
          // One layer closer in than the parent unless the bundle says (an update: repo.updateMap does it).
          const parentLayer = repo.getMap(db, parentId)?.layer
          if (!update && !src.layer && parentLayer) patch.layer = layerAfter(parentLayer)
        }
        if (update) {
          // Only what the entry gives changes; the image, name and anything left out stay as they are.
          if (src.layer) patch.layer = src.layer
          if (src.layerZoom) patch.layerZoom = src.layerZoom
          const fit = src.sceneSize ? rec.width / src.sceneSize.width : 1
          if (src.grid)
            Object.assign(patch, {
              gridType: src.grid.type,
              gridVisible: src.grid.visible,
              gridSize: src.grid.size * fit,
              ...(src.grid.offsetX !== undefined ? { gridOffsetX: src.grid.offsetX * fit, gridOffsetY: (src.grid.offsetY ?? 0) * fit } : {}),
              distancePerCell: src.grid.distancePerCell,
              distanceUnit: src.grid.unit
            })
          if (src.lighting !== undefined) patch.lighting = src.lighting
          if (src.wallsBlockSight !== undefined) patch.wallsBlockSight = src.wallsBlockSight
          // Phase 26: walls come in only where the map has none, so the DM's own drawing stays.
          if (src.walls) {
            if (hasWalls(rec.vtt)) result.warnings.push(`Map "${src.name}" keeps its own walls (the imported ones were left out).`)
            else rec = repo.setMapVtt(db, rec.id, { ...(rec.vtt ?? {}), ...scaleVtt(src.walls, fit), lights: [...(rec.vtt?.lights ?? []), ...scaleVtt(src.walls, fit).lights] })
          }
        }
        if (src.footprint) {
          if (patch.parentMapId ?? rec.parentMapId) patch.footprint = src.footprint
          else result.warnings.push(`Map "${src.name}": its footprint was skipped because it has no parent map.`)
        }
        if (Object.keys(patch).length) {
          try {
            rec = repo.updateMap(db, rec.id, patch)
          } catch (err) {
            result.warnings.push(`Map "${src.name}": ${err instanceof Error ? err.message : String(err)}; ${update ? 'it keeps its place' : 'it stays a top-level map'}.`)
            // An update still takes its layer, zoom and grid.
            const { parentMapId: _parent, footprint: _footprint, ...rest } = patch
            if (update && Object.keys(rest).length) rec = repo.updateMap(db, rec.id, rest)
          }
        }
        const clampX = (x: number) => Math.max(0, Math.min(rec.width, x))
        const clampY = (y: number) => Math.max(0, Math.min(rec.height, y))
        // On a map that is already there, markers with the same title stay where the DM put them.
        // Every version counts (a pin whose version isn't in effect today is still there).
        // Every version counts (a pin whose version isn't in effect today is still there); a series' first wins.
        const firstsBy = <T extends { baseId: string | null }>(rows: T[], name: (r: T) => string) => {
          const out = new Map<string, T>()
          for (const r of rows) if (!out.has(name(r)) || (out.get(name(r))!.baseId && !r.baseId)) out.set(name(r), r)
          return out
        }
        const pinRowsHere = update ? repo.pinRows(db, rec.id, campaignId) : []
        const pinsThere = firstsBy(pinRowsHere, (p) => key(p.title))
        // A marker on its own (no dates, no versions) that a bundle gives dates or versions to takes them.
        const plainWorld = (r: { id: string; campaignId: string | null; baseId: string | null; validFrom: unknown; validUntil: unknown; eraId: string | null }, rows: { baseId: string | null }[]) =>
          r.campaignId === null && !r.baseId && !r.validFrom && !r.validUntil && !r.eraId && !rows.some((x) => x.baseId === r.id)
        const timeCtx = { cal: worldCalendar(), eras: eraNames(), warnings: result.warnings }
        const pinPatch = (v: BundlePinVersion): PinPatch => {
          const out: PinPatch = {}
          if (v.x !== undefined) out.x = clampX(v.x)
          if (v.y !== undefined) out.y = clampY(v.y)
          if (v.title !== undefined && v.title) out.title = v.title
          if (v.category !== undefined) out.category = v.category
          if (v.description !== undefined) out.description = v.description
          if (v.playerVisible !== undefined) out.playerVisible = v.playerVisible
          if (v.layer !== undefined) out.layer = v.layer
          if (v.link !== undefined) {
            const t = find(v.link)
            if (v.link && !t) result.warnings.push(`A version of a pin on "${src.name}": "${v.link}" was not found.`)
            out.linkedMapId = t?.kind === 'map' && t.id !== rec.id ? t.id : null
            out.entityKind = t && t.kind !== 'map' ? t.kind : null
            out.entityId = t && t.kind !== 'map' ? t.id : null
          }
          return out
        }
        const zonePatch = (v: BundleZoneVersion): ZonePatch => {
          const out: ZonePatch = {}
          if (v.name !== undefined && v.name) out.name = v.name
          if (v.points !== undefined) out.points = v.points.map((n, k) => (k % 2 === 0 ? clampX(n) : clampY(n)))
          if (v.color !== undefined) out.color = v.color
          if (v.notes !== undefined) out.notes = v.notes
          if (v.playerVisible !== undefined) out.playerVisible = v.playerVisible
          if (v.resources !== undefined) out.resources = v.resources
          if (v.table !== undefined) {
            const t = find(v.table, 'table')
            if (v.table && !t) result.warnings.push(`A version of a zone on "${src.name}": table "${v.table}" was not found.`)
            out.randomTableId = t?.id ?? null
          }
          return out
        }
        for (const p of src.pins) {
          const target = find(p.link)
          if (p.link && !target) result.warnings.push(`Pin "${p.title}" on "${src.name}": "${p.link}" was not found.`)
          const link = {
            linkedMapId: target?.kind === 'map' && target.id !== rec.id ? target.id : null,
            entityKind: target && target.kind !== 'map' ? target.kind : null,
            entityId: target && target.kind !== 'map' ? target.id : null
          }
          const same = p.title ? pinsThere.get(key(p.title)) : undefined
          if (same) {
            // Fill in only what the marker is missing.
            const fill: PinPatch = {}
            if (!same.layer && p.layer) fill.layer = p.layer
            if (!same.linkedMapId && !same.entityId && target) Object.assign(fill, link)
            if (!same.description.trim() && p.description) fill.description = p.description
            if (Object.keys(fill).length) repo.updatePin(db, same.id, fill)
            if (hasTime(p) && plainWorld(same, pinRowsHere)) applyMarkerTime(db, 'pin', same.id, p, `Pin "${p.title}"`, timeCtx, pinPatch)
            continue
          }
          // Dates and versions are the world's, so a dated pin is a world pin unless the bundle says otherwise.
          const campaignOnly = p.campaignOnly ?? (hasTime(p) ? false : !WORLD_PIN_CATEGORIES.includes(p.category))
          const pin = repo.createPin(db, {
            mapId: rec.id,
            x: clampX(p.x),
            y: clampY(p.y),
            category: p.category,
            title: p.title || target?.label || 'Pin',
            description: p.description,
            playerVisible: p.playerVisible,
            campaignId: campaignOnly ? campaignId : null,
            layer: p.layer ?? null,
            ...link
          })
          if (update) pinsThere.set(key(pin.title), pin)
          result.counts.pins++
          if (hasTime(p)) {
            if (pin.campaignId) result.warnings.push(`Pin "${pin.title}" belongs to the campaign, so its dates and versions were left out (they are for world pins).`)
            else applyMarkerTime(db, 'pin', pin.id, p, `Pin "${pin.title}"`, timeCtx, pinPatch)
          }
        }
        const zoneRowsHere = update ? repo.zoneRows(db, rec.id, campaignId) : []
        const zonesThere = firstsBy(zoneRowsHere, (z) => key(z.name))
        src.zones.forEach((z, zi) => {
          const sameZone = z.name ? zonesThere.get(key(z.name)) : undefined
          if (sameZone) {
            if (hasTime(z) && plainWorld(sameZone, zoneRowsHere)) applyMarkerTime(db, 'zone', sameZone.id, z, `Zone "${z.name}"`, timeCtx, zonePatch)
            return
          }
          const table = find(z.table, 'table')
          if (z.table && !table) result.warnings.push(`Zone "${z.name}" on "${src.name}": table "${z.table}" was not found.`)
          const zone = repo.createZone(db, {
            mapId: rec.id,
            points: z.points.map((v, k) => (k % 2 === 0 ? clampX(v) : clampY(v))),
            name: z.name || `Zone ${zi + 1}`,
            color: z.color,
            notes: z.notes,
            playerVisible: z.playerVisible,
            randomTableId: table?.id ?? null,
            campaignId: z.campaignOnly ? campaignId : null,
            resources: z.resources ?? []
          })
          result.counts.zones++
          if (hasTime(z)) {
            if (zone.campaignId) result.warnings.push(`Zone "${zone.name}" belongs to the campaign, so its dates and versions were left out (they are for world zones).`)
            else applyMarkerTime(db, 'zone', zone.id, z, `Zone "${zone.name}"`, timeCtx, zonePatch)
          }
        })
      }

      applyFloors(db, maps, mapNamed, result)
      applyReactions(db, campaignId, bundle, { wiki, creatures, quests, characters }, result)
      applyHouseRules(db, bundle, result)

      result.created = [
        ...wiki.map((w) => ({ kind: 'wiki' as const, id: w.id })),
        ...creatures.map((c) => ({ kind: 'creature' as const, id: c.id })),
        ...quests.map((q) => ({ kind: 'quest' as const, id: q.id })),
        ...tables.map((t) => ({ kind: 'table' as const, id: t.id })),
        ...maps.filter((m) => !m.update).map((m) => ({ kind: 'map' as const, id: m.rec.id })),
        ...characters.map((c) => ({ kind: 'character' as const, id: c.id })),
        ...encounters.map((e) => ({ kind: 'encounter' as const, id: e.id }))
      ]
    })
  } catch (err) {
    for (const p of written) deleteAssetFile(worldDir, p)
    throw err
  }
  for (const p of unused) deleteAssetFile(worldDir, p)
  return result
}

/** Kinds the world has once: a bundle rule of one of these updates the world's rule of that kind. */
const MERGED_BY_KIND = new Set(['terms', 'languages', 'enchantments', 'reference'])

/**
 * House rules (world content): a rule of the same kind and title is updated, as is the world's
 * only rule of a single-valued kind (only the first of those would apply anyway); the rest are added.
 */
function applyHouseRules(db: WorldDb, bundle: ImportBundle, result: BundleApplyResult): void {
  if (!bundle.houseRules?.length) return
  const existing = repo.listHouseRules(db)
  const key = (s: string) => s.trim().toLowerCase()
  for (const r of bundle.houseRules) {
    const same =
      existing.find((x) => x.kind === r.kind && key(x.title) === key(r.title)) ??
      (MERGED_BY_KIND.has(r.kind) ? undefined : existing.find((x) => x.kind === r.kind))
    if (same) {
      const updated = repo.updateHouseRule(db, same.id, { title: r.title, text: r.text, params: r.params, editions: r.editions })
      existing.splice(existing.indexOf(same), 1, updated)
      result.warnings.push(`House rule "${r.title}" updated the world's existing "${same.title}".`)
    } else existing.push(repo.createHouseRule(db, { kind: r.kind, title: r.title, text: r.text, params: r.params, editions: r.editions }))
    result.counts.houseRules++
  }
}

/**
 * Phase 24: bundle maps that are floors of a building join it (`floorOf` names the main floor:
 * this bundle's map first, then the world's). A map already in that building only takes a new
 * number, so a bundle imported again changes nothing. Names, alignments and a main floor's own
 * number come after, once every floor is in.
 */
function applyFloors(
  db: WorldDb,
  entries: { src: BundleMap; rec: MapRecord }[],
  mapNamed: (name: string | null) => string | null,
  result: BundleApplyResult
): void {
  const fail = (name: string, err: unknown) => result.warnings.push(`Map "${name}": ${err instanceof Error ? err.message : String(err)}`)
  for (const { src, rec } of entries) {
    if (!src.floorOf) continue
    const mainId = mapNamed(src.floorOf)
    if (!mainId || mainId === rec.id) {
      result.warnings.push(`Map "${src.name}": the building's main floor "${src.floorOf}" was not found, so it stays a map of its own.`)
      continue
    }
    try {
      const now = repo.getMap(db, rec.id)
      const main = repo.getMap(db, mainId)
      if (!now || !main) continue
      const building = buildingIdOf(main) ?? main.id
      if (buildingIdOf(now) !== building) {
        const used = repo
          .listMaps(db)
          .filter((m) => m.floor != null && buildingIdOf(m) === building)
          .map((m) => m.floor!)
        repo.changeFloor(db, rec.id, { op: 'join', mainId, floor: src.floor ?? (used.length ? Math.max(0, ...used) + 1 : 1) })
        result.counts.floors = (result.counts.floors ?? 0) + 1
        if (src.footprint) result.warnings.push(`Map "${src.name}": a floor's box on the map above is its main floor's, so its footprint was left out.`)
      }
    } catch (err) {
      fail(src.name, err)
    }
  }
  // Numbers as the bundle gives them, main floors first (a number already taken swaps with it).
  // A number two entries give stays with the first.
  const ordered = [...entries.filter((e) => !e.src.floorOf), ...entries.filter((e) => e.src.floorOf)]
  const claimed = new Map<string, string>()
  for (const { src, rec } of ordered) {
    const now = repo.getMap(db, rec.id)
    if (!now || now.floor == null) continue
    try {
      if (src.floorName && src.floorName !== now.floorName) repo.updateMap(db, rec.id, { floorName: src.floorName })
      const slot = `${buildingIdOf(now) ?? now.id}:${src.floor}`
      if (src.floor != null && claimed.has(slot)) result.warnings.push(`Map "${src.name}": floor ${src.floor} is "${claimed.get(slot)}", so it is floor ${now.floor}.`)
      else if (src.floor != null) {
        claimed.set(slot, src.name)
        if (src.floor !== now.floor) repo.changeFloor(db, rec.id, { op: 'edit', floor: src.floor })
      }
      if (src.align !== undefined && now.floorOf) repo.changeFloor(db, rec.id, { op: 'edit', floorAlign: src.align })
    } catch (err) {
      fail(src.name, err)
    }
  }
  for (const { src, rec } of entries) {
    if (src.floorOf || (src.floor == null && !src.floorName)) continue
    if (repo.getMap(db, rec.id)?.floor == null) result.warnings.push(`Map "${src.name}": it has a floor but no other floor names it in "floorOf", so it stays a map of its own.`)
  }
}

/**
 * Lore reactions: sources and targets resolve by name, this bundle's entries first. Reactions on
 * quests or to PCs need the open campaign.
 */
function applyReactions(
  db: WorldDb,
  campaignId: string | null,
  bundle: ImportBundle,
  created: { wiki: { id: string; title: string }[]; creatures: { id: string; name: string }[]; quests: { id: string; title: string }[]; characters: { id: string; name: string }[] },
  result: BundleApplyResult
): void {
  if (!bundle.reactions.length) return
  const key = (s: string) => s.trim().toLowerCase()
  // Existing entries first, then this bundle's (which win).
  const byName = <T extends { id: string }>(existing: T[], fresh: T[], name: (x: T) => string) => {
    const m = new Map<string, string>()
    for (const x of [...existing, ...fresh]) m.set(key(name(x)), x.id)
    return m
  }
  const wikiPages = repo.listWikiPages(db)
  const wiki = byName(wikiPages, created.wiki, (w) => w.title)
  const items = byName(wikiPages.filter((w) => w.type === 'item'), [], (w) => w.title)
  const creatures = byName(repo.listCreatures(db), created.creatures, (c) => c.name)
  const quests = campaignId ? byName(repo.listQuests(db, campaignId), created.quests, (q) => q.title) : new Map<string, string>()
  const pcs = campaignId ? byName(repo.listCharacters(db, campaignId), created.characters, (c) => c.name) : new Map<string, string>()
  let needCampaign = 0
  for (const r of bundle.reactions) {
    const kinds: ReactionSourceKind[] = r.sourceKind ? [r.sourceKind] : ['creature', 'wiki', 'quest']
    const lookup = { creature: creatures, wiki, quest: quests }
    const kind = kinds.find((k) => lookup[k].has(key(r.source)))
    if (!kind) {
      // Without a campaign, the bundle's quests weren't imported.
      if (!campaignId && kinds.includes('quest') && (r.sourceKind === 'quest' || bundle.quests.some((q) => key(q.title) === key(r.source)))) needCampaign++
      else result.warnings.push(`Lore reaction of "${r.source}" was skipped: no NPC, wiki page or quest of that name.`)
      continue
    }
    let targetRef: string | null = null
    if (r.trigger === 'character') {
      if (!campaignId) {
        needCampaign++
        continue
      }
      targetRef = pcs.get(key(r.target)) ?? null
      if (!targetRef) {
        result.warnings.push(`Lore reaction of "${r.source}" to "${r.target}" was skipped: no player character of that name.`)
        continue
      }
    } else if (r.trigger === 'item') targetRef = items.get(key(r.target)) ?? null
    repo.createReaction(db, {
      sourceKind: kind,
      sourceId: lookup[kind].get(key(r.source))!,
      trigger: r.trigger,
      target: r.target,
      targetRef,
      attitude: r.attitude,
      reaction: r.reaction,
      check: r.check
    })
    result.counts.reactions++
  }
  if (needCampaign) result.warnings.push(`${needCampaign} lore reaction${needCampaign === 1 ? '' : 's'} on quests or to player characters ${needCampaign === 1 ? 'was' : 'were'} skipped: open a campaign to import them.`)
}

/**
 * Combatants for an encounter: groups named after an NPC or monster use its stat block (and stay
 * linked to it); others use the stat block the bundle carries (e.g. an SRD monster) or a blank entry.
 * Copies are numbered: "Goblin 1", "Goblin 2"…
 */
export function encounterCombatants(
  e: BundleEncounter,
  findCreature: (name: string) => { id: string; name: string; stats: StatBlock | null } | undefined
): Combatant[] {
  const out: Combatant[] = []
  for (const g of e.creatures) {
    const creature = findCreature(g.name)
    const base = creature?.name ?? g.name
    for (const name of copyNames(base, g.count, out.map((c) => c.name))) {
      if (creature?.stats) out.push(combatantFromStats(name, creature.stats, { refId: creature.id }))
      else if (creature) out.push(blankCombatant({ kind: 'creature', refId: creature.id, name }))
      else if (g.stats) out.push(combatantFromStats(name, g.stats))
      else out.push(blankCombatant({ kind: 'custom', name }))
    }
  }
  return out
}
