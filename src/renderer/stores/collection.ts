import { create, type StoreApi, type UseBoundStore } from 'zustand'
import type { Crud } from '@preload/types'
import { createDebouncedSaver } from '../lib/debounce'
import { errorMessage } from '../lib/utils'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'

export interface CollectionState<R extends { id: string }, C, P extends object> {
  items: R[]
  /** Item shown on the collection's page. */
  selectedId: string | null
  loaded: boolean
  load(): Promise<void>
  reset(): void
  select(id: string | null): void
  create(input: C): Promise<R | null>
  /** Optimistic update; persisted by the debounced saver (`immediate` flushes now). */
  update(id: string, patch: P, immediate?: boolean): void
  remove(id: string): Promise<boolean>
  /** Replaces/inserts a record returned by Main (e.g. after duplicate). */
  upsert(record: R): void
  /** Drops a record Main already deleted. */
  drop(id: string): void
  flush(): Promise<void>
}

export type CollectionStore<R extends { id: string }, C, P extends object> = UseBoundStore<
  StoreApi<CollectionState<R, C, P>>
>

/**
 * A list of records loaded over IPC with optimistic, debounced auto-save
 * (CLAUDE.md: Auto-save). Used by the wiki, creature, quest and party stores.
 */
export function createCollectionStore<R extends { id: string }, C, P extends object>(opts: {
  api: () => Crud<R, C, P>
  sort?: (a: R, b: R) => number
  /** Fires after Main confirms a delete, e.g. to clear references in other stores. */
  onRemoved?: (id: string) => void
  /** Campaign content: read-only while the DM views the past. */
  campaignScoped?: boolean
}): CollectionStore<R, C, P> {
  const toastError = (err: unknown) => useUi.getState().toast(errorMessage(err), 'error')
  const locked = () => !!opts.campaignScoped && blockedInPast()
  const sorted = (items: R[]) => (opts.sort ? [...items].sort(opts.sort) : items)
  const saver = createDebouncedSaver<P>((id, patch) => opts.api().update(id, patch), 400, (err) =>
    useUi.getState().toast(`Auto-save failed: ${errorMessage(err)}`, 'error')
  )

  const store = create<CollectionState<R, C, P>>((set, get) => ({
    items: [],
    selectedId: null,
    loaded: false,

    load: async () => {
      try {
        const items = await opts.api().list()
        const selectedId = get().selectedId
        set({
          items: sorted(items),
          loaded: true,
          selectedId: selectedId && items.some((i) => i.id === selectedId) ? selectedId : null
        })
      } catch (err) {
        toastError(err)
      }
    },

    reset: () => set({ items: [], selectedId: null, loaded: false }),

    select: (selectedId) => set({ selectedId }),

    create: async (input) => {
      if (locked()) return null
      try {
        const record = await opts.api().create(input)
        set({ items: sorted([...get().items, record]) })
        return record
      } catch (err) {
        toastError(err)
        return null
      }
    },

    update: (id, patch, immediate = false) => {
      if (locked()) return
      set({
        items: sorted(get().items.map((i) => (i.id === id ? { ...i, ...patch, updatedAt: Date.now() } : i)))
      })
      saver.schedule(id, patch)
      if (immediate) void saver.flush(id)
    },

    remove: async (id) => {
      if (locked()) return false
      saver.cancel(id)
      try {
        await opts.api().delete(id)
        set({
          items: get().items.filter((i) => i.id !== id),
          selectedId: get().selectedId === id ? null : get().selectedId
        })
        opts.onRemoved?.(id)
        return true
      } catch (err) {
        toastError(err)
        return false
      }
    },

    upsert: (record) => {
      const exists = get().items.some((i) => i.id === record.id)
      set({ items: sorted(exists ? get().items.map((i) => (i.id === record.id ? record : i)) : [...get().items, record]) })
    },

    drop: (id) => {
      saver.cancel(id)
      set({ items: get().items.filter((i) => i.id !== id), selectedId: get().selectedId === id ? null : get().selectedId })
    },

    flush: () => saver.flush()
  }))

  window.addEventListener('beforeunload', () => void saver.flush())
  return store
}
