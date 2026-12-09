import { registerMapIpc } from './maps'
import { registerWorldIpc } from './world'
import type { MainContext } from './context'

export function registerIpc(ctx: MainContext): void {
  registerWorldIpc(ctx)
  registerMapIpc(ctx)
}

export type { MainContext }
