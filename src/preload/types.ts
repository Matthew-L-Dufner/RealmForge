/**
 * Typed IPC contract shared by Main (handlers), Preload (bridge) and Renderer (window.api).
 *
 * To add an operation:
 *   1. Add a channel + signature to `IpcContract`.
 *   2. Implement it with `handle('<channel>', ...)` in `src/main/ipc/<domain>.ts`.
 *   3. Expose it on the matching domain in `src/preload/index.ts`.
 */
import type {
  CampaignInfo,
  MapPatch,
  MapRecord,
  PinCreate,
  PinPatch,
  PinRecord,
  RecentCampaign,
  ZoneCreate,
  ZonePatch,
  ZoneRecord
} from '../shared/domain'

export interface MapImportResult {
  imported: MapRecord[]
  errors: { file: string; message: string }[]
}

export interface IpcContract {
  'app:info': () => { version: string; platform: string }

  'campaign:create': (args: { parentDir: string; name: string }) => CampaignInfo
  'campaign:open': (dir: string) => CampaignInfo
  'campaign:openDialog': () => CampaignInfo | null
  'campaign:chooseParentDir': () => string | null
  'campaign:close': () => void
  'campaign:active': () => CampaignInfo | null
  'campaign:update': (patch: { name?: string; description?: string }) => CampaignInfo
  'campaign:recent': () => RecentCampaign[]
  'campaign:removeRecent': (dir: string) => RecentCampaign[]
  'campaign:backup': () => string
  'campaign:revealFolder': () => void

  'maps:list': () => MapRecord[]
  'maps:get': (id: string) => MapRecord | null
  /** Opens a native file picker in Main; returns imported maps. */
  'maps:importDialog': (opts?: { parentMapId?: string | null }) => MapImportResult
  /** Imports files by absolute path (drag & drop). */
  'maps:importPaths': (paths: string[], opts?: { parentMapId?: string | null }) => MapImportResult
  'maps:update': (id: string, patch: MapPatch) => MapRecord
  'maps:delete': (id: string) => void

  'pins:list': (mapId: string) => PinRecord[]
  'pins:create': (input: PinCreate) => PinRecord
  'pins:update': (id: string, patch: PinPatch) => PinRecord
  'pins:delete': (id: string) => void

  'zones:list': (mapId: string) => ZoneRecord[]
  'zones:create': (input: ZoneCreate) => ZoneRecord
  'zones:update': (id: string, patch: ZonePatch) => ZoneRecord
  'zones:delete': (id: string) => void

  'playerView:open': () => void
  'playerView:close': () => void
}

export type IpcChannel = keyof IpcContract
export type IpcArgs<C extends IpcChannel> = Parameters<IpcContract[C]>
export type IpcResult<C extends IpcChannel> = Awaited<ReturnType<IpcContract[C]>>

/** Shape of `window.api` exposed by the preload script. */
export interface RealmForgeApi {
  app: {
    info(): Promise<IpcResult<'app:info'>>
    /** Absolute path of a dropped File (Electron `webUtils.getPathForFile`). */
    pathForFile(file: File): string
  }
  campaign: {
    create(args: { parentDir: string; name: string }): Promise<CampaignInfo>
    open(dir: string): Promise<CampaignInfo>
    openDialog(): Promise<CampaignInfo | null>
    chooseParentDir(): Promise<string | null>
    close(): Promise<void>
    active(): Promise<CampaignInfo | null>
    update(patch: { name?: string; description?: string }): Promise<CampaignInfo>
    recent(): Promise<RecentCampaign[]>
    removeRecent(dir: string): Promise<RecentCampaign[]>
    backup(): Promise<string>
    revealFolder(): Promise<void>
  }
  maps: {
    list(): Promise<MapRecord[]>
    get(id: string): Promise<MapRecord | null>
    importDialog(opts?: { parentMapId?: string | null }): Promise<MapImportResult>
    importPaths(paths: string[], opts?: { parentMapId?: string | null }): Promise<MapImportResult>
    update(id: string, patch: MapPatch): Promise<MapRecord>
    delete(id: string): Promise<void>
  }
  pins: {
    list(mapId: string): Promise<PinRecord[]>
    create(input: PinCreate): Promise<PinRecord>
    update(id: string, patch: PinPatch): Promise<PinRecord>
    delete(id: string): Promise<void>
  }
  zones: {
    list(mapId: string): Promise<ZoneRecord[]>
    create(input: ZoneCreate): Promise<ZoneRecord>
    update(id: string, patch: ZonePatch): Promise<ZoneRecord>
    delete(id: string): Promise<void>
  }
  playerView: {
    open(): Promise<void>
    close(): Promise<void>
  }
}

/** Builds the `rforge-asset://` URL for a portable campaign-relative path. */
export const ASSET_SCHEME = 'rforge-asset'
export function assetUrl(relPath: string): string {
  return `${ASSET_SCHEME}://campaign/${relPath.split('/').map(encodeURIComponent).join('/')}`
}
