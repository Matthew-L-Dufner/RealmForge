import { create } from 'zustand'

export type PageId = 'maps' | 'wiki' | 'quests' | 'combat' | 'npcs' | 'party' | 'tables' | 'settings'

export type DrawerState = { kind: 'pin'; pinId: string } | { kind: 'dice' } | null

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error' | 'success'
}

interface UiState {
  page: PageId
  navCollapsed: boolean
  drawer: DrawerState
  paletteOpen: boolean
  toasts: Toast[]
  setPage(page: PageId): void
  toggleNav(): void
  openDrawer(drawer: Exclude<DrawerState, null>): void
  closeDrawer(): void
  toggleDice(): void
  setPaletteOpen(open: boolean): void
  toast(message: string, tone?: Toast['tone']): void
  dismissToast(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  page: 'maps',
  navCollapsed: localStorage.getItem('rf.navCollapsed') === '1',
  drawer: null,
  paletteOpen: false,
  toasts: [],
  setPage: (page) => set({ page }),
  toggleNav: () => {
    const navCollapsed = !get().navCollapsed
    localStorage.setItem('rf.navCollapsed', navCollapsed ? '1' : '0')
    set({ navCollapsed })
  },
  openDrawer: (drawer) => set({ drawer }),
  closeDrawer: () => set({ drawer: null }),
  toggleDice: () => set({ drawer: get().drawer?.kind === 'dice' ? null : { kind: 'dice' } }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  toast: (message, tone = 'info') => {
    const id = ++toastId
    set({ toasts: [...get().toasts, { id, message, tone }] })
    setTimeout(() => get().dismissToast(id), tone === 'error' ? 6000 : 3500)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) })
}))
