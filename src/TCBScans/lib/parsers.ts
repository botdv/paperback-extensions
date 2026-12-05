/**
 * Extracción de datos de tcbonepiecechapters.com.
 *
 * Funciones puras (HTML -> datos) para poder probarlas sin la app.
 * Los selectores priorizan patrones de URL (/mangas/, /chapters/) sobre clases
 * de Tailwind, que cambian con más facilidad.
 */
import { knownCredits } from './credits.js'
import { attr, parseHtml, selectAll, selectOne, textContent, type HtmlElement } from './html.js'

export const BASE_URL = 'https://tcbonepiecechapters.com'

export interface ProjectItem {
  /** `{id}/{slug}`, p. ej. `5/one-piece`. */
  readonly mangaId: string
  readonly title: string
  readonly imageUrl: string
}

export type MangaStatus = 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled'

export interface MangaDetails {
  readonly title: string
  readonly thumbnailUrl: string
  readonly synopsis: string
  readonly author?: string
  readonly artist?: string
  readonly status?: MangaStatus
}

export interface ChapterItem {
  /** `{id}/{slug}`, p. ej. `8014/one-piece-chapter-1200`. */
  readonly chapterId: string
  readonly chapNum: number
  readonly title: string
  readonly publishDate?: Date
}

const MANGA_PATH = /\/mangas\/(\d+\/[^/?#]+)/
const CHAPTER_PATH = /\/chapters\/(\d+\/[^/?#]+)/
const CHAPTER_NUMBER = /chapter\s*(\d+(?:\.\d+)?)/i
const MONTH_NAME =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?'
const RELATIVE_DATE = '(an?|\\d+)\\s+(second|minute|hour|day|week|month|year)s?\\s+ago'
/** Fragmentos de fecha que se quitan de los subtítulos. */
const DATE_TEXT = new RegExp(
  `\\s*(?:\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b${MONTH_NAME}\\s+\\d{1,2},?\\s+\\d{4}\\b|\\b${RELATIVE_DATE}\\b|\\byesterday\\b)\\s*`,
  'gi',
)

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

  const text = textContent(header)
  const credits = knownCredits(title.trim())
  const author = labelledValue(text, 'author') ?? credits?.author
  const artist = labelledValue(text, 'artist') ?? credits?.artist
  const status = parseStatus(labelledValue(text, 'status') ?? '')

  return {
    title: title.trim(),
    thumbnailUrl,
    synopsis,
    ...(author ? { author } : {}),
    ...(artist ? { artist } : {}),
    ...(status ? { status } : {}),
  }
}

const LABELS = ['author', 'authors', 'artist', 'artists', 'status', 'genres', 'genre', 'type', 'released']

/** Valor tras una etiqueta tipo `Author: Eiichiro Oda`, hasta la siguiente etiqueta. */
function labelledValue(text: string, label: string): string | undefined {
  const match = new RegExp(`\\b${label}s?\\s*:\\s*(.+)`, 'i').exec(text)
  if (!match?.[1]) return undefined
  const next = new RegExp(`\\s(?:${LABELS.join('|')})\\s*:`, 'i').exec(match[1])
  const value = (next ? match[1].slice(0, next.index) : match[1]).trim()
  return value || undefined
}

export function parseStatus(value: string): MangaStatus | undefined {
  const v = value.toLowerCase()
  if (/ongoing|publishing|en curso/.test(v)) return 'Ongoing'
  if (/complete|finished|finalizad/.test(v)) return 'Completed'
  if (/hiatus|pausa/.test(v)) return 'Hiatus'
  if (/cancel|dropped/.test(v)) return 'Cancelled'
  return undefined
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const RELATIVE_UNITS: Record<string, number> = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 7 * 86_400_000,
  month: 30 * 86_400_000,
  year: 365 * 86_400_000,
}

/**
 * Busca una fecha en un texto: `2026-11-27`, `Nov 27, 2026` o `3 days ago`.
 * Las fechas absolutas se interpretan en UTC.
 */
export function parseDate(text: string, now: Date = new Date()): Date | undefined {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text)
  if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])))

  const named = new RegExp(`\\b(${MONTH_NAME})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'i').exec(text)
  const month = named ? MONTHS.indexOf((named[1] ?? '').slice(0, 3).toLowerCase()) : -1
  if (named && month >= 0) return new Date(Date.UTC(Number(named[3]), month, Number(named[2])))

  const relative = new RegExp(`\\b${RELATIVE_DATE}\\b`, 'i').exec(text)
  if (relative?.[1] && relative[2]) {
    const amount = /^an?$/i.test(relative[1]) ? 1 : Number(relative[1])
    return new Date(now.getTime() - amount * (RELATIVE_UNITS[relative[2].toLowerCase()] ?? 0))
  }
  if (/\byesterday\b/i.test(text)) return new Date(now.getTime() - RELATIVE_UNITS.day!)
  return undefined
}

/**
 * Lista de capítulos de una serie. El número de capítulo se toma del texto o del
 * slug: el id numérico de la URL NO es el número de capítulo.
 */
export function parseChapters(html: string, now: Date = new Date()): ChapterItem[] {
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

    const publishDate = parseDate(fullText, now)
    if (publishDate && title) title = title.replace(DATE_TEXT, '').trim()

    chapters.set(chapterId, { chapterId, chapNum, title, ...(publishDate ? { publishDate } : {}) })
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

export interface LatestChapterItem {
  readonly chapterId: string
  readonly chapNum: number
  /** Título del enlace, p. ej. `One Piece Chapter 1200`. */
  readonly heading: string
  readonly subtitle: string
  readonly imageUrl: string
  readonly publishDate?: Date
}


/**
 * Devuelve, para cada capítulo enlazado, el elemento más pequeño que solo
 * contiene enlaces a ese capítulo (la "tarjeta" del capítulo).
 */
function chapterCards(doc: HtmlElement): Map<string, HtmlElement> {
  const cards = new Map<string, HtmlElement>()
  const visit = (element: HtmlElement): Set<string> => {
    const ids = new Set<string>()
    const own = element.tag === 'a' ? chapterIdFromHref(attr(element, 'href')) : undefined
    if (own) ids.add(own)
    const childSets: [HtmlElement, Set<string>][] = []
    for (const child of element.children) {
      if (child.type !== 'element') continue
      const childIds = visit(child)
      childSets.push([child, childIds])
      childIds.forEach((id) => ids.add(id))
    }
    if (ids.size > 1) {
      // Este elemento agrupa varios capítulos: sus hijos con uno solo son tarjetas.
      for (const [child, childIds] of childSets) {
        const [only] = childIds
        if (childIds.size === 1 && only && !cards.has(only)) cards.set(only, child)
      }
    }
    return ids
  }
  const rootIds = visit(doc)
  // Página con un único capítulo: la tarjeta es el documento.
  const [only] = rootIds
  if (rootIds.size === 1 && only && !cards.has(only)) cards.set(only, doc)
  return cards
}

/** Últimos capítulos publicados (portada del sitio). */
export function parseLatestChapters(html: string, now: Date = new Date()): LatestChapterItem[] {
  const doc = parseHtml(html)
  const items: LatestChapterItem[] = []

  for (const [chapterId, card] of chapterCards(doc)) {
    const links = selectAll(card, 'a[href*=/chapters/]')
    const heading = links.map(textContent).find(Boolean)
      ?? (attr(selectOne(card, 'img'), 'alt') ?? '').replace(/\s+/g, ' ').trim()
    const numberMatch = CHAPTER_NUMBER.exec(heading) ?? CHAPTER_NUMBER.exec((chapterId.split('/')[1] ?? '').replace(/-/g, ' '))
    if (!numberMatch?.[1]) continue

    const text = textContent(card)
    const publishDate = parseDate(text, now)
    const subtitle = text.replace(heading, '').replace(DATE_TEXT, ' ').replace(/\s+/g, ' ').trim()

    items.push({
      chapterId,
      chapNum: Number.parseFloat(numberMatch[1]),
      heading,
      subtitle,
      imageUrl: imageSource(selectOne(card, 'img')),
      ...(publishDate ? { publishDate } : {}),
    })
  }
  return items
}

/**
 * Asocia un capítulo a su serie comparando slugs:
 * `8014/one-piece-chapter-1200` -> `5/one-piece`. Gana el slug más largo.
 */
export function findMangaForChapter(chapterId: string, projects: readonly ProjectItem[]): ProjectItem | undefined {
  const chapterSlug = chapterId.split('/')[1] ?? ''
  let best: ProjectItem | undefined
  let bestLength = 0
  for (const project of projects) {
    const slug = project.mangaId.split('/')[1] ?? ''
    if (slug.length > bestLength && (chapterSlug === slug || chapterSlug.startsWith(`${slug}-`))) {
      best = project
      bestLength = slug.length
    }
  }
  return best
}

/**
 * Completa las fechas que falten en la lista de capítulos con las de la portada
 * (la portada sí muestra la fecha de los capítulos recientes).
 */
export function withPublishDates(chapters: readonly ChapterItem[], latest: readonly LatestChapterItem[]): ChapterItem[] {
  const dates = new Map(latest.flatMap((c) => (c.publishDate ? [[c.chapterId, c.publishDate] as const] : [])))
  return chapters.map((c) => {
    const date = c.publishDate ?? dates.get(c.chapterId)
    return date ? { ...c, publishDate: date } : c
  })
}
