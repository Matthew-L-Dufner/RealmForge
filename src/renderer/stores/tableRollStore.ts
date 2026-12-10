import { create } from 'zustand'
import { rollTable, tableFinder, type TableRollResult } from '../lib/tables'
import { errorMessage } from '../lib/utils'
import { useTables } from './codexStores'
import { useUi } from './uiStore'

export interface TableRollEntry extends TableRollResult {
  id: number
  at: number
  /** Where the roll came from, e.g. an encounter zone's name. */
  source?: string
}

const MAX = 50
let nextId = 1

interface TableRollState {
  history: TableRollEntry[]
  /** Rolls on a table by id, records the result and shows it as a toast. */
  roll(tableId: string, source?: string): TableRollEntry | null
  clear(): void
}

/** Results of random-table rolls this session (the global table roller). */
export const useTableRolls = create<TableRollState>((set, get) => ({
  history: [],
  roll: (tableId, source) => {
    const tables = useTables.getState().items
    const table = tables.find((t) => t.id === tableId)
    if (!table) {
      useUi.getState().toast('That table no longer exists', 'error')
      return null
    }
    try {
      const result = rollTable(table, tableFinder(tables))
      const entry: TableRollEntry = { ...result, id: nextId++, at: Date.now(), source }
      set({ history: [entry, ...get().history].slice(0, MAX) })
      useUi.getState().toast(`${source ? `${source} · ` : ''}${table.name} (${result.roll}): ${result.text}`, 'success')
      return entry
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
      return null
    }
  },
  clear: () => set({ history: [] })
}))
