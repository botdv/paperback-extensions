/**
 * Caché con caducidad sobre un almacén clave-valor asíncrono
 * (`SourceStateManager` en Paperback 0.8, un `Map` en los tests).
 */
export interface KeyValueStore {
  store(key: string, value: unknown): Promise<void>
  retrieve(key: string): Promise<unknown>
}

interface Entry<T> {
  readonly savedAt: number
  readonly value: T
}

function readEntry<T>(raw: unknown): Entry<T> | undefined {
  let value = raw
  if (typeof raw === 'string') {
    if (!raw) return undefined
    try {
      value = JSON.parse(raw)
    } catch {
      return undefined
    }
  }
  if (typeof value !== 'object' || value === null) return undefined
  const entry = value as Entry<T>
  return typeof entry.savedAt === 'number' && 'value' in entry ? entry : undefined
}

/**
 * Devuelve el valor guardado si tiene menos de `ttlMs`; si no, lo recarga.
 * Si la recarga falla y hay un valor caducado, se usa ese en lugar de fallar.
 */
export async function cached<T>(
  store: KeyValueStore,
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const raw = await store.retrieve(key).catch(() => undefined)
  const entry = readEntry<T>(raw)
  if (entry && now() - entry.savedAt < ttlMs) return entry.value

  try {
    const value = await load()
    // Se guarda como texto JSON: el almacén nativo de Paperback 0.8 rechaza
    // `null` y algunos objetos anidados (PaperbackError 300). Si guardar
    // falla, la petición no debe fallar por ello.
    await store.store(key, JSON.stringify({ savedAt: now(), value } satisfies Entry<T>)).catch(() => undefined)
    return value
  } catch (error) {
    if (entry) return entry.value
    throw error
  }
}

/** Invalida las claves indicadas (con cadena vacía: el almacén no admite `null`). */
export async function clearCache(store: KeyValueStore, keys: readonly string[]): Promise<void> {
  await Promise.all(keys.map((key) => store.store(key, '').catch(() => undefined)))
}
