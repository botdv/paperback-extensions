/**
 * Versión para Paperback 0.8 (la de la App Store). Reutiliza los parsers de
 * `src/TCBScans/lib`, compartidos con la versión 0.9.
 */
import {
  ContentRating,
  HomeSectionType,
  SourceIntents,
  type Chapter,
  type ChapterDetails,
  type ChapterProviding,
  type CloudflareBypassRequestProviding,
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
} from '@paperback/types'

import {
  BASE_URL,
  chapterUrl,
  mangaUrl,
  parseChapterPages,
  parseChapters,
  parseMangaDetails,
  parseProjects,
} from '../../../src/TCBScans/lib/parsers'

export const TCBScansInfo: SourceInfo = {
  version: '0.1.0',
  name: 'TCB Scans',
  icon: 'icon.png',
  author: 'David',
  authorWebsite: 'https://github.com/botdv',
  description: 'Extensión para tcbonepiecechapters.com (One Piece, Jujutsu Kaisen y más).',
  contentRating: ContentRating.EVERYONE,
  websiteBaseURL: BASE_URL,
  language: 'en',
  sourceTags: [],
  intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED,
}

export class TCBScans
implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding, CloudflareBypassRequestProviding {
  readonly requestManager = App.createRequestManager({
    requestsPerSecond: 4,
    requestTimeout: 20_000,
    interceptor: {
      interceptRequest: async (request: Request): Promise<Request> => {
        request.headers = {
          ...(request.headers ?? {}),
          referer: `${BASE_URL}/`,
          'user-agent': await this.requestManager.getDefaultUserAgent(),
        }
        return request
      },
      interceptResponse: async (response: Response): Promise<Response> => response,
    },
  })

  getMangaShareUrl(mangaId: string): string {
    return mangaUrl(mangaId)
  }

  async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
    sectionCallback(App.createHomeSection({
      id: 'projects',
      title: 'Proyectos',
      type: HomeSectionType.singleRowNormal,
      items: await this.fetchProjects(),
      containsMoreItems: false,
    }))
  }

  async getViewMoreItems(): Promise<PagedResults> {
    return App.createPagedResults({ results: [] })
  }

  async getSearchResults(query: SearchRequest): Promise<PagedResults> {
    const needle = (query.title ?? '').trim().toLowerCase()
    const projects = await this.fetchProjects()
    return App.createPagedResults({
      results: projects.filter((p) => !needle || p.title.toLowerCase().includes(needle)),
    })
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const details = parseMangaDetails(await this.fetchHtml(mangaUrl(mangaId)))
    return App.createSourceManga({
      id: mangaId,
      mangaInfo: App.createMangaInfo({
        titles: [details.title],
        image: details.thumbnailUrl,
        desc: details.synopsis,
        status: 'Ongoing',
        hentai: false,
      }),
    })
  }

  async getChapters(mangaId: string): Promise<Chapter[]> {
    const chapters = parseChapters(await this.fetchHtml(mangaUrl(mangaId)))
    return chapters.map((c, index) => App.createChapter({
      id: c.chapterId,
      chapNum: c.chapNum,
      name: c.title,
      langCode: '🇬🇧',
      sortingIndex: chapters.length - index,
    }))
  }

  async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
    const pages = parseChapterPages(await this.fetchHtml(chapterUrl(chapterId)))
    return App.createChapterDetails({ id: chapterId, mangaId, pages })
  }

  async getCloudflareBypassRequestAsync(): Promise<Request> {
    return App.createRequest({
      url: BASE_URL,
      method: 'GET',
      headers: {
        referer: `${BASE_URL}/`,
        'user-agent': await this.requestManager.getDefaultUserAgent(),
      },
    })
  }

  private async fetchProjects(): Promise<PartialSourceManga[]> {
    const projects = parseProjects(await this.fetchHtml(`${BASE_URL}/projects`))
    return projects.map((p) => App.createPartialSourceManga({ mangaId: p.mangaId, title: p.title, image: p.imageUrl }))
  }

  private async fetchHtml(url: string): Promise<string> {
    const response = await this.requestManager.schedule(App.createRequest({ url, method: 'GET' }), 1)
    if (response.status === 403 || response.status === 503) {
      throw new Error('Cloudflare: abre la extensión en el navegador desde Ajustes para pasar la verificación.')
    }
    if (response.status >= 400) throw new Error(`HTTP ${response.status} al pedir ${url}`)
    return response.data ?? ''
  }
}
