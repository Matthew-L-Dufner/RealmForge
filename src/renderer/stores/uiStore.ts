import { create } from 'zustand'
import type { EntityRef } from '@shared/richtext'
import type { QuickRefEdition } from '../lib/rulesReference'

export type PageId = 'maps' | 'wiki' | 'quests' | 'combat' | 'npcs' | 'history' | 'party' | 'loot' | 'tables' | 'compendium' | 'homebrew' | 'calendar' | 'sessions' | 'tracker' | 'gathering' | 'crafting' | 'rules' | 'species' | 'saves' | 'settings'

export type DrawerState =
  | { kind: 'pin'; pinId: string }
  | { kind: 'dice' }
  | { kind: 'zone'; zoneId: string }
  /** Global random-table roller. */
  | { kind: 'tables' }
  | { kind: 'playerView' }
  /** Players on their own PCs: hosting, invites, who is connected (Phase 22a). */
  | { kind: 'players' }
  /** DM quick reference (rules summaries), optionally scrolled to a section or searched. */
  | { kind: 'reference'; section?: string; query?: string }
  /** NPC & monster tracker token: routine, schedule, visibility. */
  | { kind: 'tracker'; trackerId: string }
  /** Shop counter: buy, sell and haggle at a shop wiki page. */
  | { kind: 'shop'; shopId: string }
  /** Lore inbox: reactions that came up in play. */
  | { kind: 'lore' }
  /** A wiki page / NPC / quest / PC opened over the current page (e.g. from a [[link]]). */
  | { kind: 'entity'; ref: EntityRef }
  | null

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error' | 'success'
}

interface UiState {
  page: PageId
  navCollapsed: boolean
  drawer: DrawerState
  /** Entity drawers opened before the current one, for the drawer's Back button. */
  drawerHistory: EntityRef[]
  paletteOpen: boolean
  toasts: Toast[]
  setPage(page: PageId): void
  toggleNav(): void
  openDrawer(drawer: Exclude<DrawerState, null>): void
  closeDrawer(): void
  /** Opens an entity drawer, remembering the current entity drawer for Back. */
  openEntityDrawer(ref: EntityRef): void
  drawerBack(): void
  toggleDice(): void
  toggleTables(): void
  togglePlayerView(): void
  togglePlayers(): void
  toggleReference(): void
  toggleLore(): void
  /** Edition shown in the quick reference (remembered). */
  rulesEdition: QuickRefEdition
  setRulesEdition(e: QuickRefEdition): void
  setPaletteOpen(open: boolean): void
  toast(message: string, tone?: Toast['tone']): void
  dismissToast(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  page: 'maps',
  navCollapsed: localStorage.getItem('rf.navCollapsed') === '1',
  drawer: null,
  drawerHistory: [],
  paletteOpen: false,
  toasts: [],
  setPage: (page) => set({ page }),
  toggleNav: () => {
    const navCollapsed = !get().navCollapsed
    localStorage.setItem('rf.navCollapsed', navCollapsed ? '1' : '0')
    set({ navCollapsed })
  },
  openDrawer: (drawer) => set({ drawer, drawerHistory: [] }),
  closeDrawer: () => set({ drawer: null, drawerHistory: [] }),
  openEntityDrawer: (ref) => {
    const cur = get().drawer
    if (cur?.kind === 'entity' && cur.ref.kind === ref.kind && cur.ref.id === ref.id) return
    const drawerHistory = cur?.kind === 'entity' ? [...get().drawerHistory, cur.ref].slice(-20) : []
    set({ drawer: { kind: 'entity', ref }, drawerHistory })
  },
  drawerBack: () => {
    const history = get().drawerHistory
    const prev = history[history.length - 1]
    set(prev ? { drawer: { kind: 'entity', ref: prev }, drawerHistory: history.slice(0, -1) } : { drawer: null })
  },
  toggleDice: () => set({ drawer: get().drawer?.kind === 'dice' ? null : { kind: 'dice' } }),
  toggleTables: () => set({ drawer: get().drawer?.kind === 'tables' ? null : { kind: 'tables' } }),
  togglePlayerView: () => set({ drawer: get().drawer?.kind === 'playerView' ? null : { kind: 'playerView' } }),
  togglePlayers: () => set({ drawer: get().drawer?.kind === 'players' ? null : { kind: 'players' } }),
  toggleReference: () => set({ drawer: get().drawer?.kind === 'reference' ? null : { kind: 'reference' } }),
  toggleLore: () => set({ drawer: get().drawer?.kind === 'lore' ? null : { kind: 'lore' } }),
  rulesEdition: ((v): QuickRefEdition => (v === '2014' || v === 'both' || v === '3.5e' ? v : '2024'))(localStorage.getItem('rf.rulesEdition')),
  setRulesEdition: (rulesEdition) => {
    localStorage.setItem('rf.rulesEdition', rulesEdition)
    set({ rulesEdition })
  },
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  toast: (message, tone = 'info') => {
    const id = ++toastId
    set({ toasts: [...get().toasts, { id, message, tone }] })
    setTimeout(() => get().dismissToast(id), tone === 'error' ? 6000 : 3500)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) })
}))
