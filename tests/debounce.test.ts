import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDebouncedSaver } from '../src/renderer/lib/debounce'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createDebouncedSaver', () => {
  it('merges patches per key and saves once after the delay', async () => {
    const save = vi.fn(async () => {})
    const saver = createDebouncedSaver<{ a?: number; b?: number }>(save, 300)
    saver.schedule('x', { a: 1 })
    saver.schedule('x', { b: 2 })
    saver.schedule('y', { a: 9 })
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledWith('x', { a: 1, b: 2 })
    expect(save).toHaveBeenCalledWith('y', { a: 9 })
    expect(saver.pending()).toBe(0)
  })

  it('flushes immediately and supports cancel', async () => {
    const save = vi.fn(async () => {})
    const saver = createDebouncedSaver<{ a?: number }>(save, 300)
    saver.schedule('x', { a: 1 })
    saver.schedule('y', { a: 2 })
    saver.cancel('y')
    await saver.flush()
    expect(save).toHaveBeenCalledExactlyOnceWith('x', { a: 1 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('reports save errors', async () => {
    const onError = vi.fn()
    const saver = createDebouncedSaver<{ a?: number }>(async () => Promise.reject(new Error('boom')), 10, onError)
    saver.schedule('x', { a: 1 })
    await vi.advanceTimersByTimeAsync(10)
    expect(onError).toHaveBeenCalledOnce()
  })
})
