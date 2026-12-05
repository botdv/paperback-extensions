import { describe, expect, it, vi } from 'vitest'
import { cached, clearCache, type KeyValueStore } from '../src/shared/cache.js'
import { enabledSections, isSectionEnabled, setSectionEnabled } from '../src/TCBScans/lib/settings.js'

function memoryStore(): KeyValueStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    store: async (key, value) => void data.set(key, value),
    retrieve: async (key) => data.get(key),
  }
}

describe('cached', () => {
  it('reutiliza el valor mientras no caduque', async () => {
    const store = memoryStore()
    let time = 0
    const load = vi.fn(async () => `v${time}`)
    expect(await cached(store, 'k', 100, load, () => time)).toBe('v0')
    time = 50
    expect(await cached(store, 'k', 100, load, () => time)).toBe('v0')
    time = 150
    expect(await cached(store, 'k', 100, load, () => time)).toBe('v150')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('usa el valor caducado si la recarga falla', async () => {
    const store = memoryStore()
    await cached(store, 'k', 10, async () => 'viejo', () => 0)
    const value = await cached(store, 'k', 10, async () => { throw new Error('403') }, () => 100)
    expect(value).toBe('viejo')
  })

  it('propaga el error si no hay nada guardado', async () => {
    await expect(cached(memoryStore(), 'k', 10, async () => { throw new Error('403') })).rejects.toThrow('403')
  })

  it('clearCache obliga a recargar', async () => {
    const store = memoryStore()
    const load = vi.fn(async () => 'x')
    await cached(store, 'k', 1_000, load, () => 0)
    await clearCache(store, ['k'])
    await cached(store, 'k', 1_000, load, () => 1)
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('cached con el almacén de Paperback 0.8', () => {
  it('guarda texto JSON y nunca null', async () => {
    const store = memoryStore()
    await cached(store, 'k', 100, async () => ({ a: [1, 2] }), () => 0)
    expect(typeof store.data.get('k')).toBe('string')
    await clearCache(store, ['k'])
    expect(store.data.get('k')).toBe('')
  })

  it('no falla si el almacén rechaza el valor', async () => {
    const store: KeyValueStore = { store: async () => { throw new Error('error 300') }, retrieve: async () => undefined }
    expect(await cached(store, 'k', 100, async () => 'ok')).toBe('ok')
    await expect(clearCache(store, ['k'])).resolves.toBeUndefined()
  })

  it('lee entradas antiguas guardadas como objeto e ignora basura', async () => {
    const store = memoryStore()
    store.data.set('k', { savedAt: 0, value: 'viejo' })
    expect(await cached(store, 'k', 100, async () => 'nuevo', () => 50)).toBe('viejo')
    store.data.set('k', '{no es json')
    expect(await cached(store, 'k', 100, async () => 'nuevo', () => 50)).toBe('nuevo')
  })
})

describe('ajustes de secciones', () => {
  it('activa todas por defecto y respeta lo guardado', async () => {
    const store = memoryStore()
    expect(await enabledSections(store)).toEqual(['featured', 'latest', 'projects'])
    await setSectionEnabled(store, 'latest', false)
    expect(await isSectionEnabled(store, 'latest')).toBe(false)
    expect(await enabledSections(store)).toEqual(['featured', 'projects'])
  })
})
