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
  findMangaForChapter,
  parseLatestChapters,
  mangaUrl,
  parseChapterPages,
  parseChapters,
  parseMangaDetails,
  parseProjects,
  withPublishDates,
  type LatestChapterItem,
  type ProjectItem,
} from './lib/parsers.js'

/** Tiempo que se reutilizan las páginas de portada y proyectos. */
const CACHE_TTL_MS = 5 * 60 * 1000

interface LatestUpdate {
  readonly chapter: LatestChapterItem
  readonly project: ProjectItem
}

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
    return [
      { id: 'featured', title: 'Novedades', type: DiscoverSectionType.featured },
      { id: 'latest', title: 'Últimos capítulos', type: DiscoverSectionType.chapterUpdates },
      { id: 'projects', title: 'Todas las series', type: DiscoverSectionType.simpleCarousel },
    ]
  }

  async getDiscoverSectionItems(section: DiscoverSection): Promise<PagedResults<DiscoverSectionItem>> {
    switch (section.id) {
      case 'featured': {
        const seen = new Set<string>()
        const items: DiscoverSectionItem[] = []
        for (const { chapter, project } of await this.fetchLatestUpdates()) {
          if (seen.has(project.mangaId)) continue
          seen.add(project.mangaId)
          items.push({
            type: 'featuredCarouselItem',
            mangaId: project.mangaId,
            title: project.title,
            imageUrl: project.imageUrl || chapter.imageUrl,
            supertitle: `Capítulo ${chapter.chapNum}`,
            ...(chapter.subtitle ? { summary: chapter.subtitle } : {}),
          })
        }
        return { items }
      }
      case 'latest':
        return {
          items: (await this.fetchLatestUpdates()).map(({ chapter, project }) => ({
            type: 'chapterUpdatesCarouselItem',
            mangaId: project.mangaId,
            chapterId: chapter.chapterId,
            title: project.title,
            subtitle: chapterSubtitle(chapter),
            imageUrl: project.imageUrl || chapter.imageUrl,
            ...(chapter.publishDate ? { publishDate: chapter.publishDate } : {}),
          })),
        }
      default:
        return {
          items: (await this.fetchProjects()).map((p) => ({
            type: 'simpleCarouselItem',
            mangaId: p.mangaId,
            title: p.title,
            imageUrl: p.imageUrl,
          })),
        }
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
        ...(details.status ? { status: details.status } : {}),
        ...(details.author ? { author: details.author } : {}),
        ...(details.artist ? { artist: details.artist } : {}),
      },
    }
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const parsed = parseChapters(await this.fetchHtml(mangaUrl(sourceManga.mangaId)))
    // La portada aporta la fecha de los capítulos recientes; si falla, se sigue sin ella.
    const latest = await this.fetchCachedHtml(`${BASE_URL}/`).then((html) => parseLatestChapters(html)).catch(() => [])
    const chapters = withPublishDates(parsed, latest)
    return chapters.map((c) => ({
      chapterId: c.chapterId,
      sourceManga,
      chapNum: c.chapNum,
      langCode: LANG_CODE,
      ...(c.title ? { title: c.title } : {}),
      ...(c.publishDate ? { publishDate: c.publishDate } : {}),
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

  private readonly cache = new Map<string, { expires: number; value: Promise<string> }>()

  private async fetchProjects(): Promise<ProjectItem[]> {
    return parseProjects(await this.fetchCachedHtml(`${BASE_URL}/projects`))
  }

  /** Últimos capítulos de la portada, asociados a su serie. */
  private async fetchLatestUpdates(): Promise<LatestUpdate[]> {
    const [html, projects] = await Promise.all([this.fetchCachedHtml(`${BASE_URL}/`), this.fetchProjects()])
    return parseLatestChapters(html).flatMap((chapter) => {
      const project = findMangaForChapter(chapter.chapterId, projects)
      return project ? [{ chapter, project }] : []
    })
  }

  private fetchCachedHtml(url: string): Promise<string> {
    const now = Date.now()
    const hit = this.cache.get(url)
    if (hit && hit.expires > now) return hit.value
    const value = this.fetchHtml(url)
    this.cache.set(url, { expires: now + CACHE_TTL_MS, value })
    value.catch(() => this.cache.delete(url))
    return value
  }

  private async fetchHtml(url: string): Promise<string> {
    const [response, data] = await Application.scheduleRequest({ url, method: 'GET' })
    if (response.status >= 400) throw new Error(`HTTP ${response.status} al pedir ${url}`)
    return Application.arrayBufferToUTF8String(data)
  }
}

function chapterSubtitle(chapter: LatestChapterItem): string {
  return chapter.subtitle ? `Capítulo ${chapter.chapNum} · ${chapter.subtitle}` : `Capítulo ${chapter.chapNum}`
}

export const TCBScans = new TCBScansExtension()
