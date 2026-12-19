import { create } from 'zustand'
import type { GatheringFindRecord } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useUi } from './uiStore'

/** The campaign's gathering finds, newest first (loaded with the codex; see `gatheringActions.ts`). */
interface FindsState {
  items: GatheringFindRecord[]
  load(): Promise<void>
  reset(): void
  put(find: GatheringFindRecord): void
  drop(id: string): void
}

const newestFirst = (a: GatheringFindRecord, b: GatheringFindRecord) => b.foundAt - a.foundAt || b.createdAt - a.createdAt

export const useFinds = create<FindsState>((set, get) => ({
  items: [],
  load: async () => {
    try {
      set({ items: (await window.api.gathering.list()).sort(newestFirst) })
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },
  reset: () => set({ items: [] }),
  put: (find) => set({ items: [find, ...get().items.filter((f) => f.id !== find.id)].sort(newestFirst) }),
  drop: (id) => set({ items: get().items.filter((f) => f.id !== id) })
}))
