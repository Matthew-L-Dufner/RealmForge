import { registerCodexIpc } from './codex'
import { registerGameIpc } from './game'
import { registerImportIpc } from './importer'
import { registerLoreIpc } from './lore'
import { registerMapIpc } from './maps'
import { registerOverlayIpc } from './overlays'
import { registerPlayIpc } from './play'
import { registerTableIpc } from './table'
import { registerTimelineIpc } from './timeline'
import { registerWorldIpc } from './world'
import type { MainContext } from './context'

export function registerIpc(ctx: MainContext): void {
  registerWorldIpc(ctx)
  registerMapIpc(ctx)
  registerCodexIpc(ctx)
  registerPlayIpc(ctx)
  registerImportIpc(ctx)
  registerTableIpc(ctx)
  registerTimelineIpc(ctx)
  registerLoreIpc(ctx)
  registerOverlayIpc()
  registerGameIpc(ctx.game)
}

export type { MainContext }
