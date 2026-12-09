import { registerCampaignIpc } from './campaign'
import { registerMapIpc } from './maps'
import type { MainContext } from './context'

export function registerIpc(ctx: MainContext): void {
  registerCampaignIpc(ctx)
  registerMapIpc(ctx)
}

export type { MainContext }
