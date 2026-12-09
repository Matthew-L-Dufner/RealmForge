import { ipcMain } from 'electron'
import type { IpcArgs, IpcChannel, IpcResult } from '../../preload/types'

type Handler<C extends IpcChannel> = (
  event: Electron.IpcMainInvokeEvent,
  ...args: IpcArgs<C>
) => IpcResult<C> | Promise<IpcResult<C>>

/** Registers a typed `ipcMain.handle` for a channel defined in `IpcContract`. */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await handler(event, ...(args as IpcArgs<C>))
    } catch (err) {
      console.error(`[ipc] ${channel} failed:`, err)
      throw err instanceof Error ? err : new Error(String(err))
    }
  })
}
