import { create } from 'zustand'
import type { AiStatus, ImportFile } from '@preload/types'
import { bundleItemCount, mergeBundles, type BundleApplyResult, type DocBlock, type ImportBundle } from '@shared/importBundle'
import { analyzeDocument, chunkDocument } from '../lib/docAnalyzer'
import { fromReview, toReview, type ExistingNames, type ReviewItem } from '../lib/importReview'
import { extractPdf } from '../components/import/pdfExtract'
import { loadCodex, useCreatures, useQuests, useTables, useWiki } from './codexStores'
import { useMaps } from './mapStore'
import { useUi } from './uiStore'

type Stage = 'pick' | 'reading' | 'review' | 'applying' | 'done'
export type ReviewSource = 'bundle' | 'offline' | 'claude'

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
  aiStatus: AiStatus | null
  result: BundleApplyResult | null
  error: string | null

  openDialog(): void
  close(): void
  reset(): void
  pickFile(): Promise<void>
  readPath(path: string): Promise<void>
  update(uid: string, patch: Partial<Pick<ReviewItem, 'kind' | 'name' | 'include' | 'text'>>): void
  setAll(include: boolean, filter?: (it: ReviewItem) => boolean): void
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
    map: set(useMaps.getState().maps.map((m) => m.name))
  }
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
  result: null,
  error: null
}

export const useImport = create<ImportState>((set, get) => {
  const load = async (file: ImportFile) => {
    set({ ...INITIAL, stage: 'reading', fileName: file.fileName, progress: 'Reading…' })
    try {
      if (file.kind === 'bundle') {
        const items = toReview(file.bundle, [], existingNames())
        set({ stage: 'review', items, selected: items[0]?.uid ?? null, warnings: file.warnings, source: 'bundle' })
        return
      }
      let blocks: DocBlock[]
      if (file.kind === 'pdf') {
        const res = await extractPdf(file.data, (page, total) => set({ progress: `Reading page ${page} of ${total}…` }))
        blocks = res.blocks
      } else blocks = file.blocks
      if (blocks.length === 0) throw new Error('No text was found. Scanned PDFs (images of pages) need OCR before they can be imported.')
      set({ progress: 'Looking for NPCs, stat blocks, quests…' })
      const { bundle, notes } = analyzeDocument(blocks, baseName(file.fileName))
      const items = toReview(bundle, notes, existingNames())
      const warnings = items.length === 0 ? ['Nothing recognisable was found. Try “Analyze with Claude”, or check that the document has headings.'] : []
      set({ stage: 'review', blocks, items, selected: items[0]?.uid ?? null, warnings, source: 'offline' })
    } catch (err) {
      set({ stage: 'pick', error: errorText(err), progress: '' })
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
    reset: () => set({ ...INITIAL }),

    pickFile: async () => {
      try {
        const file = await window.api.importer.openFile()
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

    update: (uid, patch) => set((s) => ({ items: s.items.map((it) => (it.uid === uid ? { ...it, ...patch } : it)) })),
    setAll: (include, filter) => set((s) => ({ items: s.items.map((it) => (!filter || filter(it) ? { ...it, include } : it)) })),
    select: (uid) => set({ selected: uid }),

    refreshAiStatus: async () => {
      try {
        set({ aiStatus: await window.api.ai.status() })
      } catch {
        set({ aiStatus: null })
      }
    },

    analyzeWithClaude: async () => {
      const { blocks, fileName, source, items, warnings } = get()
      if (!blocks || get().ai.running) return
      const parts = chunkDocument(blocks, CLAUDE_PART_CHARS)
      set({
        ai: { running: true, part: 1, total: parts.length },
        error: null,
        offline: source === 'offline' ? { items, warnings } : get().offline
      })
      const bundles: ImportBundle[] = []
      const allWarnings: string[] = []
      try {
        for (let i = 0; i < parts.length; i++) {
          set({ ai: { running: true, part: i + 1, total: parts.length } })
          const label = parts.length > 1 ? `${fileName} (part ${i + 1} of ${parts.length})` : fileName
          const res = await window.api.ai.analyze(parts[i]!, label)
          bundles.push(res.bundle)
          allWarnings.push(...res.warnings)
        }
        const merged = mergeBundles(baseName(fileName), bundles)
        const next = toReview(merged, [], existingNames()).map((it) => ({ ...it, confidence: null, reason: 'Claude' }))
        set({
          items: next,
          selected: next[0]?.uid ?? null,
          warnings: bundleItemCount(merged) ? allWarnings : ['Claude found nothing to import in this document.', ...allWarnings],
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
      set({ items: off.items, warnings: off.warnings, selected: off.items[0]?.uid ?? null, source: 'offline' })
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
        await Promise.all([loadCodex(), useMaps.getState().load()])
        set({ stage: 'done', result })
        const total = result.created.length
        useUi.getState().toast(`Imported ${total} entr${total === 1 ? 'y' : 'ies'}`, 'success')
      } catch (err) {
        set({ stage: 'review', error: errorText(err) })
      }
    }
  }
})
