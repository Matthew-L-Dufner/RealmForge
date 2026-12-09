import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'
import { runMigrations } from './migrate'

export type CampaignDb = BetterSQLite3Database<typeof schema>

export interface DbHandle {
  sqlite: Database.Database
  db: CampaignDb
}

/** Opens (creating if needed) a campaign database and brings its schema up to date. */
export function openDatabase(file: string): DbHandle {
  const sqlite = new Database(file)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 3000')
  runMigrations(sqlite)
  return { sqlite, db: drizzle(sqlite, { schema }) }
}

/**
 * Holds the single active campaign connection. Opening a new campaign always
 * closes the previous connection first (campaign isolation).
 */
class ConnectionManager {
  private handle: DbHandle | null = null

  open(file: string): DbHandle {
    this.close()
    this.handle = openDatabase(file)
    return this.handle
  }

  close(): void {
    if (!this.handle) return
    try {
      this.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
    } catch {
      /* ignore — closing anyway */
    }
    this.handle.sqlite.close()
    this.handle = null
  }

  get db(): CampaignDb {
    if (!this.handle) throw new Error('No campaign is open')
    return this.handle.db
  }

  get sqlite(): Database.Database {
    if (!this.handle) throw new Error('No campaign is open')
    return this.handle.sqlite
  }

  get isOpen(): boolean {
    return this.handle !== null
  }
}

export const connection = new ConnectionManager()
