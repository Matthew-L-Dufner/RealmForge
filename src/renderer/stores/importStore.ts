import { create } from 'zustand'
import type { AiStatus, ImportFile } from '@preload/types'
import { bundleItemCount, emptyBundle, mergeBundles, type BundleApplyResult, type DocBlock, type ImportBundle } from '@shared/importBundle'
import { notesToBundle } from '../lib/notesImport'
import { characterFromFormFields } from '../lib/characterSheet'
import { fillCharacterSpells } from '../lib/compendium'
import { analyzeDocument, chunkDocument, fillEncounterStats, withShortNames, type KnownCreature } from '../lib/docAnalyzer'
import { fromReview, mapRowState, pictureUrl, portraitRowState, toReview, type ExistingNames, type ReviewItem } from '../lib/importReview'
import { claudeHint, contentChoice, nextChoices, withChoices } from '../lib/contentChoice'
import { combineParts, withFloorGuesses, findFolderImage, embeddedFiles, folderBlocks, imageReview, isEmbedded, noteFileFor, skippedWarnings, videoReview, type FolderImage, type FolderPart } from '../lib/folderImport'
import { extractPdf } from '../components/import/pdfExtract'
import { loadCodex, useCreatures, useEncounters, useHistory, useHouseRules, useParty, useQuests, useTables, useWiki } from './codexStores'
import { useMaps } from './mapStore'
import { useOverlays } from './overlayStore'
import { monsterSrdForRules, useSrd } from './srdStore'
import { useCompendium } from './compendiumStore'
import { campaignEdition } from './entityIndex'
import { currentGameRules, useWorld } from './worldStore'
import { useUi } from './uiStore'
import { harptos, normalizeCalendar } from '@shared/calendar'

type Stage = 'pick' | 'reading' | 'review' | 'applying' | 'done'
export type ReviewSource = 'bundle' | 'offline' | 'claude' | 'folder'

/** Characters per Claude request; long documents are sent in parts. */
export const CLAUDE_PART_CHARS = 120_000

interface ImportState {
  open: boolean
  stage: Stage
  fileName: string
  progress: string
  /** Extracted text when the file is a document (enables "Analyze with Claude"). */
  blocks: DocBlock[] | null
  items: ReviewItem[]
  selected: string | null
  warnings: string[]
  source: ReviewSource
  /** The offline result, kept while Claude's replaces it. */
  offline: { items: ReviewItem[]; warnings: string[] } | null
  ai: { running: boolean; part: number; total: number }
  /** Folder import: the documents whose text "Analyze with Claude" sends (null for a single file). */
  folderDocs: string[] | null
  /** Folder import: files read so far, while reading (shows Stop). */
  reading: { done: number; total: number } | null
  /** "Analyze with Claude" waits for the DM to confirm what it sends (folder imports). */
  claudeAsk: boolean
  aiStatus: AiStatus | null
  /** "What's in here?": the kind the DM chose per scope (`all`, `dir:<folder>` or a file); "" = Mixed. */
  contentChoices: Record<string, string>
  result: BundleApplyResult | null
  error: string | null

  openDialog(): void
  close(): void
  reset(): void
  pickFile(): Promise<void>
  pickFolder(): Promise<void>
  readPath(path: string): Promise<void>
  /** Folder import: stop reading files and review what was read so far. */
  stopReading(): void
  askClaude(ask: boolean): void
  update(uid: string, patch: Partial<Pick<ReviewItem, 'kind' | 'name' | 'include' | 'text' | 'source'>>): void
  setAll(include: boolean, filter?: (it: ReviewItem) => boolean): void
  /** "What's in here?": every entry in `scope` takes the choice (`""` = Mixed, the analysis decides). */
  chooseContent(scope: string, id: string): void
  select(uid: string | null): void
  refreshAiStatus(): Promise<void>
  analyzeWithClaude(): Promise<void>
  cancelClaude(): void
  useOffline(): void
  currentBundle(): ImportBundle
  saveBundle(): Promise<void>
  apply(): Promise<void>
}

const errorText = (err: unknown) => (err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))

function existingNames(): ExistingNames {
  const set = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase()))
  return {
    wiki: set(useWiki.getState().items.map((w) => w.title)),
    creature: set(useCreatures.getState().items.map((c) => c.name)),
    quest: set(useQuests.getState().items.map((q) => q.title)),
    table: set(useTables.getState().items.map((t) => t.name)),
    map: set(useMaps.getState().maps.map((m) => m.name)),
    character: set(useParty.getState().items.map((c) => c.name)),
    creaturePortrait: set(useCreatures.getState().items.filter((c) => c.portraitPath).map((c) => c.name)),
    characterPortrait: set(useParty.getState().items.filter((c) => c.portraitPath).map((c) => c.name)),
    encounter: set(useEncounters.getState().items.map((e) => e.name)),
    houseRule: useHouseRules.getState().items.map((r) => ({ kind: r.kind, title: r.title })),
    overlay: new Map(useOverlays.getState().items.map((o) => [o.key, o.name])),
    calendar: currentCalendarName(),
    history: new Set(useHistory.getState().items.map((h) => `${h.kind}|${h.title.trim().toLowerCase()}`))
  }
}

/**
 * Shows the new calendar after an import that replaced it (Main already saved it): the world's
 * changes every campaign that follows it, so the session is read again.
 */
export async function applyImportedCalendar(result: BundleApplyResult): Promise<void> {
  if (result.calendar || result.worldCalendar) await useWorld.getState().applySession()
}

/** The calendar an imported one replaces: the open campaign's (its own or the world's), else the world's. */
function currentCalendarName(): string | undefined {
  const session = useWorld.getState().session
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  return session ? normalizeCalendar(campaign?.calendar ?? session.world.calendar ?? harptos()).name : undefined
}

/** World creatures and SRD monsters (the campaign's edition) the analyzer can find in encounter text. */
async function knownCreatures(): Promise<KnownCreature[]> {
  const rules = currentGameRules()
  let srd: KnownCreature[] = []
  try {
    srd = withShortNames((await useSrd.getState().load(monsterSrdForRules(rules))).map((m) => ({ name: m.name, stats: m.stats })))
  } catch {
    // The SRD chunk failing to load only means fewer encounters are recognised.
  }
  const world = useCreatures.getState().items.map((c) => ({ name: c.name, stats: c.stats }))
  const names = new Set(world.map((c) => c.name.toLowerCase()))
  return [...world, ...srd.filter((m) => !names.has(m.name.toLowerCase()))]
}

const baseName = (file: string) => file.replace(/\.rforge\.json$/i, '').replace(/\.[^.]+$/, '')

const INITIAL = {
  stage: 'pick' as Stage,
  fileName: '',
  progress: '',
  blocks: null,
  items: [],
  selected: null,
  warnings: [],
  source: 'offline' as ReviewSource,
  offline: null,
  ai: { running: false, part: 0, total: 0 },
  folderDocs: null,
  reading: null,
  claudeAsk: false,
  contentChoices: {} as Record<string, string>,
  result: null,
  error: null
}

const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' } as const

function toDataUrl(data: Uint8Array, format: keyof typeof IMAGE_MIME): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The image could not be read.'))
    reader.readAsDataURL(new Blob([new Uint8Array(data)], { type: IMAGE_MIME[format] }))
  })
}

const NO_CAMPAIGN = 'Open a campaign before importing: player characters belong to a campaign.'

/** Matches bundle characters' spell names to the SRD compendium of the campaign's edition. */
async function withCompendiumSpells(bundle: ImportBundle): Promise<ImportBundle> {
  if (!bundle.characters.some((c) => c.spells.length)) return bundle
  return fillCharacterSpells(bundle, await useCompendium.getState().load(campaignEdition()))
}

export const useImport = create<ImportState>((set, get) => {
  /** Bumped by reset(): a folder still being read stops when the dialog starts over. */
  let loadToken = 0
  let stopRequested = false

  /** Reads a folder's files one at a time into one review list. */
  const loadFolder = async (file: Extract<ImportFile, { kind: 'folder' }>, token: number) => {
    stopRequested = false
    const existing = existingNames()
    const parts: FolderPart[] = []
    const warnings: string[] = []
    const docs: { file: string; blocks: DocBlock[] }[] = []
    const embedded = embeddedFiles(file.notes)
    const hasCampaign = !!useWorld.getState().session?.activeCampaignId
    let known: KnownCreature[] | null = null
    const creatures = async () => (known ??= await knownCreatures())
    const total = file.files.length
    /** Image files the folder's bundles and notes use (map images, portraits, handout images). */
    const bundleImages = new Set<string>()
    if (file.notes.length) {
      set({ progress: `Reading ${file.notes.length} note${file.notes.length === 1 ? '' : 's'}…` })
      const res = notesToBundle(file.notes, file.fileName)
      // NPC notes that show an image: it becomes the portrait, read from the folder.
      const images = file.files.filter((f) => f.type === 'image').map((f) => f.path)
      const creatures: typeof res.bundle.creatures = []
      for (const c of res.bundle.creatures) {
        if (!c.portrait || !('file' in c.portrait)) {
          creatures.push(c)
          continue
        }
        const path = findFolderImage(c.portrait.file, images)
        let portrait: { dataUrl: string } | null = null
        if (path) {
          try {
            const f = await window.api.importer.folderFile(file.id, path)
            if (f.kind === 'image') portrait = { dataUrl: await toDataUrl(f.data, f.format) }
          } catch (err) {
            warnings.push(`${path}: ${errorText(err)}`)
          }
        }
        if (token !== loadToken) return
        if (portrait && path) bundleImages.add(path)
        else warnings.push(`${c.kind === 'npc' ? 'NPC' : 'Monster'} "${c.name}": its picture "${c.portrait.file}" was not found in the folder, so it has no portrait.`)
        creatures.push({ ...c, portrait })
      }
      const bundle = { ...res.bundle, creatures }
      const items = toReview(bundle, [], existing).map((it) => ({ ...it, file: noteFileFor(it.name, file.notes) ?? 'Notes' }))
      parts.push({ file: 'Notes', items })
      warnings.push(...res.warnings)
    }
    let pcs = 0
    for (let i = 0; i < total; i++) {
      if (token !== loadToken) return
      if (stopRequested) {
        warnings.unshift(`Stopped: ${total - i} file${total - i === 1 ? ' was' : 's were'} not read.`)
        break
      }
      const entry = file.files[i]!
      const label = `Reading ${i + 1} of ${total} · ${entry.path}`
      set({ progress: label, reading: { done: i, total } })
      try {
        const f = await window.api.importer.folderFile(file.id, entry.path)
        if (token !== loadToken) return
        if (f.kind === 'bundle') {
          let bundle = f.bundle.encounters.length ? fillEncounterStats(f.bundle, await creatures()) : f.bundle
          bundle = await withCompendiumSpells(bundle)
          parts.push({ file: entry.path, items: toReview(bundle, [], existing) })
          for (const used of f.files ?? []) bundleImages.add(used)
          warnings.push(...f.warnings.map((w) => `${entry.path}: ${w}`))
        } else if (f.kind === 'image') {
          const img: FolderImage = { path: entry.path, format: f.format, width: f.width, height: f.height, dataUrl: await toDataUrl(f.data, f.format) }
          const items = imageReview(img, existing)
          const shown = isEmbedded(entry.path, embedded)
          parts.push({ file: entry.path, image: true, items: shown ? items.map((it) => ({ ...it, include: false, reason: 'Shown in a note: tick it to import the image on its own too.' })) : items })
        } else if (f.kind === 'video') {
          // Phase 25: a map video: Main checked it and copies it at import.
          parts.push({ file: entry.path, image: true, items: videoReview({ ...f, path: entry.path }, existing) })
        } else if (f.kind === 'pdf' || f.kind === 'document') {
          let blocks: DocBlock[]
          if (f.kind === 'pdf') {
            const res = await extractPdf(f.data, (page, pages) => set({ progress: `${label} · page ${page} of ${pages}` }))
            if (token !== loadToken) return
            const pc = characterFromFormFields(res.fields)
            if (pc) {
              const bundle = await withCompendiumSpells({ ...emptyBundle(baseName(f.fileName)), characters: [pc] })
              parts.push({ file: entry.path, items: toReview(bundle, [], existing) })
              pcs++
              continue
            }
            blocks = res.blocks
          } else blocks = f.blocks
          if (blocks.length === 0) {
            warnings.push(`${entry.path}: no text was found${f.kind === 'pdf' ? ' (a scanned PDF needs OCR first)' : ''}.`)
            continue
          }
          const { bundle, notes } = analyzeDocument(blocks, baseName(f.fileName), { creatures: await creatures() })
          docs.push({ file: entry.path, blocks })
          parts.push({ file: entry.path, items: toReview(bundle, notes, existing), fromDocument: true })
        }
      } catch (err) {
        warnings.push(`${entry.path}: ${errorText(err)}`)
      }
    }
    if (token !== loadToken) return
    const items = withFloorGuesses(combineParts(parts, bundleImages), existing.map)
    if (pcs && !hasCampaign) warnings.unshift(NO_CAMPAIGN)
    if (items.length === 0) warnings.unshift('Nothing recognisable was found in this folder.')
    set({
      stage: 'review',
      items,
      selected: items[0]?.uid ?? null,
      blocks: docs.length ? folderBlocks(docs) : null,
      folderDocs: docs.map((d) => d.file),
      reading: null,
      warnings: [...warnings, ...skippedWarnings(file.skipped)],
      source: 'folder'
    })
  }

  const load = async (file: ImportFile) => {
    const token = ++loadToken
    set({ ...INITIAL, stage: 'reading', fileName: file.fileName, progress: 'Reading…' })
    try {
      if (file.kind === 'folder') return await loadFolder(file, token)
      if (file.kind === 'video') {
        const items = videoReview({ ...file, path: file.fileName }, existingNames())
        set({ stage: 'review', items, selected: items[0]?.uid ?? null, source: 'bundle' })
        return
      }
      if (file.kind === 'image') {
        const dataUrl = await toDataUrl(file.data, file.format)
        const items = imageReview({ path: file.fileName, format: file.format, width: file.width, height: file.height, dataUrl }, existingNames())
        set({ stage: 'review', items, selected: items[0]?.uid ?? null, source: 'bundle' })
        return
      }
      if (file.kind === 'bundle') {
        const bundle = await withCompendiumSpells(file.bundle.encounters.length ? fillEncounterStats(file.bundle, await knownCreatures()) : file.bundle)
        const items = toReview(bundle, [], existingNames())
        set({ stage: 'review', items, selected: items[0]?.uid ?? null, warnings: file.warnings, source: 'bundle' })
        return
      }
      let blocks: DocBlock[]
      if (file.kind === 'pdf') {
        const res = await extractPdf(file.data, (page, total) => set({ progress: `Reading page ${page} of ${total}…` }))
        // A fillable character sheet (D&D Beyond export, official sheet): its form fields are the character.
        const pc = characterFromFormFields(res.fields)
        if (pc) {
          const bundle = await withCompendiumSpells({ ...emptyBundle(baseName(file.fileName)), characters: [pc] })
          const items = toReview(bundle, [], existingNames())
          const warnings = useWorld.getState().session?.activeCampaignId ? [] : [NO_CAMPAIGN]
          set({ stage: 'review', items, selected: items[0]?.uid ?? null, warnings, source: 'bundle' })
          return
        }
        blocks = res.blocks
      } else blocks = file.blocks
      if (blocks.length === 0) throw new Error('No text was found. Scanned PDFs (images of pages) need OCR before they can be imported.')
      set({ progress: 'Looking for NPCs, stat blocks, quests…' })
      const { bundle, notes } = analyzeDocument(blocks, baseName(file.fileName), { creatures: await knownCreatures() })
      const items = toReview(bundle, notes, existingNames())
      const warnings = items.length === 0 ? ['Nothing recognisable was found. Try “Analyze with Claude”, or check that the document has headings.'] : []
      set({ stage: 'review', blocks, items, selected: items[0]?.uid ?? null, warnings, source: 'offline' })
    } catch (err) {
      if (token === loadToken) set({ stage: 'pick', error: errorText(err), progress: '', reading: null })
    }
  }

  return {
    open: false,
    ...INITIAL,
    aiStatus: null,

    openDialog: () => {
      set({ open: true })
      void get().refreshAiStatus()
    },
    close: () => {
      if (get().ai.running) get().cancelClaude()
      set({ open: false })
      // Keep the state while the close animation runs, then start fresh next time.
      setTimeout(() => !get().open && get().reset(), 300)
    },
    reset: () => {
      loadToken++
      set({ ...INITIAL })
    },

    pickFile: async () => {
      try {
        const file = await window.api.importer.openFile()
        if (file) await load(file)
      } catch (err) {
        set({ stage: 'pick', error: errorText(err) })
      }
    },
    pickFolder: async () => {
      try {
        const file = await window.api.importer.openFolder()
        if (file) await load(file)
      } catch (err) {
        set({ stage: 'pick', error: errorText(err) })
      }
    },
    readPath: async (path) => {
      try {
        await load(await window.api.importer.readPath(path))
      } catch (err) {
        set({ stage: 'pick', error: errorText(err) })
      }
    },

    stopReading: () => {
      stopRequested = true
    },
    askClaude: (ask) => set({ claudeAsk: ask }),

    update: (uid, patch) =>
      set((s) => ({
        items: s.items.map((it) => {
          if (it.uid !== uid) {
            // Floors of a renamed main floor follow it.
            const was = s.items.find((x) => x.uid === uid)
            const m = it.source.map
            if (patch.name === undefined || !was || was.kind !== 'map' || !m?.floorOf || m.floorOf.trim().toLowerCase() !== was.name.trim().toLowerCase()) return it
            return { ...it, source: { ...it.source, map: { ...m, floorOf: patch.name } } }
          }
          const next = { ...it, ...patch }
          if (patch.name === undefined) return next
          // A renamed map row updates the world's map of its new name, or none; a renamed NPC or
          // character with a portrait gives it to the entry of its new name, or is added.
          let state: { exists: boolean; updates: string | null } | null = null
          const names = existingNames()
          if (next.kind === 'map' && next.source.map) state = mapRowState(next.source.map, next.name, names.map)
          else if ((next.kind === 'npc' || next.kind === 'monster') && next.source.creature)
            state = portraitRowState(next.name, !!pictureUrl(next.source.creature.portrait), names.creature, names.creaturePortrait)
          else if (next.kind === 'pc' && next.source.character) state = portraitRowState(next.name, !!pictureUrl(next.source.character.portrait), names.character, names.characterPortrait)
          if (!state) return next
          const { updates: _old, ...rest } = next
          return { ...rest, exists: state.exists, ...(state.updates ? { updates: state.updates } : {}) }
        })
      })),
    setAll: (include, filter) => set((s) => ({ items: s.items.map((it) => (!filter || filter(it) ? { ...it, include } : it)) })),
    chooseContent: (scope, id) =>
      set((s) => {
        const contentChoices = nextChoices(s.contentChoices, scope, id)
        return { contentChoices, items: withChoices(s.items, contentChoices) }
      }),
    select: (uid) => set({ selected: uid }),

    refreshAiStatus: async () => {
      try {
        set({ aiStatus: await window.api.ai.status() })
      } catch {
        set({ aiStatus: null })
      }
    },

    analyzeWithClaude: async () => {
      const { blocks, fileName, source, items, warnings, folderDocs } = get()
      if (!blocks || get().ai.running) return
      const parts = chunkDocument(blocks, CLAUDE_PART_CHARS)
      set({
        ai: { running: true, part: 1, total: parts.length },
        claudeAsk: false,
        error: null,
        offline: source !== 'claude' ? { items, warnings } : get().offline
      })
      const bundles: ImportBundle[] = []
      const allWarnings: string[] = []
      try {
        for (let i = 0; i < parts.length; i++) {
          set({ ai: { running: true, part: i + 1, total: parts.length } })
          const label = parts.length > 1 ? `${fileName} (part ${i + 1} of ${parts.length})` : fileName
          const choice = contentChoice(get().contentChoices.all ?? '')
          const res = await window.api.ai.analyze(parts[i]!, label, choice ? claudeHint(choice) : undefined)
          bundles.push(res.bundle)
          allWarnings.push(...res.warnings)
        }
        let merged = mergeBundles(baseName(fileName), bundles)
        if (merged.encounters.length) merged = fillEncounterStats(merged, await knownCreatures())
        // The calendar is read offline (Claude isn't asked for one): keep its rows, and the holidays read with it.
        const offlineRows = get().offline?.items ?? items
        if (!merged.calendar) {
          const cal = offlineRows.find((it) => it.kind === 'calendar' && it.source.calendar)
          if (cal) merged.calendar = cal.source.calendar
          if (cal && !merged.events.length) merged.events = offlineRows.filter((it) => it.kind === 'event' && it.source.event).map((it) => it.source.event!)
        }
        // World History is read offline too (timeline sections, dated lines).
        if (!merged.history.length) merged.history = offlineRows.filter((it) => it.kind === 'history' && it.source.history).map((it) => it.source.history!)
        let next: ReviewItem[] = toReview(merged, [], existingNames()).map((it) => ({ ...it, confidence: null, reason: 'Claude' }))
        let kept: string[] = []
        if (folderDocs) {
          // A folder: Claude's rows replace only those read from document text; notes, bundles,
          // images and character sheets stay. Duplicates are worked out again.
          const base = (get().offline?.items ?? items).filter((it) => !it.fromDocument).map((it) => (it.duplicateOf ? { ...it, include: !it.exists, duplicateOf: undefined } : it))
          next = combineParts([{ file: 'Folder', items: base }, { file: `Claude (${folderDocs.length} document${folderDocs.length === 1 ? '' : 's'})`, items: next, fromDocument: true }])
          kept = get().offline?.warnings ?? warnings
        }
        next = withChoices(next, get().contentChoices)
        set({
          items: next,
          selected: next[0]?.uid ?? null,
          warnings: [...(bundleItemCount(merged) ? [] : [`Claude found nothing to import in ${folderDocs ? 'these documents' : 'this document'}.`]), ...allWarnings, ...kept],
          source: 'claude'
        })
      } catch (err) {
        const msg = errorText(err)
        if (!/cancelled/i.test(msg)) set({ error: msg })
      } finally {
        set({ ai: { running: false, part: 0, total: 0 } })
      }
    },
    cancelClaude: () => {
      void window.api.ai.cancel()
    },
    useOffline: () => {
      const off = get().offline
      if (!off) return
      set({ items: off.items, warnings: off.warnings, selected: off.items[0]?.uid ?? null, source: get().folderDocs ? 'folder' : 'offline' })
    },

    currentBundle: () => fromReview(get().items, baseName(get().fileName)),

    saveBundle: async () => {
      try {
        if (await window.api.importer.saveBundle(get().currentBundle())) useUi.getState().toast('Bundle saved', 'success')
      } catch (err) {
        set({ error: errorText(err) })
      }
    },

    apply: async () => {
      const bundle = get().currentBundle()
      if (bundleItemCount(bundle) === 0) return
      set({ stage: 'applying', error: null })
      try {
        const result = await window.api.importer.apply(bundle)
        await Promise.all([loadCodex(!!useWorld.getState().session?.activeCampaignId), useMaps.getState().load()])
        await applyImportedCalendar(result)
        set({ stage: 'done', result })
        const total = result.created.length + result.counts.houseRules + result.counts.reactions + (result.counts.overlays ?? 0) + (result.counts.calendar ?? 0) + (result.counts.history ?? 0)
        const updated = result.counts.mapUpdates ?? 0
        const portraits = result.counts.portraits ?? 0
        const text = [
          total || (!updated && !portraits) ? `Imported ${total} entr${total === 1 ? 'y' : 'ies'}` : '',
          updated ? `updated ${updated} map${updated === 1 ? '' : 's'}` : '',
          portraits ? `added ${portraits} portrait${portraits === 1 ? '' : 's'}` : ''
        ]
          .filter(Boolean)
          .join(', ')
        useUi.getState().toast(text.charAt(0).toUpperCase() + text.slice(1), 'success')
      } catch (err) {
        set({ stage: 'review', error: errorText(err) })
      }
    }
  }
})
