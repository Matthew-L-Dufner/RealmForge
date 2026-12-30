/**
 * Typed IPC contract shared by Main (handlers), Preload (bridge) and Renderer (window.api).
 *
 * To add an operation:
 *   1. Add a channel + signature to `IpcContract`.
 *   2. Implement it with `handle('<channel>', ...)` in `src/main/ipc/<domain>.ts`.
 *   3. Expose it on the matching domain in `src/preload/index.ts`.
 */
import type { BundleApplyResult, DocBlock, ImportBundle } from '../shared/importBundle'
import type { PlayerFrame } from '../shared/playerView'
import type { MarkerDate } from '../shared/markerVersions'
import type { FloorChange } from '../shared/floors'
import type {
  ActStatus,
  GameInvite,
  HostActionRequest,
  HostAddressOption,
  HostInviteView,
  HostJoinRequest,
  HostStatus,
  JoinStatus,
  JoinedGameView,
  PlayerAction,
  PlayerControls,
  PlayerControlsView,
  PlayerSheet,
  SharedKind,
  SharedView
} from '../shared/gameProtocol'
import type { HouseRuleCreate, HouseRulePatch, HouseRuleRecord } from '../shared/houseRules'
import type { OverlayPackResult, SpeciesOverlayRecord } from '../shared/speciesOverlay'
import type {
  LoreAlertCreate,
  LoreAlertRecord,
  LoreReactionCreate,
  LoreReactionPatch,
  LoreReactionRecord,
  BackupInfo,
  BackupOverview,
  BackupSettings,
  CampaignSaveInfo,
  PastView,
  TimelineInfo,
  OperationCreate,
  OperationPatch,
  OperationRecord,
  TrackerCreate,
  TrackerPatch,
  TrackerRecord,
  TrackerTickResult,
  ShopBuyInput,
  ShopSellInput,
  GatherInput,
  GatherResult,
  GatheringFindRecord,
  CraftingProjectRecord,
  CraftResult,
  CraftSalvageInput,
  CraftStartInput,
  ProfessionGain,
  ShopStatePatch,
  ShopStateRecord,
  ShopTradeResult,
  ShopTransactionRecord,
  CalendarEventCreate,
  CalendarEventPatch,
  CalendarEventRecord,
  HandoutCreate,
  HandoutPatch,
  HandoutRecord,
  KnowledgeCreate,
  KnowledgePatch,
  KnowledgeRecord,
  MapStatePatch,
  MapStateRecord,
  SessionCreate,
  SessionLogCreate,
  SessionLogPatch,
  SessionLogRecord,
  SessionPatch,
  SessionRecord,
  Backlink,
  CampaignInfo,
  CampaignPatch,
  EncounterCreate,
  EncounterPatch,
  EncounterRecord,
  LootItemCreate,
  LootItemPatch,
  LootItemRecord,
  RandomTableCreate,
  RandomTablePatch,
  RandomTableRecord,
  XpAwardCreate,
  XpAwardRecord,
  XpAwardResult,
  CharacterCreate,
  CharacterPatch,
  CharacterRecord,
  CreatureCreate,
  CreaturePatch,
  CreatureRecord,
  EntityRef,
  PinLocation,
  QuestCreate,
  QuestPatch,
  QuestRecord,
  WikiPageCreate,
  WikiPagePatch,
  WikiPageRecord,
  MapPatch,
  MapRecord,
  VttData,
  PinCreate,
  PinPatch,
  PinRecord,
  RecentWorld,
  WorldInfo,
  WorldPatch,
  WorldSession,
  ZoneCreate,
  ZonePatch,
  ZoneRecord
} from '../shared/domain'
import type { HistoryEventCreate, HistoryEventPatch, HistoryEventRecord } from '../shared/history'

export interface CampaignExportOptions {
  /** Include every map, page, NPC and table in the world, not only what the campaign uses. */
  wholeWorld: boolean
}

export interface CampaignCopyArgs {
  targetDir: string
  /** Delete the campaign here once the copy is written. */
  move: boolean
  wholeWorld: boolean
}

export interface CampaignCopyResult {
  campaign: CampaignInfo
  worldName: string
  /** This world after the copy (without the campaign, for a move). */
  session: WorldSession
}

export interface MapImportResult {
  imported: MapRecord[]
  errors: { file: string; message: string }[]
}

export type CraftPatch = Partial<Pick<CraftingProjectRecord, 'name' | 'note' | 'blocksTotal' | 'crew' | 'resultName' | 'resultQty' | 'carry'>>

export interface IpcContract {
  'app:info': () => { version: string; platform: string }
  'app:copyText': (text: string) => void

  /** Opens a file picker for a bundle (.rforge.json) or a document (PDF, DOCX, TXT, MD); null when cancelled. */
  'import:openFile': () => ImportFile | null
  /** Reads a dropped / known file path the same way. */
  'import:readPath': (path: string) => ImportFile
  /** Picks a folder to import (notes, documents, bundles, images): returns its listing (`kind: 'folder'`). */
  'import:openFolder': () => ImportFile | null
  /** Picks a calendar to import (Fantasy-Calendar / Simple Calendar / RealmForge JSON, or a document that describes one). */
  'import:openCalendar': () => ImportFile | null
  /** Reads one file of the folder listing `id` (only files that listing named). */
  'import:folderFile': (id: string, path: string) => ImportFile
  /** Writes a reviewed bundle into the open world (and the active campaign for quests). */
  'import:apply': (bundle: ImportBundle) => BundleApplyResult
  /** Saves a bundle as .rforge.json (e.g. to share an analyzed document). */
  'import:saveBundle': (bundle: ImportBundle) => boolean

  /** Optional Claude API analysis (opt-in, the DM's own key). */
  'ai:status': () => AiStatus
  'ai:setKey': (key: string | null) => AiStatus
  /** `hint`: what the DM says the text holds (the import review's "What's in here?"). */
  'ai:analyze': (text: string, label: string, hint?: string) => AiAnalysis
  'ai:cancel': () => void

  /** Creates a world folder and opens its World Hub. */
  'world:create': (args: { parentDir: string; name: string }) => WorldSession
  /** Creates a world named after the campaign and opens straight into that campaign. */
  'world:quickStart': (args: { parentDir: string; name: string }) => WorldSession
  'world:open': (dir: string) => WorldSession
  'world:openDialog': () => WorldSession | null
  'world:chooseParentDir': () => string | null
  /** Documents\\RealmForge — where new worlds go unless the DM picks another folder. */
  'world:defaultParentDir': () => string
  'world:close': () => void
  'world:session': () => WorldSession | null
  'world:update': (patch: WorldPatch) => WorldInfo
  'world:recent': () => RecentWorld[]
  'world:removeRecent': (dir: string) => RecentWorld[]
  'world:revealFolder': () => void
  /** Writes the whole open world to a `.rfworld` file (save dialog in Main). Returns its path, or null if cancelled. */
  'world:export': () => string | null
  /** Picks a `.rfworld` file and unpacks it as a new world under `parentDir`, then opens it. null if cancelled. */
  'world:importFile': (parentDir: string) => WorldSession | null

  /** The open world's backups, schedule and backup folder. */
  'backups:overview': () => BackupOverview
  /** Backs up the open world now (kept until deleted). */
  'backups:create': (label?: string) => BackupInfo
  'backups:updateSettings': (patch: Partial<Pick<BackupSettings, 'intervalHours' | 'keep' | 'videos'>>) => BackupOverview
  /** Folder picker for the backup folder; `reset` goes back to `<world>/backups`. null if cancelled. */
  'backups:chooseDir': (reset?: boolean) => BackupOverview | null
  'backups:delete': (file: string) => BackupOverview
  /** Restores the world to a backup (backing up the current state first unless told not to). Reopens on the World Hub. */
  'backups:restore': (file: string, opts: { backupFirst: boolean }) => WorldSession
  /** Shows the backup (or the backup folder) in Explorer. */
  'backups:reveal': (file?: string) => void

  'campaign:create': (args: { name: string; description?: string }) => CampaignInfo
  /** Makes a campaign in the open world active. */
  'campaign:open': (id: string) => WorldSession
  /** Returns to the World Hub. */
  'campaign:leave': () => WorldSession
  'campaign:update': (id: string, patch: CampaignPatch) => CampaignInfo
  'campaign:delete': (id: string) => WorldSession
  /** Writes a `.rfcampaign` file (save dialog in Main). Returns its path, or null if cancelled. */
  'campaign:export': (id: string, opts: CampaignExportOptions) => string | null
  /** Picks a `.rfcampaign` file and adds its campaign to the open world. null if cancelled. */
  'campaign:importFile': () => CampaignInfo | null
  /** Copies a campaign in the open world, whole or branched from one of its saves. */
  'campaign:duplicate': (id: string, args: { name: string; fromSaveId?: string | null }) => CampaignInfo
  /** Folder picker for another world; null if cancelled. Throws if the folder is not a world. */
  'campaign:chooseWorld': () => string | null
  /** Copies or moves a campaign (and the world content it uses) into another world folder. */
  'campaign:copyToWorld': (id: string, args: CampaignCopyArgs) => CampaignCopyResult

  'maps:list': () => MapRecord[]
  'maps:get': (id: string) => MapRecord | null
  /** Opens a native file picker in Main; returns imported maps. */
  'maps:importDialog': (opts?: { parentMapId?: string | null }) => MapImportResult
  /** Imports files by absolute path (drag & drop). */
  'maps:importPaths': (paths: string[], opts?: { parentMapId?: string | null }) => MapImportResult
  'maps:update': (id: string, patch: MapPatch) => MapRecord
  'maps:delete': (id: string) => void
  /** Phase 24: a map joins or leaves a building, or changes its floor; returns the maps that changed. */
  'maps:floor': (id: string, change: FloorChange) => MapRecord[]
  /** Phase 25: a video map's still frame (a PNG data URL) and the size the video decoder reports. */
  'maps:setPoster': (id: string, dataUrl: string, size: { width: number; height: number } | null) => MapRecord
  /** Phase 26: the map's walls, doors and lights (world content); null clears them. */
  'maps:setVtt': (id: string, vtt: VttData | null) => MapRecord

  /** The pins shown on a map: the versions in effect on the open campaign's day, or (no campaign) on `at`. */
  'pins:list': (mapId: string, at?: MarkerDate | null) => PinRecord[]
  /** Every pin row on a map the campaign can have (all world versions, its own versions), for listing versions. */
  'pins:rows': (mapId: string) => PinRecord[]
  'pins:create': (input: PinCreate) => PinRecord
  'pins:update': (id: string, patch: PinPatch) => PinRecord
  /** Deletes one row; a world version's neighbour closes the gap, the next version becomes the first. */
  'pins:delete': (id: string) => void
  /** Pins that open this map (its ways in from other maps). */
  'pins:linkingTo': (mapId: string, at?: MarkerDate | null) => PinRecord[]
  /** *Add a later version*: the world version ends at `at`, a copy starts there. */
  'pins:addVersion': (id: string, at: MarkerDate) => { before: PinRecord; after: PinRecord }
  /** The open campaign's own version of a world pin (`removed` = gone in this campaign). */
  'pins:forCampaign': (id: string, removed: boolean) => PinRecord
  /** Drops a campaign's own version of a world pin. */
  'pins:backToWorld': (id: string) => void

  'zones:list': (mapId: string, at?: MarkerDate | null) => ZoneRecord[]
  'zones:rows': (mapId: string) => ZoneRecord[]
  'zones:create': (input: ZoneCreate) => ZoneRecord
  'zones:update': (id: string, patch: ZonePatch) => ZoneRecord
  'zones:delete': (id: string) => void
  'zones:addVersion': (id: string, at: MarkerDate) => { before: ZoneRecord; after: ZoneRecord }
  'zones:forCampaign': (id: string, removed: boolean) => ZoneRecord
  'zones:backToWorld': (id: string) => void

  'playerView:open': () => void
  'playerView:close': () => void
  /** Whether the Player View window is open. */
  'playerView:isOpen': () => boolean
  /** DM window → Main: the frame to show; Main forwards it to the Player View. */
  'playerView:publish': (frame: PlayerFrame) => void
  /** Player View → Main: the latest frame (on load). */
  'playerView:current': () => PlayerFrame
  /** Toggles full screen on the window that calls it. */
  'playerView:toggleFullscreen': () => void

  /** Hosting the open campaign for players on their own PCs (Phase 22a). */
  'host:addresses': () => HostAddressOption[]
  'host:status': () => HostStatus
  'host:start': (opts: { addresses: string[]; port: number }) => HostStatus
  'host:stop': () => HostStatus
  /** A one-time invite link for one character. */
  'host:invite': (characterId: string) => HostInviteView
  'host:cancelInvite': (id: string) => HostStatus
  /** The DM's answer to a join request. */
  'host:decide': (requestId: string, allow: boolean) => void
  'host:kick': (deviceId: string) => void
  /** Forgets a paired PC (it needs a new invite). */
  'host:remove': (deviceId: string) => void
  'host:pause': (paused: boolean) => void
  'host:askEveryTime': (ask: boolean) => void
  /** DM window → Main: the player frame, the connected characters' own sheets and the shared items as players see them. */
  'host:publish': (frame: PlayerFrame, sheets: PlayerSheet[], shared: SharedView[]) => void
  /** What players may do (22b; saved for the campaign). */
  'host:controls': (controls: PlayerControls) => HostStatus
  /** Locks one character's controls while the DM handles it (or hands it back). */
  'host:takeOver': (characterId: string, on: boolean) => HostStatus
  /** The DM's window answers a player's action. */
  'host:answer': (requestId: string, status: 'done' | 'refused', text: string) => void
  /** Shares a shop page, handout or map with everyone (characterId null) or one character. */
  'host:share': (input: { kind: SharedKind; refId: string; characterId: string | null }) => HostStatus
  'host:unshare': (id: string) => HostStatus

  /** Joining someone else's game. */
  'join:read': (text: string) => GameInvite | null
  /** An invite link the system opened RealmForge with (taken once). */
  'join:pending': () => string | null
  'join:start': (args: { link?: string; gameId?: string; name: string }) => JoinStatus
  'join:leave': () => void
  'join:status': () => JoinStatus
  /** Join window → Main: the latest frame and own sheet (on load). */
  'join:current': () => JoinedFrame | null
  /** Join window → Main: an action on the player's own character; returns its id (null when not in the game). */
  'join:act': (action: PlayerAction) => string | null
  'join:games': () => JoinedGameView[]
  'join:forget': (id: string) => JoinedGameView[]
  /** The name this PC joined with last time. */
  'join:playerName': () => string

  /** Fog of war and party token of a map in the active campaign. */
  'mapState:get': (mapId: string) => MapStateRecord
  'mapState:update': (mapId: string, patch: MapStatePatch) => MapStateRecord

  /** World handouts plus the active campaign's own. */
  'handouts:list': () => HandoutRecord[]
  'handouts:create': (input: HandoutCreate) => HandoutRecord
  'handouts:update': (id: string, patch: HandoutPatch) => HandoutRecord
  'handouts:delete': (id: string) => void
  /** Opens an image picker and copies the image into handouts/; null when cancelled. */
  'handouts:chooseImage': (id: string) => HandoutRecord | null
  /** Creates image handouts from dropped files (absolute paths). */
  'handouts:importPaths': (paths: string[]) => HandoutRecord[]
  /** Copies an NPC's or PC's portrait into handouts/ and makes it the handout's image. */
  'handouts:usePortrait': (id: string, kind: 'creature' | 'character', entityId: string) => HandoutRecord

  /** What the active campaign's party knows (wiki pages and NPCs). */
  'knowledge:list': () => KnowledgeRecord[]
  /** Marks an entry as known; knowing it again returns the existing entry. */
  'knowledge:create': (input: KnowledgeCreate) => KnowledgeRecord
  'knowledge:update': (id: string, patch: KnowledgePatch) => KnowledgeRecord
  'knowledge:delete': (id: string) => void

  /** Lore reactions: the world's plus the active campaign's own. */
  'lore:list': () => LoreReactionRecord[]
  'lore:create': (input: LoreReactionCreate) => LoreReactionRecord
  'lore:update': (id: string, patch: LoreReactionPatch) => LoreReactionRecord
  'lore:delete': (id: string) => void
  /** The active campaign's Lore inbox, newest first. */
  'lore:alerts': () => LoreAlertRecord[]
  /** Records reactions that came up in play (with the live session and the clock). */
  'lore:raise': (alerts: LoreAlertCreate[]) => LoreAlertRecord[]
  /** Dismisses alerts; null = all of them. */
  'lore:dismiss': (ids: string[] | null) => void

  /** The world's house rules (each campaign can switch single rules off). */
  'houseRules:list': () => HouseRuleRecord[]
  'houseRules:create': (input: HouseRuleCreate) => HouseRuleRecord
  'houseRules:update': (id: string, patch: HouseRulePatch) => HouseRuleRecord
  'houseRules:delete': (id: string) => void

  /** Species adjustment overlays (world content). */
  'overlays:list': () => SpeciesOverlayRecord[]
  /** Replaces an overlay's definition (checked against the format; refused with the problems). */
  'overlays:update': (id: string, definition: unknown) => SpeciesOverlayRecord
  'overlays:delete': (id: string) => void
  /** Saves overlays in one transaction; one with the same id is replaced. */
  'overlays:import': (definitions: unknown[]) => { saved: SpeciesOverlayRecord[]; replaced: string[] }
  /** Opens and checks a `.overlay.json` file (null when cancelled); nothing is saved yet. */
  'overlays:openPack': () => (OverlayPackResult & { fileName: string }) | null
  'overlays:exportPack': (id: string) => string | null
  'overlays:saveSchema': () => string | null

  'calendarEvents:list': () => CalendarEventRecord[]
  'calendarEvents:create': (input: CalendarEventCreate) => CalendarEventRecord
  'calendarEvents:update': (id: string, patch: CalendarEventPatch) => CalendarEventRecord
  'calendarEvents:delete': (id: string) => void

  /** Sessions of the active campaign, newest first. */
  'sessions:list': () => SessionRecord[]
  'sessions:create': (input: SessionCreate) => SessionRecord
  'sessions:update': (id: string, patch: SessionPatch) => SessionRecord
  'sessions:delete': (id: string) => void
  'sessionLog:list': (sessionId: string) => SessionLogRecord[]
  'sessionLog:add': (input: SessionLogCreate) => SessionLogRecord
  'sessionLog:update': (id: string, patch: SessionLogPatch) => SessionLogRecord
  'sessionLog:delete': (id: string) => void

  'history:list': () => HistoryEventRecord[]
  'history:create': (input: HistoryEventCreate) => HistoryEventRecord
  'history:update': (id: string, patch: HistoryEventPatch) => HistoryEventRecord
  'history:delete': (id: string) => void
  'wiki:list': () => WikiPageRecord[]
  'wiki:create': (input: WikiPageCreate) => WikiPageRecord
  'wiki:update': (id: string, patch: WikiPagePatch) => WikiPageRecord
  'wiki:delete': (id: string) => void

  'creatures:list': () => CreatureRecord[]
  'creatures:create': (input: CreatureCreate) => CreatureRecord
  'creatures:update': (id: string, patch: CreaturePatch) => CreatureRecord
  'creatures:duplicate': (id: string) => CreatureRecord
  'creatures:delete': (id: string) => void

  /** Quests of the active campaign. */
  'quests:list': () => QuestRecord[]
  'quests:create': (input: QuestCreate) => QuestRecord
  'quests:update': (id: string, patch: QuestPatch) => QuestRecord
  'quests:delete': (id: string) => void

  /** Player characters of the active campaign. */
  'characters:list': () => CharacterRecord[]
  'characters:create': (input: CharacterCreate) => CharacterRecord
  'characters:update': (id: string, patch: CharacterPatch) => CharacterRecord
  'characters:delete': (id: string) => void

  /** Encounters of the active campaign. */
  'encounters:list': () => EncounterRecord[]
  'encounters:create': (input: EncounterCreate) => EncounterRecord
  'encounters:update': (id: string, patch: EncounterPatch) => EncounterRecord
  'encounters:delete': (id: string) => void

  /** Random tables (world content). */
  'tables:list': () => RandomTableRecord[]
  'tables:create': (input: RandomTableCreate) => RandomTableRecord
  'tables:update': (id: string, patch: RandomTablePatch) => RandomTableRecord
  'tables:delete': (id: string) => void

  /** Loot of the active campaign (party stash + carried items). */
  'loot:list': () => LootItemRecord[]
  'loot:create': (input: LootItemCreate) => LootItemRecord
  'loot:update': (id: string, patch: LootItemPatch) => LootItemRecord
  'loot:delete': (id: string) => void

  /** Shop counter: per-campaign stock, prices and trades for a shop wiki page. */
  'shops:state': (shopId: string) => ShopStateRecord
  'shops:update': (shopId: string, patch: ShopStatePatch) => ShopStateRecord
  'shops:restock': (shopId: string) => ShopStateRecord
  'shops:transactions': (shopId: string) => ShopTransactionRecord[]
  'shops:buy': (input: ShopBuyInput) => ShopTradeResult
  'shops:sell': (input: ShopSellInput) => ShopTradeResult
  'shops:undo': (transactionId: string) => ShopTradeResult
  'gathering:list': () => GatheringFindRecord[]
  'gathering:record': (input: GatherInput) => GatherResult
  'gathering:undo': (id: string) => GatherResult
  'gathering:gain': (gains: ProfessionGain[]) => CharacterRecord[]
  'crafting:list': () => CraftingProjectRecord[]
  'crafting:start': (input: CraftStartInput) => CraftResult
  'crafting:work': (work: { id: string; blocks: number }[]) => CraftResult
  'crafting:finish': (id: string, success: boolean | null) => CraftResult
  'crafting:update': (id: string, patch: CraftPatch) => CraftingProjectRecord
  'crafting:undo': (id: string) => CraftResult
  'crafting:salvage': (input: CraftSalvageInput) => CraftResult

  /** NPC & monster tracker tokens of the active campaign (all maps). */
  'trackers:list': () => TrackerRecord[]
  'trackers:create': (input: TrackerCreate) => TrackerRecord
  'trackers:update': (id: string, patch: TrackerPatch) => TrackerRecord
  'trackers:delete': (id: string) => void
  /** The clock moved from `from` to `to`: moves trackers along their routines and fires operation deadlines. */
  'trackers:tick': (from: number, to: number) => TrackerTickResult

  /** Recorded checkpoints and named saves of the active campaign. */
  'timeline:info': () => TimelineInfo
  /** The clock moves forward: records the state at `from`, then runs the tracker tick. */
  'timeline:advance': (from: number, to: number) => TrackerTickResult
  /** Shows the campaign as it was at `time` (campaign reads come from the past, writes are refused). Null when nothing is recorded. */
  'timeline:view': (time: number) => PastView | null
  /** Leaves the past view. */
  'timeline:present': () => void
  /** Reverts the campaign to `time`; `saveAs` keeps the current state as a named save first. */
  'timeline:revert': (time: number, saveAs: string | null) => CampaignInfo
  'timeline:save': (name: string) => CampaignSaveInfo
  'timeline:restore': (saveId: string, saveAs: string | null) => CampaignInfo
  'timeline:renameSave': (saveId: string, name: string) => void
  'timeline:deleteSave': (saveId: string) => void
  'operations:list': () => OperationRecord[]
  'operations:create': (input: OperationCreate) => OperationRecord
  'operations:update': (id: string, patch: OperationPatch) => OperationRecord
  'operations:delete': (id: string) => void

  /** XP log of the active campaign, newest first. */
  'xp:list': () => XpAwardRecord[]
  /** Splits XP between characters and logs it. */
  'xp:award': (input: XpAwardCreate) => XpAwardResult
  /** Removes an award and takes the XP back; returns the updated characters. */
  'xp:undo': (id: string) => CharacterRecord[]

  /** Entities whose rich text links to `ref` (world content + the active campaign's). */
  'links:backlinks': (ref: EntityRef) => Backlink[]
  /** Pins (visible in the active campaign) linked to `ref`. */
  'pins:forEntity': (ref: EntityRef, at?: MarkerDate | null) => PinLocation[]

  /** Opens an image picker, copies the file into tokens/, and sets it as the portrait. */
  'portrait:choose': (kind: PortraitOwner, id: string) => string | null
  'portrait:clear': (kind: PortraitOwner, id: string) => void
}

export type PortraitOwner = 'creature' | 'character'

export type ImportFile =
  | {
      kind: 'bundle'
      fileName: string
      bundle: ImportBundle
      warnings: string[]
      /** Map image files the bundle named and that were read into it (relative to its folder, or to a folder import's folder). */
      files?: string[]
    }
  | { kind: 'document'; fileName: string; blocks: DocBlock[] }
  /** PDF bytes: text is extracted in the renderer with pdf.js. */
  | { kind: 'pdf'; fileName: string; data: Uint8Array }
  /** An image (PNG/JPEG/WebP/GIF, checked by its header): becomes a map or a handout in the review. */
  | { kind: 'image'; fileName: string; format: 'png' | 'jpg' | 'webp' | 'gif'; width: number; height: number; data: Uint8Array }
  /**
   * Phase 25: a map video (MP4/WebM, checked by its header, up to 1 GB). It isn't read into the window:
   * the review carries `token` and the import copies the file. `vtt`: a VTT export of the same name
   * next to it gives the map its grid, walls and lights.
   */
  | {
      kind: 'video'
      fileName: string
      token: string
      format: 'mp4' | 'webm'
      width: number | null
      height: number | null
      duration: number | null
      size: number
      vtt: boolean
    }
  /**
   * A chosen folder: its markdown notes (read now, so `[[links]]` resolve) and the other files it
   * can import, read one at a time with `import:folderFile(id, path)`. Paths use `/` and are
   * relative to the folder.
   */
  | { kind: 'folder'; id: string; fileName: string; notes: { path: string; text: string }[]; files: FolderFile[]; skipped: FolderSkip[] }

export type FolderFileType = 'pdf' | 'docx' | 'text' | 'json' | 'image' | 'video'

/** A file of a chosen folder that the import can read. */
export interface FolderFile {
  path: string
  type: FolderFileType
  size: number
}

/** A file or folder the folder import left out, with the reason shown to the DM. */
export interface FolderSkip {
  path: string
  reason: string
}

export interface AiStatus {
  hasKey: boolean
  /** False when the OS can't encrypt it: the key is kept for this session only. */
  persisted: boolean
  model: string
}

export interface AiAnalysis {
  bundle: ImportBundle
  warnings: string[]
  usage: { inputTokens: number; outputTokens: number }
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
    copyText(text: string): Promise<void>
  }
  importer: {
    openFile(): Promise<ImportFile | null>
    readPath(path: string): Promise<ImportFile>
    openFolder(): Promise<ImportFile | null>
    openCalendar(): Promise<ImportFile | null>
    folderFile(id: string, path: string): Promise<ImportFile>
    apply(bundle: ImportBundle): Promise<BundleApplyResult>
    saveBundle(bundle: ImportBundle): Promise<boolean>
  }
  ai: {
    status(): Promise<AiStatus>
    setKey(key: string | null): Promise<AiStatus>
    analyze(text: string, label: string, hint?: string): Promise<AiAnalysis>
    cancel(): Promise<void>
  }
  world: {
    create(args: { parentDir: string; name: string }): Promise<WorldSession>
    quickStart(args: { parentDir: string; name: string }): Promise<WorldSession>
    open(dir: string): Promise<WorldSession>
    openDialog(): Promise<WorldSession | null>
    chooseParentDir(): Promise<string | null>
    defaultParentDir(): Promise<string>
    close(): Promise<void>
    session(): Promise<WorldSession | null>
    update(patch: { name?: string; description?: string }): Promise<WorldInfo>
    recent(): Promise<RecentWorld[]>
    removeRecent(dir: string): Promise<RecentWorld[]>
    revealFolder(): Promise<void>
    export(): Promise<string | null>
    importFile(parentDir: string): Promise<WorldSession | null>
  }
  backups: {
    overview(): Promise<BackupOverview>
    create(label?: string): Promise<BackupInfo>
    updateSettings(patch: Partial<Pick<BackupSettings, 'intervalHours' | 'keep'>>): Promise<BackupOverview>
    chooseDir(reset?: boolean): Promise<BackupOverview | null>
    delete(file: string): Promise<BackupOverview>
    restore(file: string, opts: { backupFirst: boolean }): Promise<WorldSession>
    reveal(file?: string): Promise<void>
  }
  campaign: {
    create(args: { name: string; description?: string }): Promise<CampaignInfo>
    open(id: string): Promise<WorldSession>
    leave(): Promise<WorldSession>
    update(id: string, patch: CampaignPatch): Promise<CampaignInfo>
    delete(id: string): Promise<WorldSession>
    export(id: string, opts: CampaignExportOptions): Promise<string | null>
    importFile(): Promise<CampaignInfo | null>
    duplicate(id: string, args: { name: string; fromSaveId?: string | null }): Promise<CampaignInfo>
    chooseWorld(): Promise<string | null>
    copyToWorld(id: string, args: CampaignCopyArgs): Promise<CampaignCopyResult>
  }
  maps: {
    list(): Promise<MapRecord[]>
    get(id: string): Promise<MapRecord | null>
    importDialog(opts?: { parentMapId?: string | null }): Promise<MapImportResult>
    importPaths(paths: string[], opts?: { parentMapId?: string | null }): Promise<MapImportResult>
    update(id: string, patch: MapPatch): Promise<MapRecord>
    delete(id: string): Promise<void>
    floor(id: string, change: FloorChange): Promise<MapRecord[]>
    setPoster(id: string, dataUrl: string, size: { width: number; height: number } | null): Promise<MapRecord>
    setVtt(id: string, vtt: VttData | null): Promise<MapRecord>
  }
  pins: {
    list(mapId: string, at?: MarkerDate | null): Promise<PinRecord[]>
    rows(mapId: string): Promise<PinRecord[]>
    create(input: PinCreate): Promise<PinRecord>
    update(id: string, patch: PinPatch): Promise<PinRecord>
    delete(id: string): Promise<void>
    linkingTo(mapId: string, at?: MarkerDate | null): Promise<PinRecord[]>
    addVersion(id: string, at: MarkerDate): Promise<{ before: PinRecord; after: PinRecord }>
    forCampaign(id: string, removed: boolean): Promise<PinRecord>
    backToWorld(id: string): Promise<void>
  }
  zones: {
    list(mapId: string, at?: MarkerDate | null): Promise<ZoneRecord[]>
    rows(mapId: string): Promise<ZoneRecord[]>
    create(input: ZoneCreate): Promise<ZoneRecord>
    update(id: string, patch: ZonePatch): Promise<ZoneRecord>
    delete(id: string): Promise<void>
    addVersion(id: string, at: MarkerDate): Promise<{ before: ZoneRecord; after: ZoneRecord }>
    forCampaign(id: string, removed: boolean): Promise<ZoneRecord>
    backToWorld(id: string): Promise<void>
  }
  playerView: {
    open(): Promise<void>
    close(): Promise<void>
    isOpen(): Promise<boolean>
    publish(frame: PlayerFrame): Promise<void>
    current(): Promise<PlayerFrame>
    toggleFullscreen(): Promise<void>
    /** Player View window: called with every new frame. Returns an unsubscribe function. */
    onFrame(cb: (frame: PlayerFrame) => void): () => void
    /** DM window: called when the Player View window opens or closes. */
    onStatus(cb: (open: boolean) => void): () => void
  }
  host: {
    addresses(): Promise<HostAddressOption[]>
    status(): Promise<HostStatus>
    start(opts: { addresses: string[]; port: number }): Promise<HostStatus>
    stop(): Promise<HostStatus>
    invite(characterId: string): Promise<HostInviteView>
    cancelInvite(id: string): Promise<HostStatus>
    decide(requestId: string, allow: boolean): Promise<void>
    kick(deviceId: string): Promise<void>
    remove(deviceId: string): Promise<void>
    pause(paused: boolean): Promise<void>
    askEveryTime(ask: boolean): Promise<void>
    publish(frame: PlayerFrame, sheets: PlayerSheet[], shared: SharedView[]): Promise<void>
    controls(controls: PlayerControls): Promise<HostStatus>
    takeOver(characterId: string, on: boolean): Promise<HostStatus>
    answer(requestId: string, status: 'done' | 'refused', text: string): Promise<void>
    share(input: { kind: SharedKind; refId: string; characterId: string | null }): Promise<HostStatus>
    unshare(id: string): Promise<HostStatus>
    onChanged(cb: (status: HostStatus) => void): () => void
    onJoinRequest(cb: (req: HostJoinRequest) => void): () => void
    /** A player's action to check and apply (or to ask the DM about). */
    onAction(cb: (req: HostActionRequest) => void): () => void
    /** An action waiting for the DM went away (the player left, nobody answered). */
    onActionGone(cb: (id: string) => void): () => void
  }
  join: {
    read(text: string): Promise<GameInvite | null>
    pending(): Promise<string | null>
    start(args: { link?: string; gameId?: string; name: string }): Promise<JoinStatus>
    leave(): Promise<void>
    status(): Promise<JoinStatus>
    current(): Promise<JoinedFrame | null>
    act(action: PlayerAction): Promise<string | null>
    games(): Promise<JoinedGameView[]>
    forget(id: string): Promise<JoinedGameView[]>
    playerName(): Promise<string>
    onChanged(cb: (status: JoinStatus) => void): () => void
    onFrame(cb: (view: JoinedFrame) => void): () => void
    /** The DM's answer to one of this player's actions. */
    onAck(cb: (ack: { id: string; status: ActStatus; text: string }) => void): () => void
    /** DM window: RealmForge was opened with an invite link. */
    onInvite(cb: (link: string) => void): () => void
  }
  mapState: {
    get(mapId: string): Promise<MapStateRecord>
    update(mapId: string, patch: MapStatePatch): Promise<MapStateRecord>
  }
  handouts: Crud<HandoutRecord, HandoutCreate, HandoutPatch> & {
    chooseImage(id: string): Promise<HandoutRecord | null>
    importPaths(paths: string[]): Promise<HandoutRecord[]>
    usePortrait(id: string, kind: 'creature' | 'character', entityId: string): Promise<HandoutRecord>
  }
  knowledge: Crud<KnowledgeRecord, KnowledgeCreate, KnowledgePatch>
  lore: Crud<LoreReactionRecord, LoreReactionCreate, LoreReactionPatch> & {
    alerts(): Promise<LoreAlertRecord[]>
    raise(alerts: LoreAlertCreate[]): Promise<LoreAlertRecord[]>
    dismiss(ids: string[] | null): Promise<void>
  }
  houseRules: Crud<HouseRuleRecord, HouseRuleCreate, HouseRulePatch>
  overlays: {
    list(): Promise<SpeciesOverlayRecord[]>
    update(id: string, definition: unknown): Promise<SpeciesOverlayRecord>
    delete(id: string): Promise<void>
    import(definitions: unknown[]): Promise<{ saved: SpeciesOverlayRecord[]; replaced: string[] }>
    openPack(): Promise<(OverlayPackResult & { fileName: string }) | null>
    exportPack(id: string): Promise<string | null>
    saveSchema(): Promise<string | null>
  }
  calendarEvents: Crud<CalendarEventRecord, CalendarEventCreate, CalendarEventPatch>
  history: Crud<HistoryEventRecord, HistoryEventCreate, HistoryEventPatch>
  sessions: Crud<SessionRecord, SessionCreate, SessionPatch>
  sessionLog: {
    list(sessionId: string): Promise<SessionLogRecord[]>
    add(input: SessionLogCreate): Promise<SessionLogRecord>
    update(id: string, patch: SessionLogPatch): Promise<SessionLogRecord>
    delete(id: string): Promise<void>
  }
  wiki: Crud<WikiPageRecord, WikiPageCreate, WikiPagePatch>
  creatures: Crud<CreatureRecord, CreatureCreate, CreaturePatch> & {
    duplicate(id: string): Promise<CreatureRecord>
  }
  quests: Crud<QuestRecord, QuestCreate, QuestPatch>
  characters: Crud<CharacterRecord, CharacterCreate, CharacterPatch>
  encounters: Crud<EncounterRecord, EncounterCreate, EncounterPatch>
  tables: Crud<RandomTableRecord, RandomTableCreate, RandomTablePatch>
  loot: Crud<LootItemRecord, LootItemCreate, LootItemPatch>
  trackers: Crud<TrackerRecord, TrackerCreate, TrackerPatch> & {
    tick(from: number, to: number): Promise<TrackerTickResult>
  }
  operations: Crud<OperationRecord, OperationCreate, OperationPatch>
  timeline: {
    info(): Promise<TimelineInfo>
    advance(from: number, to: number): Promise<TrackerTickResult>
    view(time: number): Promise<PastView | null>
    present(): Promise<void>
    revert(time: number, saveAs: string | null): Promise<CampaignInfo>
    save(name: string): Promise<CampaignSaveInfo>
    restore(saveId: string, saveAs: string | null): Promise<CampaignInfo>
    renameSave(saveId: string, name: string): Promise<void>
    deleteSave(saveId: string): Promise<void>
  }
  shops: {
    state(shopId: string): Promise<ShopStateRecord>
    update(shopId: string, patch: ShopStatePatch): Promise<ShopStateRecord>
    restock(shopId: string): Promise<ShopStateRecord>
    transactions(shopId: string): Promise<ShopTransactionRecord[]>
    buy(input: ShopBuyInput): Promise<ShopTradeResult>
    sell(input: ShopSellInput): Promise<ShopTradeResult>
    undo(transactionId: string): Promise<ShopTradeResult>
  }
  gathering: {
    list(): Promise<GatheringFindRecord[]>
    /** Records a find and what was gathered (loot, profession XP) in one go. */
    record(input: GatherInput): Promise<GatherResult>
    undo(id: string): Promise<GatherResult>
    /** Profession XP or field time outside a find (study, searches that found nothing). */
    gain(gains: ProfessionGain[]): Promise<CharacterRecord[]>
  }
  crafting: {
    list(): Promise<CraftingProjectRecord[]>
    /** Starts a project: its materials come out of loot, the check rolled for it is kept. */
    start(input: CraftStartInput): Promise<CraftResult>
    /** Work after the clock moved (blocks of time each, times the crew); finished projects end at once. */
    work(work: { id: string; blocks: number }[]): Promise<CraftResult>
    /** Ends a project now, by its check or the outcome given. */
    finish(id: string, success: boolean | null): Promise<CraftResult>
    update(id: string, patch: CraftPatch): Promise<CraftingProjectRecord>
    /** Takes a project back (cancels an active one): loot, XP and materials as they were. */
    undo(id: string): Promise<CraftResult>
    /** Takes one item apart. */
    salvage(input: CraftSalvageInput): Promise<CraftResult>
  }
  xp: {
    list(): Promise<XpAwardRecord[]>
    award(input: XpAwardCreate): Promise<XpAwardResult>
    undo(id: string): Promise<CharacterRecord[]>
  }
  links: {
    backlinks(ref: EntityRef): Promise<Backlink[]>
    pinsFor(ref: EntityRef, at?: MarkerDate | null): Promise<PinLocation[]>
  }
  portrait: {
    choose(kind: PortraitOwner, id: string): Promise<string | null>
    clear(kind: PortraitOwner, id: string): Promise<void>
  }
}

/** list/create/update/delete over IPC. */
export interface Crud<R, C, P> {
  list(): Promise<R[]>
  create(input: C): Promise<R>
  update(id: string, patch: P): Promise<R>
  delete(id: string): Promise<void>
}

/** Events Main pushes to windows (not part of the invoke contract). */
export const PLAYER_FRAME_EVENT = 'playerView:frame'
export const PLAYER_STATUS_EVENT = 'playerView:status'
export const HOST_CHANGED_EVENT = 'host:changed'
export const HOST_REQUEST_EVENT = 'host:joinRequest'
export const JOIN_CHANGED_EVENT = 'join:changed'
export const JOIN_FRAME_EVENT = 'join:frame'
export const JOIN_INVITE_EVENT = 'join:invite'
export const JOIN_ACK_EVENT = 'join:ack'
export const HOST_ACTION_EVENT = 'host:action'
export const HOST_ACTION_GONE_EVENT = 'host:actionGone'

/** What a joined game's window shows: the frame, the player's own sheet, their controls and what is shared with them. */
export interface JoinedFrame {
  frame: PlayerFrame
  you: PlayerSheet | null
  controls: PlayerControlsView | null
  shared: SharedView[]
}

/** Files of a joined game, served from the player's memory (`rforge-remote://game/<path>`). */
export const REMOTE_SCHEME = 'rforge-remote'
export function remoteAssetUrl(relPath: string): string {
  return `${REMOTE_SCHEME}://game/${relPath.split('/').map(encodeURIComponent).join('/')}`
}

/** Builds the `rforge-asset://` URL for a portable world-relative path. */
export const ASSET_SCHEME = 'rforge-asset'
export function assetUrl(relPath: string): string {
  return `${ASSET_SCHEME}://world/${relPath.split('/').map(encodeURIComponent).join('/')}`
}
