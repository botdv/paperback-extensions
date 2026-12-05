/**
 * MANGA Plus (Shueisha) para Paperback 0.8: catálogo oficial y gratuito, con
 * One Piece y otras series en español el mismo día que en Japón.
 *
 * La API web responde en protobuf y las páginas llegan cifradas con XOR; la
 * lógica está en `src/MangaPlus/lib` (probada con respuestas reales).
 */
import {
  ContentRating,
  HomeSectionType,
  SourceIntents,
  type Chapter,
  type ChapterDetails,
  type ChapterProviding,
  type DUISection,
  type HomePageSectionsProviding,
  type HomeSection,
  type MangaProviding,
  type PagedResults,
  type PartialSourceManga,
  type Request,
  type Response,
  type SearchRequest,
  type SearchResultsProviding,
  type SourceInfo,
  type SourceManga,
  type SourceStateManager,
} from '@paperback/types'

import {
  DEFAULT_LANGUAGE,
  IMAGE_QUALITIES,
  LANGUAGES,
  RANKING_TYPES,
  WEB_URL,
  allTitlesUrl,
  decodePageUrl,
  decryptImage,
  encodePageUrl,
  languageByCode,
  latestUpdates,
  parseAllTitles,
  parseRanking,
  parseTitleDetail,
  parseViewer,
  parseWebHome,
  pickLanguage,
  randomSessionToken,
  rankingInLanguage,
  rankingUrl,
  searchTitles,
  titleDetailUrl,
  titleStatus,
  titleWebUrl,
  titlesInLanguage,
  viewerUrl,
  webHomeUrl,
  type ImageQuality,
  type RankingType,
  type Title,
} from '../../../src/MangaPlus/lib/api'
import { cached, clearCache } from '../../../src/shared/cache'

const TITLES_KEY = 'cache:titles'
const HOME_TTL_MS = 15 * 60 * 1000
const ROW_LIMIT = 20
const FEATURED_LIMIT = 10
const MAX_LISTS = 4

interface HomeSectionData {
  readonly id: string
  readonly title: string
  readonly type: HomeSectionType
  readonly items: PartialSourceManga[]
}
const TITLES_TTL_MS = 60 * 60 * 1000
const LANGUAGE_KEY = 'language'
const QUALITY_KEY = 'imageQuality'
const QUALITY_LABELS: Record<ImageQuality, string> = { super_high: 'Muy alta', high: 'Alta', low: 'Baja' }

export const MangaPlusInfo: SourceInfo = {
  version: '0.1.2',
  name: 'MANGA Plus',
  icon: 'icon.png',
  author: 'David',
  authorWebsite: 'https://github.com/botdv',
  description: 'Extensión para MANGA Plus de Shueisha (oficial y gratis, en español y otros idiomas).',
  contentRating: ContentRating.EVERYONE,
  websiteBaseURL: WEB_URL,
  language: 'es',
  sourceTags: [],
  intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.SETTINGS_UI,
}

export class MangaPlus implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
  readonly stateManager: SourceStateManager = App.createSourceStateManager()
  private readonly sessionToken = randomSessionToken()

  readonly requestManager = App.createRequestManager({
    requestsPerSecond: 2,
    requestTimeout: 20_000,
    interceptor: {
      interceptRequest: async (request: Request): Promise<Request> => {
        const { viewToken } = decodePageUrl(request.url)
        request.headers = {
          ...(request.headers ?? {}),
          referer: `${WEB_URL}/`,
          origin: WEB_URL,
          'user-agent': await this.requestManager.getDefaultUserAgent(),
          ...(request.url.includes('/api/') ? { 'session-token': this.sessionToken } : {}),
          ...(viewToken ? { 'plus-vw-token': viewToken } : {}),
        }
        return request
      },
      interceptResponse: async (response: Response): Promise<Response> => {
        const { key } = decodePageUrl(response.request?.url ?? '')
        if (!key || !response.rawData) return response
        const bytes = native('leer la imagen', () => App.createByteArray(response.rawData!))
        response.rawData = native('descifrar la imagen', () => App.createRawData({ byteArray: decryptImage(bytes, key) }))
        return response
      },
    },
  })

  getMangaShareUrl(mangaId: string): string {
    return titleWebUrl(mangaId)
  }

  // --- Descubrir -------------------------------------------------------------

  async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
    const layout: [string, string, HomeSectionType][] = [
      ['featured', 'Destacados', HomeSectionType.featured],
      ['latest', 'Últimos capítulos', HomeSectionType.singleRowNormal],
      ['hottest', 'Más populares', HomeSectionType.singleRowLarge],
      ['trending', 'En tendencia', HomeSectionType.singleRowNormal],
    ]
    // Primero las secciones vacías, para que la app pinte la estructura.
    const shells = new Map(layout.map(([id, title, type]) => [id, App.createHomeSection({ id, title, type, items: [], containsMoreItems: false })] as const))
    shells.forEach((section) => sectionCallback(section))

    const sections = await this.homeSections()
    const ids = new Set(sections.map((s) => s.id))
    for (const [id, shell] of shells) {
      // Una sección que no se pudo cargar se queda vacía (la app la oculta).
      if (!ids.has(id)) sectionCallback(shell)
    }
    for (const section of sections) {
      const limit = section.type === HomeSectionType.featured ? FEATURED_LIMIT : ROW_LIMIT
      sectionCallback(App.createHomeSection({
        id: section.id,
        title: section.title,
        type: section.type,
        containsMoreItems: section.items.length > limit,
        items: section.items.slice(0, limit),
      }))
    }
  }

  async getViewMoreItems(homepageSectionId: string): Promise<PagedResults> {
    const section = (await this.homeSections()).find((s) => s.id === homepageSectionId)
    return App.createPagedResults({ results: section?.items ?? [] })
  }

  /** Todas las secciones de Descubrir; cada fuente de datos puede fallar por separado. */
  private async homeSections(): Promise<HomeSectionData[]> {
    const lang = languageByCode(await this.languageCode())
    const ranking = (type: RankingType): Promise<Title[][] | undefined> => this.optional(() =>
      cached(this.stateManager, `cache:ranking:${type}:${lang.code}`, HOME_TTL_MS, async () => parseRanking(await this.fetchBytes(rankingUrl(lang.code, type)))))
    const [home, hottest, trending, completed, titles] = await Promise.all([
      this.optional(() => cached(this.stateManager, `cache:home:${lang.code}`, HOME_TTL_MS, async () => parseWebHome(await this.fetchBytes(webHomeUrl(lang.code))))),
      ranking('hottest'),
      ranking('trending'),
      ranking('completed'),
      this.optional(() => this.fetchTitles()),
    ])

    const byId = new Map((titles ?? []).map((t) => [t.titleId, t]))
    const ranked = (groups: Title[][] | undefined): Title[] => rankingInLanguage(groups ?? [], lang.id)
    const popular = ranked(hottest).length > 0 ? ranked(hottest) : ranked(home?.ranking)

    const banners = (home?.banners ?? []).flatMap((banner) => {
      const title = banner.titleId === undefined ? undefined : byId.get(banner.titleId)
      return title ? [App.createPartialSourceManga({ mangaId: String(title.titleId), title: title.name, image: banner.imageUrl, subtitle: title.author })] : []
    })
    const featured = banners.length > 0
      ? banners
      : popular.filter((t) => t.landscapeImageUrl).map((t) => App.createPartialSourceManga({
        mangaId: String(t.titleId), title: t.name, image: t.landscapeImageUrl, subtitle: t.author,
      }))

    const latest = latestUpdates(home?.updates ?? [], lang.id).map((u) => App.createPartialSourceManga({
      mangaId: String(u.title.titleId),
      title: u.title.name,
      image: u.title.portraitImageUrl,
      subtitle: u.chapterName ? `Cap. ${u.chapterName.replace(/^#/, '')}` : u.chapterSubTitle,
    }))

    const lists = (home?.lists ?? []).slice(0, MAX_LISTS).map((list, i): HomeSectionData => ({
      id: `list-${i}`,
      title: list.name,
      type: HomeSectionType.singleRowNormal,
      items: pickLanguage(list.titles, lang.id, (t) => t).map(toPartial),
    }))

    const sections: HomeSectionData[] = [
      { id: 'featured', title: 'Destacados', type: HomeSectionType.featured, items: featured },
      { id: 'latest', title: 'Últimos capítulos', type: HomeSectionType.singleRowNormal, items: latest },
      { id: 'hottest', title: 'Más populares', type: HomeSectionType.singleRowLarge, items: popular.map(toPartial) },
      { id: 'trending', title: 'En tendencia', type: HomeSectionType.singleRowNormal, items: ranked(trending).map(toPartial) },
      ...lists,
      { id: 'completed', title: 'Completadas', type: HomeSectionType.singleRowNormal, items: ranked(completed).map(toPartial) },
      { id: 'all', title: 'Todas las series', type: HomeSectionType.singleRowNormal, items: (titles ?? []).map(toPartial) },
    ]
    return sections.filter((s) => s.items.length > 0)
  }

  /** Ejecuta una carga y devuelve `undefined` si falla, para no tumbar toda la portada. */
  private async optional<T>(load: () => Promise<T>): Promise<T | undefined> {
    try {
      return await load()
    } catch {
      return undefined
    }
  }

  // --- Búsqueda (local: la API web no tiene buscador) ------------------------

  async getSearchResults(query: SearchRequest): Promise<PagedResults> {
    return App.createPagedResults({ results: searchTitles(await this.fetchTitles(), query.title ?? '').map(toPartial) })
  }

  // --- Serie y capítulos -----------------------------------------------------

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const detail = parseTitleDetail(await this.fetchBytes(titleDetailUrl(mangaId)))
    return App.createSourceManga({
      id: mangaId,
      mangaInfo: App.createMangaInfo({
        titles: [detail.title.name],
        image: detail.imageUrl || detail.title.portraitImageUrl,
        author: detail.title.author,
        artist: detail.title.author,
        desc: detail.overview,
        status: titleStatus(detail),
        hentai: false,
      }),
    })
  }

  async getChapters(mangaId: string): Promise<Chapter[]> {
    const detail = parseTitleDetail(await this.fetchBytes(titleDetailUrl(mangaId)))
    const flag = LANGUAGES.find((l) => l.id === detail.title.languageId)?.flag ?? '🇬🇧'
    const chapters = [...detail.chapters].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime() || a.chapNum - b.chapNum)
    return chapters.map((c, index) => App.createChapter({
      id: String(c.chapterId),
      chapNum: c.chapNum,
      name: c.subTitle || c.name,
      langCode: flag,
      time: c.publishedAt,
      sortingIndex: index,
    }))
  }

  async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
    const quality = await this.imageQuality()
    const viewer = parseViewer(await this.fetchBytes(viewerUrl(chapterId, quality)))
    return App.createChapterDetails({
      id: chapterId,
      mangaId,
      pages: viewer.pages.map((page) => encodePageUrl(page, viewer.viewToken)),
    })
  }

  // --- Ajustes ---------------------------------------------------------------

  async getSourceMenu(): Promise<DUISection> {
    return App.createDUISection({
      id: 'main',
      header: 'Ajustes',
      isHidden: false,
      rows: async () => [
        App.createDUISelect({
          id: 'language',
          label: 'Idioma',
          options: LANGUAGES.map((l) => l.code),
          allowsMultiselect: false,
          labelResolver: async (code: string) => languageByCode(code).name,
          value: App.createDUIBinding({
            get: async () => [await this.languageCode()],
            set: async (value: unknown) => {
              const [code] = Array.isArray(value) ? value : [value]
              await this.stateManager.store(LANGUAGE_KEY, typeof code === 'string' ? code : DEFAULT_LANGUAGE)
            },
          }),
        }),
        App.createDUISelect({
          id: 'quality',
          label: 'Calidad de imagen',
          options: [...IMAGE_QUALITIES],
          allowsMultiselect: false,
          labelResolver: async (q: string) => QUALITY_LABELS[q as ImageQuality] ?? q,
          value: App.createDUIBinding({
            get: async () => [await this.imageQuality()],
            set: async (value: unknown) => {
              const [q] = Array.isArray(value) ? value : [value]
              await this.stateManager.store(QUALITY_KEY, IMAGE_QUALITIES.find((x) => x === q) ?? 'super_high')
            },
          }),
        }),
        App.createDUIButton({
          id: 'clear-cache',
          label: 'Vaciar caché',
          onTap: () => clearCache(this.stateManager, [
            TITLES_KEY,
            ...LANGUAGES.flatMap((l) => [`cache:home:${l.code}`, ...RANKING_TYPES.map((t) => `cache:ranking:${t}:${l.code}`)]),
          ]),
        }),
      ],
    })
  }

  // --- Utilidades ------------------------------------------------------------

  private async languageCode(): Promise<string> {
    const value = await this.stateManager.retrieve(LANGUAGE_KEY)
    return typeof value === 'string' && LANGUAGES.some((l) => l.code === value) ? value : DEFAULT_LANGUAGE
  }

  private async imageQuality(): Promise<ImageQuality> {
    const value = await this.stateManager.retrieve(QUALITY_KEY)
    return IMAGE_QUALITIES.find((q) => q === value) ?? 'super_high'
  }

  /** Series del idioma elegido (el listado completo se guarda una hora). */
  private async fetchTitles(): Promise<Title[]> {
    const all = await cached(this.stateManager, TITLES_KEY, TITLES_TTL_MS, async () => parseAllTitles(await this.fetchBytes(allTitlesUrl())))
    return titlesInLanguage(all, languageByCode(await this.languageCode()).id)
  }

  private async fetchBytes(url: string): Promise<Uint8Array> {
    let response: Response
    try {
      response = await this.requestManager.schedule(App.createRequest({ url, method: 'GET' }), 1)
    } catch (error) {
      throw new Error(`MANGA Plus: falló la petición a ${url.split('?')[0]} (${describe(error)})`)
    }
    if (response.status >= 400) throw new Error(`MANGA Plus: HTTP ${response.status}`)
    const rawData = response.rawData
    if (!rawData) throw new Error('MANGA Plus: la app no devolvió los datos binarios de la respuesta')
    return native('leer la respuesta', () => App.createByteArray(rawData))
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Ejecuta una llamada nativa y, si falla, deja claro cuál fue. */
function native<T>(what: string, fn: () => T): T {
  try {
    return fn()
  } catch (error) {
    throw new Error(`MANGA Plus: no se pudo ${what} (${describe(error)})`)
  }
}

function toPartial(t: Title): PartialSourceManga {
  return App.createPartialSourceManga({ mangaId: String(t.titleId), title: t.name, image: t.portraitImageUrl, subtitle: t.author })
}
