import { ipcMain } from 'electron'
import type { IpcArgs, IpcChannel, IpcResult } from '../../preload/types'

type Handler<C extends IpcChannel> = (
  event: Electron.IpcMainInvokeEvent,
  ...args: IpcArgs<C>
) => IpcResult<C> | Promise<IpcResult<C>>

let isTrustedSender: (url: string) => boolean = () => false

/** Set once at startup (see `main/index.ts`): only RealmForge's own pages may call IPC. */
export function setIpcSenderGuard(guard: (url: string) => boolean): void {
  isTrustedSender = guard
}

/** Registers a typed `ipcMain.handle` for a channel defined in `IpcContract`. */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (event, ...args) => {
    const url = event.senderFrame?.url ?? ''
    if (!isTrustedSender(url)) {
      console.warn(`[ipc] blocked ${channel} from untrusted sender: ${url || '(unknown)'}`)
      throw new Error('IPC call rejected: untrusted sender')
    }
    try {
      return await handler(event, ...(args as IpcArgs<C>))
    } catch (err) {
      console.error(`[ipc] ${channel} failed:`, err)
      throw err instanceof Error ? err : new Error(String(err))
    }
  })
}
