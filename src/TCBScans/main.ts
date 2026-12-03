import {
  BasicRateLimiter,
  CloudflareError,
  ContentRating,
  CookieStorageInterceptor,
  DiscoverSectionType,
  PaperbackInterceptor,
  type Chapter,
  type ChapterDetails,
  type ChapterProviding,
  type CloudflareBypassRequestProviding,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type DiscoverSectionProviding,
  type Extension,
  type PagedResults,
  type Request,
  type Response,
  type Metadata,
  type SearchQuery,
  type SearchResultItem,
  type SearchResultsProviding,
  type SourceManga,
} from '@paperback/types'

import {
  BASE_URL,
  chapterUrl,
  mangaUrl,
  parseChapterPages,
  parseChapters,
  parseMangaDetails,
  parseProjects,
  type ProjectItem,
} from './lib/parsers.js'

const LANG_CODE = 'en'

class TCBScansInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    request.headers = {
      ...request.headers,
      referer: `${BASE_URL}/`,
      'user-agent': await Application.getDefaultUserAgent(),
    }
    return request
  }

  override async interceptResponse(request: Request, response: Response, data: ArrayBuffer): Promise<ArrayBuffer> {
    if (response.headers['cf-mitigated'] === 'challenge') {
      throw new CloudflareError({ url: request.url, method: request.method })
    }
    return data
  }
}

type TCBScansImplementation = Extension &
  ChapterProviding &
  SearchResultsProviding &
  DiscoverSectionProviding &
  CloudflareBypassRequestProviding

export class TCBScansExtension implements TCBScansImplementation {
  private readonly interceptor = new TCBScansInterceptor('main')
  private readonly cookieStorage = new CookieStorageInterceptor({ storage: 'stateManager' })
  private readonly rateLimiter = new BasicRateLimiter('rateLimiter', {
    numberOfRequests: 4,
    bufferInterval: 1,
    ignoreImages: true,
  })

  async initialise(): Promise<void> {
    this.interceptor.registerInterceptor()
    this.cookieStorage.registerInterceptor()
    this.rateLimiter.registerInterceptor()
  }

  // --- Descubrir -----------------------------------------------------------

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return [{ id: 'projects', title: 'Proyectos', type: DiscoverSectionType.prominentCarousel }]
  }

  async getDiscoverSectionItems(): Promise<PagedResults<DiscoverSectionItem>> {
    const projects = await this.fetchProjects()
    return {
      items: projects.map((p) => ({
        type: 'prominentCarouselItem',
        mangaId: p.mangaId,
        title: p.title,
        imageUrl: p.imageUrl,
      })),
    }
  }

  // --- Búsqueda (filtro local: el sitio no tiene buscador) ----------------

  async getSearchResults(query: SearchQuery<Metadata>): Promise<PagedResults<SearchResultItem>> {
    const needle = query.title.trim().toLowerCase()
    const projects = await this.fetchProjects()
    return {
      items: projects
        .filter((p) => !needle || p.title.toLowerCase().includes(needle))
        .map((p) => ({ mangaId: p.mangaId, title: p.title, imageUrl: p.imageUrl })),
    }
  }

  // --- Serie y capítulos ---------------------------------------------------

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const details = parseMangaDetails(await this.fetchHtml(mangaUrl(mangaId)))
    return {
      mangaId,
      mangaInfo: {
        primaryTitle: details.title,
        secondaryTitles: [],
        thumbnailUrl: details.thumbnailUrl,
        synopsis: details.synopsis,
        contentRating: ContentRating.EVERYONE,
        shareUrl: mangaUrl(mangaId),
      },
    }
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const chapters = parseChapters(await this.fetchHtml(mangaUrl(sourceManga.mangaId)))
    return chapters.map((c) => ({
      chapterId: c.chapterId,
      sourceManga,
      chapNum: c.chapNum,
      langCode: LANG_CODE,
      ...(c.title ? { title: c.title } : {}),
    }))
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const pages = parseChapterPages(await this.fetchHtml(chapterUrl(chapter.chapterId)))
    return { id: chapter.chapterId, mangaId: chapter.sourceManga.mangaId, pages }
  }

  // --- Cloudflare ----------------------------------------------------------

  async cloudflareBypassCompleted(_request: Request, cookies: Cookie[]): Promise<void> {
    for (const cookie of this.cookieStorage.cookies) this.cookieStorage.deleteCookie(cookie)
    for (const cookie of cookies) {
      if (cookie.expires && cookie.expires.getTime() <= Date.now()) continue
      this.cookieStorage.setCookie(cookie)
    }
  }

  // --- Utilidades ----------------------------------------------------------

  private async fetchProjects(): Promise<ProjectItem[]> {
    return parseProjects(await this.fetchHtml(`${BASE_URL}/projects`))
  }

  private async fetchHtml(url: string): Promise<string> {
    const [response, data] = await Application.scheduleRequest({ url, method: 'GET' })
    if (response.status >= 400) throw new Error(`HTTP ${response.status} al pedir ${url}`)
    return Application.arrayBufferToUTF8String(data)
  }
}

export const TCBScans = new TCBScansExtension()
