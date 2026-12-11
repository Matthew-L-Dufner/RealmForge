import { create } from 'zustand'
import type { PastView } from '@shared/domain'
import { useUi } from './uiStore'

/**
 * The past view: set while the DM looks at the campaign as it was at an earlier in-game time
 * (see `timeTravel.ts`). Campaign edits are refused then; Main refuses them too (`ipc/timeline.ts`).
 */
export const usePastLock = create<{ view: PastView | null }>(() => ({ view: null }))

let lastToast = 0

/** Returns true (and explains why, at most once a second) when an edit must be skipped. */
export function blockedInPast(): boolean {
  if (!usePastLock.getState().view) return false
  const now = Date.now()
  if (now - lastToast > 1000) {
    lastToast = now
    useUi.getState().toast('Viewing the past: return to the present (or revert to this time) to make changes', 'info')
  }
  return true
}
