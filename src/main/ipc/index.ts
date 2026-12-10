import { registerCodexIpc } from './codex'
import { registerMapIpc } from './maps'
import { registerPlayIpc } from './play'
import { registerWorldIpc } from './world'
import type { MainContext } from './context'

export function registerIpc(ctx: MainContext): void {
  registerWorldIpc(ctx)
  registerMapIpc(ctx)
  registerCodexIpc(ctx)
  registerPlayIpc(ctx)
}

export type { MainContext }
