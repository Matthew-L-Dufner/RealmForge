/**
 * Keyed, patch-merging debounced saver used for auto-save over IPC.
 * Multiple patches for the same key inside the window are merged and sent once.
 */
export interface DebouncedSaver<P extends object> {
  schedule(key: string, patch: P): void
  flush(key?: string): Promise<void>
  cancel(key: string): void
  pending(): number
}

export function createDebouncedSaver<P extends object>(
  save: (key: string, patch: P) => Promise<unknown>,
  delayMs = 400,
  onError?: (err: unknown) => void
): DebouncedSaver<P> {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const patches = new Map<string, P>()

  const run = async (key: string) => {
    const timer = timers.get(key)
    if (timer) clearTimeout(timer)
    timers.delete(key)
    const patch = patches.get(key)
    patches.delete(key)
    if (!patch) return
    try {
      await save(key, patch)
    } catch (err) {
      onError?.(err)
    }
  }

  return {
    schedule(key, patch) {
      patches.set(key, { ...(patches.get(key) ?? ({} as P)), ...patch })
      const existing = timers.get(key)
      if (existing) clearTimeout(existing)
      timers.set(
        key,
        setTimeout(() => void run(key), delayMs)
      )
    },
    async flush(key) {
      if (key !== undefined) return run(key)
      await Promise.all([...patches.keys()].map(run))
    },
    cancel(key) {
      const t = timers.get(key)
      if (t) clearTimeout(t)
      timers.delete(key)
      patches.delete(key)
    },
    pending() {
      return patches.size
    }
  }
}
