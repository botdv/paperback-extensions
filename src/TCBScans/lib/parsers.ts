/**
 * Extracción de datos de tcbonepiecechapters.com.
 *
 * Funciones puras (HTML -> datos) para poder probarlas sin la app.
 * Los selectores priorizan patrones de URL (/mangas/, /chapters/) sobre clases
 * de Tailwind, que cambian con más facilidad.
 */
import { attr, parseHtml, selectAll, selectOne, textContent, type HtmlElement } from './html.js'

export const BASE_URL = 'https://tcbonepiecechapters.com'

export interface ProjectItem {
  /** `{id}/{slug}`, p. ej. `5/one-piece`. */
  readonly mangaId: string
  readonly title: string
  readonly imageUrl: string
}

export interface MangaDetails {
  readonly title: string
  readonly thumbnailUrl: string
  readonly synopsis: string
}

export interface ChapterItem {
  /** `{id}/{slug}`, p. ej. `8014/one-piece-chapter-1200`. */
  readonly chapterId: string
  readonly chapNum: number
  readonly title: string
}

const MANGA_PATH = /\/mangas\/(\d+\/[^/?#]+)/
const CHAPTER_PATH = /\/chapters\/(\d+\/[^/?#]+)/
const CHAPTER_NUMBER = /chapter\s*(\d+(?:\.\d+)?)/i

export function absoluteUrl(src: string | undefined): string {
  const value = (src ?? '').trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('//')) return `https:${value}`
  return `${BASE_URL}/${value.replace(/^\/+/, '')}`
}

export const mangaUrl = (mangaId: string): string => `${BASE_URL}/mangas/${mangaId}`
export const chapterUrl = (chapterId: string): string => `${BASE_URL}/chapters/${chapterId}`

export function mangaIdFromHref(href: string | undefined): string | undefined {
  return MANGA_PATH.exec(href ?? '')?.[1]
}

export function chapterIdFromHref(href: string | undefined): string | undefined {
  return CHAPTER_PATH.exec(href ?? '')?.[1]
}

function imageSource(img: HtmlElement | undefined): string {
  return absoluteUrl(attr(img, 'data-src') ?? attr(img, 'src'))
}

function metaContent(doc: HtmlElement, property: string): string {
  const meta = selectOne(doc, `meta[property=${property}], meta[name=${property}]`)
  return (attr(meta, 'content') ?? '').trim()
}

/** Listado de series de `/projects`. */
export function parseProjects(html: string): ProjectItem[] {
  const doc = parseHtml(html)
  const byId = new Map<string, { title: string; imageUrl: string }>()

  for (const link of selectAll(doc, 'a[href*=/mangas/]')) {
    const mangaId = mangaIdFromHref(attr(link, 'href'))
    if (!mangaId) continue
    const entry = byId.get(mangaId) ?? { title: '', imageUrl: '' }
    const img = selectOne(link, 'img')
    if (img && !entry.imageUrl) entry.imageUrl = imageSource(img)
    const text = textContent(link)
    if (text && !entry.title) entry.title = text
    else if (!entry.title && img) entry.title = (attr(img, 'alt') ?? '').trim()
    byId.set(mangaId, entry)
  }

  return [...byId.entries()]
    .filter(([, entry]) => entry.title)
    .map(([mangaId, entry]) => ({ mangaId, ...entry }))
}

/** Cabecera de la página de una serie (`/mangas/{id}/{slug}`). */
export function parseMangaDetails(html: string): MangaDetails {
  const doc = parseHtml(html)
  const header = selectOne(doc, 'div.order-1') ?? doc

  const title = textContent(selectOne(header, 'h1'))
    || metaContent(doc, 'og:title')
    || textContent(selectOne(doc, 'title')).replace(/\s*[|-]\s*TCB Scans.*$/i, '')

  const thumbnailUrl = imageSource(selectOne(header, 'img')) || absoluteUrl(metaContent(doc, 'og:image'))
  const synopsis = textContent(selectOne(header, 'p')) || metaContent(doc, 'description')

  return { title: title.trim(), thumbnailUrl, synopsis }
}

/**
 * Lista de capítulos de una serie. El número de capítulo se toma del texto o del
 * slug: el id numérico de la URL NO es el número de capítulo.
 */
export function parseChapters(html: string): ChapterItem[] {
  const doc = parseHtml(html)
  const chapters = new Map<string, ChapterItem>()

  for (const link of selectAll(doc, 'a[href*=/chapters/]')) {
    const href = attr(link, 'href')
    const chapterId = chapterIdFromHref(href)
    if (!chapterId || chapters.has(chapterId)) continue

    // Estructura habitual: <div class="font-bold">One Piece Chapter 1200</div>
    // seguido de <div class="text-gray-500">Subtítulo</div>.
    const heading = textContent(selectOne(link, 'div.font-bold'))
    const subtitle = textContent(selectOne(link, '.text-gray-500'))
    const fullText = textContent(link)
    const slug = chapterId.split('/')[1] ?? ''

    const numberMatch = CHAPTER_NUMBER.exec(heading || fullText) ?? CHAPTER_NUMBER.exec(slug.replace(/-/g, ' '))
    const chapNum = numberMatch?.[1] ? Number.parseFloat(numberMatch[1]) : Number.NaN
    if (!Number.isFinite(chapNum)) continue

    let title = subtitle
    if (!title && numberMatch && fullText) {
      // Sin elementos separados: el subtítulo es lo que sigue a "Chapter N".
      const after = fullText.slice(fullText.search(CHAPTER_NUMBER) + numberMatch[0].length).trim()
      title = after
    }

    chapters.set(chapterId, { chapterId, chapNum, title })
  }

  return [...chapters.values()]
}

/** URLs de las páginas de un capítulo (`/chapters/{id}/{slug}`). */
export function parseChapterPages(html: string): string[] {
  const doc = parseHtml(html)
  let images = selectAll(doc, 'picture img, .image-container img')
  if (images.length === 0) {
    // Alternativa: imágenes cuyo alt sigue el patrón "... Page N".
    images = selectAll(doc, 'img').filter((img) => /\bpage\s*\d+/i.test(attr(img, 'alt') ?? ''))
  }
  const pages = images.map(imageSource).filter(Boolean)
  return [...new Set(pages)]
}
