import type { KeyValueStore } from '../../shared/cache.js'

export type SectionId = 'featured' | 'latest' | 'projects'

export const SECTIONS: readonly { readonly id: SectionId; readonly title: string }[] = [
  { id: 'featured', title: 'Novedades' },
  { id: 'latest', title: 'Últimos capítulos' },
  { id: 'projects', title: 'Todas las series' },
]

const sectionKey = (id: SectionId): string => `section:${id}`

/** Por defecto todas las secciones están activas. */
export async function isSectionEnabled(store: KeyValueStore, id: SectionId): Promise<boolean> {
  const value = await store.retrieve(sectionKey(id)).catch(() => undefined)
  return typeof value === 'boolean' ? value : true
}

export async function setSectionEnabled(store: KeyValueStore, id: SectionId, enabled: boolean): Promise<void> {
  await store.store(sectionKey(id), enabled)
}

export async function enabledSections(store: KeyValueStore): Promise<SectionId[]> {
  const flags = await Promise.all(SECTIONS.map(({ id }) => isSectionEnabled(store, id)))
  return SECTIONS.filter((_, i) => flags[i]).map(({ id }) => id)
}
