import { create } from 'zustand'
import type { HostJoinRequest, HostStatus, JoinStatus, JoinedGameView } from '@shared/gameProtocol'

/**
 * Players on their own PCs (Phase 22a), as the DM window sees it: hosting the open campaign
 * (status, join requests) and, on a player's PC, the games joined and an invite waiting to be
 * confirmed. Main owns everything; this mirrors its events.
 */
interface HostState {
  status: HostStatus | null
  requests: HostJoinRequest[]
  setStatus(status: HostStatus): void
  addRequest(req: HostJoinRequest): void
  dropRequest(id: string): void
}

export const useHosting = create<HostState>((set) => ({
  status: null,
  requests: [],
  setStatus: (status) =>
    set((s) => {
      const waiting = new Set(status.players.filter((p) => p.state === 'waiting').map((p) => p.id))
      return { status, requests: status.hosting ? s.requests.filter((r) => waiting.has(r.id)) : [] }
    }),
  addRequest: (req) => set((s) => ({ requests: [...s.requests.filter((r) => r.id !== req.id), req] })),
  dropRequest: (id) => set((s) => ({ requests: s.requests.filter((r) => r.id !== id) }))
}))

/** Characters with a player connected right now (their own sheets go out with each frame). */
export function connectedCharacterIds(status: HostStatus | null): string[] {
  if (!status?.hosting) return []
  return [...new Set(status.players.filter((p) => p.state === 'connected').map((p) => p.characterId))]
}

interface JoinState {
  status: JoinStatus | null
  games: JoinedGameView[]
  /** An invite link to confirm ("Join … as …?"); null = dialog closed. */
  confirm: { link: string } | { gameId: string } | { paste: true } | null
  setStatus(status: JoinStatus): void
  setGames(games: JoinedGameView[]): void
  ask(confirm: JoinState['confirm']): void
}

export const useJoin = create<JoinState>((set) => ({
  status: null,
  games: [],
  confirm: null,
  setStatus: (status) => set({ status }),
  setGames: (games) => set({ games }),
  ask: (confirm) => set({ confirm })
}))

export async function refreshJoinedGames(): Promise<void> {
  useJoin.getState().setGames(await window.api.join.games())
}
