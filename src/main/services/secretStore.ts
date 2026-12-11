import fs from 'node:fs'
import path from 'node:path'

/** What the store needs from Electron's `safeStorage` (injected so the store can be tested). */
export interface SecretCipher {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(data: Buffer): string
}

/**
 * Keeps one secret (the optional Claude API key) encrypted with the OS keychain
 * (DPAPI on Windows) in the app's user-data folder — never in a world folder or the database.
 * Without OS encryption the key is kept in memory for this session only.
 */
export class SecretStore {
  private memory: string | null = null

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher
  ) {}

  get(): string | null {
    if (this.memory) return this.memory
    try {
      if (!fs.existsSync(this.file) || !this.cipher.isEncryptionAvailable()) return null
      return this.cipher.decryptString(fs.readFileSync(this.file)) || null
    } catch {
      return null
    }
  }

  /** Saves (or with null, forgets) the secret. Returns whether it is stored on disk. */
  set(value: string | null): { persisted: boolean } {
    this.memory = null
    fs.rmSync(this.file, { force: true })
    if (!value) return { persisted: false }
    if (!this.cipher.isEncryptionAvailable()) {
      this.memory = value
      return { persisted: false }
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, this.cipher.encryptString(value), { mode: 0o600 })
    return { persisted: true }
  }

  get persisted(): boolean {
    return !this.memory && fs.existsSync(this.file)
  }
}
