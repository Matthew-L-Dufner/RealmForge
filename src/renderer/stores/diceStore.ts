import { create } from 'zustand'
import { roll, type RollMode, type RollResult } from '../lib/diceEngine'
import { errorMessage } from '../lib/utils'

export interface HistoryEntry extends RollResult {
  id: number
  at: number
  label?: string
}

const MAX_HISTORY = 100
let nextId = 1

function loadHistory(): HistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem('rf.diceHistory') ?? '[]') as HistoryEntry[]
    nextId = raw.reduce((max, r) => Math.max(max, r.id), 0) + 1
    return raw
  } catch {
    return []
  }
}

interface DiceState {
  expression: string
  mode: RollMode
  history: HistoryEntry[]
  error: string | null
  setExpression(expr: string): void
  setMode(mode: RollMode): void
  roll(expr?: string, label?: string): HistoryEntry | null
  /** Adds a roll made elsewhere (a player's roll, rolled in this app) to the log. */
  record(result: RollResult, label?: string): HistoryEntry
  clear(): void
}

export const useDice = create<DiceState>((set, get) => ({
  expression: '1d20',
  mode: 'normal',
  history: loadHistory(),
  error: null,
  setExpression: (expression) => set({ expression, error: null }),
  setMode: (mode) => set({ mode }),
  roll: (expr, label) => {
    const input = (expr ?? get().expression).trim()
    try {
      const result = roll(input, { mode: get().mode })
      const entry: HistoryEntry = { ...result, id: nextId++, at: Date.now(), label }
      const history = [entry, ...get().history].slice(0, MAX_HISTORY)
      localStorage.setItem('rf.diceHistory', JSON.stringify(history))
      set({ history, error: null })
      return entry
    } catch (err) {
      set({ error: errorMessage(err) })
      return null
    }
  },
  record: (result, label) => {
    const entry: HistoryEntry = { ...result, id: nextId++, at: Date.now(), label }
    const history = [entry, ...get().history].slice(0, MAX_HISTORY)
    localStorage.setItem('rf.diceHistory', JSON.stringify(history))
    set({ history })
    return entry
  },
  clear: () => {
    localStorage.removeItem('rf.diceHistory')
    set({ history: [] })
  }
}))
