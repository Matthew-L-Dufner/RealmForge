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

/**
 * Which channels a window may call. The Player View windows (the DM's TV and a joined game's
 * window) show data from elsewhere, so they only get the few channels they use.
 */
let channelGuard: (event: Electron.IpcMainInvokeEvent, channel: string) => boolean = () => true

export function setIpcChannelGuard(guard: (event: Electron.IpcMainInvokeEvent, channel: string) => boolean): void {
  channelGuard = guard
}

/**
 * Runs before every handler. Returns `{ value }` to answer the call itself, undefined to let the
 * handler run, or throws to refuse it (used by the campaign past view, see `ipc/timeline.ts`).
 */
export type IpcInterceptor = (channel: string, args: unknown[]) => { value: unknown } | undefined

let interceptor: IpcInterceptor | null = null

export function setIpcInterceptor(fn: IpcInterceptor | null): void {
  interceptor = fn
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
    if (!channelGuard(event, channel)) {
      console.warn(`[ipc] blocked ${channel}: not allowed from this window`)
      throw new Error('IPC call rejected: not allowed from this window')
    }
    try {
      const intercepted = interceptor?.(channel, args)
      if (intercepted) return intercepted.value as IpcResult<C>
      return await handler(event, ...(args as IpcArgs<C>))
    } catch (err) {
      console.error(`[ipc] ${channel} failed:`, err)
      throw err instanceof Error ? err : new Error(String(err))
    }
  })
}
