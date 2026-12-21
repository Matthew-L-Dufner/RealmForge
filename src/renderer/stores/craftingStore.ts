import { create } from 'zustand'
import type { CraftingProjectRecord } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useUi } from './uiStore'

/** The campaign's crafting projects and salvages, newest first (loaded with the codex; see `craftingActions.ts`). */
interface CraftingState {
  items: CraftingProjectRecord[]
  load(): Promise<void>
  reset(): void
  put(project: CraftingProjectRecord): void
  drop(id: string): void
  /** A recipe the DM chose to craft from its page ("Craft this"), picked up by the Crafting page. */
  pendingRecipe: string | null
  craftRecipe(id: string | null): void
}

const newestFirst = (a: CraftingProjectRecord, b: CraftingProjectRecord) => b.startedAt - a.startedAt || b.createdAt - a.createdAt

export const useCrafting = create<CraftingState>((set, get) => ({
  items: [],
  load: async () => {
    try {
      set({ items: (await window.api.crafting.list()).sort(newestFirst) })
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },
  reset: () => set({ items: [] }),
  put: (project) => set({ items: [project, ...get().items.filter((p) => p.id !== project.id)].sort(newestFirst) }),
  drop: (id) => set({ items: get().items.filter((p) => p.id !== id) }),
  pendingRecipe: null,
  craftRecipe: (id) => set({ pendingRecipe: id })
}))
