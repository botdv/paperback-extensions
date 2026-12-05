/**
 * Cliente puro de la API web de MANGA Plus (jumpg-webapi.tokyo-cdn.com).
 * Esquema tomado de github.com/luevano/mangoplus (MIT).
 */
import { ProtoMessage } from './protobuf.js'

export const API_URL = 'https://jumpg-webapi.tokyo-cdn.com/api'
export const WEB_URL = 'https://mangaplus.shueisha.co.jp'

export const LANGUAGES = [
  { id: 1, code: 'esp', name: 'Español', flag: '🇪🇸' },
  { id: 0, code: 'eng', name: 'English', flag: '🇬🇧' },
  { id: 2, code: 'fra', name: 'Français', flag: '🇫🇷' },
  { id: 4, code: 'ptb', name: 'Português (BR)', flag: '🇧🇷' },
  { id: 7, code: 'deu', name: 'Deutsch', flag: '🇩🇪' },
  { id: 8, code: 'ita', name: 'Italiano', flag: '🇮🇹' },
  { id: 3, code: 'ind', name: 'Bahasa Indonesia', flag: '🇮🇩' },
  { id: 5, code: 'rus', name: 'Русский', flag: '🇷🇺' },
  { id: 6, code: 'tha', name: 'ภาษาไทย', flag: '🇹🇭' },
  { id: 9, code: 'vie', name: 'Tiếng Việt', flag: '🇻🇳' },
] as const

export type LanguageCode = (typeof LANGUAGES)[number]['code']
export const DEFAULT_LANGUAGE: LanguageCode = 'esp'

export const IMAGE_QUALITIES = ['super_high', 'high', 'low'] as const
export type ImageQuality = (typeof IMAGE_QUALITIES)[number]

export function languageByCode(code: string): (typeof LANGUAGES)[number] {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]
}

export interface Title {
  readonly titleId: number
  readonly name: string
  readonly author: string
  readonly portraitImageUrl: string
  readonly landscapeImageUrl: string
  readonly languageId: number
  /** 1 = nuevo, 2 = actualizado (TitleUpdateStatus). */
  readonly updateStatus: number
  readonly viewCount: number
}

export interface Chapter {
  readonly titleId: number
  readonly chapterId: number
  /** `#1192`, `#ex`… */
  readonly name: string
  readonly subTitle: string
  readonly publishedAt: Date
  readonly chapNum: number
}

export interface TitleDetail {
  readonly title: Title
  readonly imageUrl: string
  readonly overview: string
  readonly nextTimestamp: number
  readonly isSimulReleased: boolean
  /** 8 = completado, 10 = pausa (ReleaseSchedule). */
  readonly releaseSchedule: number
  readonly chapters: Chapter[]
}

export interface MangaPage {
  readonly imageUrl: string
  readonly encryptionKey: string
}

export interface Viewer {
  readonly pages: MangaPage[]
  readonly viewToken: string
}

export class MangaPlusError extends Error {
  override readonly name = 'MangaPlusError'
}

/** Abre el `Response` y devuelve `SuccessResult`, o lanza el error de la API. */
function success(bytes: Uint8Array): ProtoMessage {
  const response = ProtoMessage.decode(bytes)
  const ok = response.message(1)
  if (ok) return ok
  const error = response.message(2)
  if (error) {
    const popups = [error.message(3), error.message(2), ...error.messages(5)].filter((p) => p !== undefined)
    const popup = popups.find((p) => p.string(1) || p.string(2))
    const action = ['', 'no autorizado', 'en mantenimiento', 'no disponible en tu región'][error.number(1)] ?? ''
    throw new MangaPlusError(['MANGA Plus', action, popup?.string(2) || popup?.string(1)].filter(Boolean).join(': '))
  }
  throw new MangaPlusError('MANGA Plus: respuesta vacía')
}

function decodeTitle(m: ProtoMessage): Title {
  return {
    titleId: m.number(1),
    name: m.string(2).trim(),
    author: m.string(3).trim(),
    portraitImageUrl: m.string(4),
    landscapeImageUrl: m.string(5),
    languageId: m.number(7),
    updateStatus: m.number(8),
    viewCount: m.number(6),
  }
}

const CHAPTER_HASH = /^#?\s*(\d+(?:\.\d+)?)/
const CHAPTER_WORD = /(?:chapter|cap[ií]tulo|chapitre|kapitel|capitolo|bab|глава|ตอนที่|chương)\s*(\d+(?:\.\d+)?)/i

export function chapterNumber(name: string, subTitle: string): number {
  const match = CHAPTER_HASH.exec(name.trim()) ?? CHAPTER_WORD.exec(subTitle)
  return match?.[1] ? Number.parseFloat(match[1]) : 0
}

function decodeChapter(m: ProtoMessage): Chapter {
  const name = m.string(3).trim()
  const subTitle = m.string(4).trim()
  return {
    titleId: m.number(1),
    chapterId: m.number(2),
    name,
    subTitle,
    publishedAt: new Date(m.int64(6) * 1000),
    chapNum: chapterNumber(name, subTitle),
  }
}

/** `title_list/allV2`: todas las series en todos los idiomas. */
export function parseAllTitles(bytes: Uint8Array): Title[] {
  const view = success(bytes).message(25)
  if (!view) throw new MangaPlusError('MANGA Plus: falta el listado de series')
  return view.messages(1).flatMap((group) => group.messages(2).map(decodeTitle))
}

/** `title_detailV3`: ficha y capítulos visibles (los primeros y los últimos). */
export function parseTitleDetail(bytes: Uint8Array): TitleDetail {
  const view = success(bytes).message(8)
  const title = view?.message(1)
  if (!view || !title) throw new MangaPlusError('MANGA Plus: falta la ficha de la serie')

  const listed = view.messages(38)
  const grouped = view.messages(28).flatMap((g) => [...g.messages(2), ...g.messages(4)])
  const byId = new Map<number, Chapter>()
  for (const chapter of (listed.length > 0 ? listed : grouped).map(decodeChapter)) byId.set(chapter.chapterId, chapter)

  return {
    title: decodeTitle(title),
    imageUrl: view.string(2),
    overview: view.string(3).trim(),
    nextTimestamp: view.int64(5),
    isSimulReleased: view.bool(14),
    releaseSchedule: view.message(32)?.number(1) ?? 0,
    chapters: [...byId.values()],
  }
}

/** `manga_viewer_v3`: páginas del capítulo con su clave de cifrado. */
export function parseViewer(bytes: Uint8Array): Viewer {
  const viewer = success(bytes).message(10)
  if (!viewer) throw new MangaPlusError('MANGA Plus: falta el visor del capítulo')
  const pages = viewer.messages(1).flatMap((page) => {
    const mangaPage = page.message(1)
    const imageUrl = mangaPage?.string(1) ?? ''
    return mangaPage && imageUrl ? [{ imageUrl, encryptionKey: mangaPage.string(5) }] : []
  })
  return { pages, viewToken: viewer.string(19) }
}

// --- Portada web y ranking ---------------------------------------------------

export interface Banner {
  readonly imageUrl: string
  /** Serie a la que enlaza el banner, si enlaza a una. */
  readonly titleId?: number
}

export interface UpdatedChapter {
  readonly title: Title
  readonly chapterId: number
  readonly chapterName: string
  readonly chapterSubTitle: string
}

export interface TitleList {
  readonly name: string
  readonly titles: Title[]
}

export interface WebHome {
  readonly banners: Banner[]
  /** Últimos capítulos, del más reciente al más antiguo. */
  readonly updates: UpdatedChapter[]
  readonly ranking: Title[][]
  readonly lists: TitleList[]
}

export const RANKING_TYPES = ['hottest', 'trending', 'completed'] as const
export type RankingType = (typeof RANKING_TYPES)[number]

const TITLE_LINK = /\/titles\/(\d+)/

function decodeBanner(m: ProtoMessage): Banner {
  const match = TITLE_LINK.exec(m.message(2)?.string(2) ?? '')
  return { imageUrl: m.string(1), ...(match?.[1] ? { titleId: Number(match[1]) } : {}) }
}

/** Cada grupo del ranking trae la misma serie en varios idiomas. */
function decodeRanking(groups: ProtoMessage[]): Title[][] {
  return groups.map((g) => g.messages(2).map(decodeTitle))
}

/** `web/web_homeV4`: portada de la web (banners, últimos capítulos, ranking y listas). */
export function parseWebHome(bytes: Uint8Array): WebHome {
  const view = success(bytes).message(38)
  if (!view) throw new MangaPlusError('MANGA Plus: falta la portada')
  const updates = view.messages(2).flatMap((group) =>
    group.messages(2).flatMap((original) =>
      original.messages(3).flatMap((updated) => {
        const title = updated.message(1)
        return title
          ? [{ title: decodeTitle(title), chapterId: updated.number(2), chapterName: updated.string(3).trim(), chapterSubTitle: updated.string(4).trim() }]
          : []
      }),
    ),
  )
  return {
    banners: view.messages(1).map(decodeBanner).filter((b) => b.imageUrl),
    updates,
    ranking: decodeRanking(view.messages(3)),
    lists: view.messages(5).map((l) => ({ name: l.string(1).trim(), titles: l.messages(2).map(decodeTitle) })).filter((l) => l.name && l.titles.length > 0),
  }
}

/** `title_list/rankingV2`. */
export function parseRanking(bytes: Uint8Array): Title[][] {
  const view = success(bytes).message(37)
  if (!view) throw new MangaPlusError('MANGA Plus: falta el ranking')
  return decodeRanking(view.messages(3))
}

/** Se queda con la versión de cada serie en el idioma elegido, sin repetir. */
export function pickLanguage<T>(items: readonly T[], languageId: number, titleOf: (item: T) => Title): T[] {
  const seen = new Set<number>()
  return items.filter((item) => {
    const title = titleOf(item)
    if (title.languageId !== languageId || title.titleId === 0 || seen.has(title.titleId)) return false
    seen.add(title.titleId)
    return true
  })
}

/** Del ranking (grupos multiidioma) saca la lista ordenada en un idioma. */
export function rankingInLanguage(groups: readonly Title[][], languageId: number): Title[] {
  return pickLanguage(groups.flatMap((g) => g.filter((t) => t.languageId === languageId).slice(0, 1)), languageId, (t) => t)
}

/** Últimos capítulos de cada serie (solo el más reciente por serie). */
export function latestUpdates(updates: readonly UpdatedChapter[], languageId: number): UpdatedChapter[] {
  return pickLanguage(updates, languageId, (u) => u.title)
}

export const webHomeUrl = (lang: string): string => `${API_URL}/web/web_homeV4?lang=${lang}&clang=eng`
export const rankingUrl = (lang: string, type: RankingType): string => `${API_URL}/title_list/rankingV2?lang=${lang}&type=${type}&clang=eng`

export const allTitlesUrl = (): string => `${API_URL}/title_list/allV2`
export const titleDetailUrl = (titleId: string): string => `${API_URL}/title_detailV3?title_id=${encodeURIComponent(titleId)}&clang=eng`
export const viewerUrl = (chapterId: string, quality: ImageQuality): string =>
  `${API_URL}/manga_viewer_v3?chapter_id=${encodeURIComponent(chapterId)}&split=yes&img_quality=${quality}&clang=eng`
export const titleWebUrl = (titleId: string): string => `${WEB_URL}/titles/${titleId}`

export function titlesInLanguage(titles: readonly Title[], languageId: number): Title[] {
  const seen = new Set<number>()
  return titles
    .filter((t) => t.languageId === languageId && t.titleId !== 0 && !seen.has(t.titleId) && seen.add(t.titleId))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function searchTitles(titles: readonly Title[], query: string): Title[] {
  const needle = normalize(query)
  if (!needle) return [...titles]
  return titles.filter((t) => normalize(t.name).includes(needle) || normalize(t.author).includes(needle))
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export function titleStatus(detail: TitleDetail): 'Ongoing' | 'Completed' | 'Hiatus' {
  if (detail.releaseSchedule === 8 || detail.releaseSchedule === 9) return 'Completed'
  if (detail.releaseSchedule === 10) return 'Hiatus'
  return 'Ongoing'
}

// --- Imágenes cifradas -------------------------------------------------------

/**
 * La clave y el token del visor viajan en el fragmento de la URL de la página
 * (no se envía al servidor) para que el interceptor pueda descifrar la imagen.
 */
export function encodePageUrl(page: MangaPage, viewToken: string): string {
  const params = [`key=${page.encryptionKey}`, viewToken ? `vw=${encodeURIComponent(viewToken)}` : ''].filter(Boolean)
  return page.encryptionKey || viewToken ? `${page.imageUrl}#${params.join('&')}` : page.imageUrl
}

export function decodePageUrl(url: string): { url: string; key: string; viewToken: string } {
  const hash = url.indexOf('#')
  if (hash < 0) return { url, key: '', viewToken: '' }
  const params = new Map(url.slice(hash + 1).split('&').map((pair) => {
    const eq = pair.indexOf('=')
    return eq < 0 ? [pair, ''] : [pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1))]
  }))
  return { url: url.slice(0, hash), key: params.get('key') ?? '', viewToken: params.get('vw') ?? '' }
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new MangaPlusError('MANGA Plus: clave de cifrado no válida')
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

/** Las imágenes van cifradas con XOR usando la clave repetida. */
export function decryptImage(data: Uint8Array, keyHex: string): Uint8Array {
  const key = hexToBytes(keyHex)
  if (key.length === 0) return data
  const out = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) out[i] = data[i]! ^ key[i % key.length]!
  return out
}

/** UUID v4 para la cabecera `Session-Token`, como hace la web. */
export function randomSessionToken(random: () => number = Math.random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16))
  hex[12] = '4'
  hex[16] = (8 + Math.floor(random() * 4)).toString(16)
  const s = hex.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
}
