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

function isEntry<T>(raw: unknown): raw is Entry<T> {
  return typeof raw === 'object' && raw !== null && typeof (raw as Entry<T>).savedAt === 'number' && 'value' in raw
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
  const entry = isEntry<T>(raw) ? raw : undefined
  if (entry && now() - entry.savedAt < ttlMs) return entry.value

  try {
    const value = await load()
    await store.store(key, { savedAt: now(), value } satisfies Entry<T>)
    return value
  } catch (error) {
    if (entry) return entry.value
    throw error
  }
}

/** Invalida las claves indicadas. */
export async function clearCache(store: KeyValueStore, keys: readonly string[]): Promise<void> {
  await Promise.all(keys.map((key) => store.store(key, null)))
}
