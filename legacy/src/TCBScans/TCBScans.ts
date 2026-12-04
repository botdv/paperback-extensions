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
  findMangaForChapter,
  mangaUrl,
  parseChapterPages,
  parseChapters,
  parseLatestChapters,
  parseMangaDetails,
  parseProjects,
  type ProjectItem,
} from '../../../src/TCBScans/lib/parsers'

export const TCBScansInfo: SourceInfo = {
  version: '0.2.3',
  name: 'TCB Scans',
  icon: 'logo.png',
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
    const sections = [
      App.createHomeSection({ id: 'featured', title: 'Novedades', type: HomeSectionType.featured, containsMoreItems: false }),
      App.createHomeSection({ id: 'latest', title: 'Últimos capítulos', type: HomeSectionType.singleRowNormal, containsMoreItems: false }),
      App.createHomeSection({ id: 'projects', title: 'Todas las series', type: HomeSectionType.singleRowNormal, containsMoreItems: false }),
    ]
    // Primero se muestran vacías y luego se rellenan.
    sections.forEach(sectionCallback)
    const [featured, latest, projects] = sections as [HomeSection, HomeSection, HomeSection]

    const [homeHtml, projectList] = await Promise.all([this.fetchHtml(`${BASE_URL}/`), this.fetchProjectList()])
    const updates = parseLatestChapters(homeHtml).flatMap((chapter) => {
      const project = findMangaForChapter(chapter.chapterId, projectList)
      return project ? [{ chapter, project }] : []
    })

    const seen = new Set<string>()
    featured.items = updates
      .filter(({ project }) => !seen.has(project.mangaId) && seen.add(project.mangaId))
      .map(({ chapter, project }) => App.createPartialSourceManga({
        mangaId: project.mangaId,
        title: project.title,
        image: project.imageUrl || chapter.imageUrl,
        subtitle: `Capítulo ${chapter.chapNum}`,
      }))
    sectionCallback(featured)

    latest.items = updates.map(({ chapter, project }) => App.createPartialSourceManga({
      mangaId: project.mangaId,
      title: project.title,
      image: project.imageUrl || chapter.imageUrl,
      subtitle: chapter.subtitle ? `Cap. ${chapter.chapNum} · ${chapter.subtitle}` : `Capítulo ${chapter.chapNum}`,
    }))
    sectionCallback(latest)

    projects.items = projectList.map(toPartial)
    sectionCallback(projects)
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

  private async fetchProjectList(): Promise<ProjectItem[]> {
    return parseProjects(await this.fetchHtml(`${BASE_URL}/projects`))
  }

  private async fetchProjects(): Promise<PartialSourceManga[]> {
    return (await this.fetchProjectList()).map(toPartial)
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

function toPartial(p: ProjectItem): PartialSourceManga {
  return App.createPartialSourceManga({ mangaId: p.mangaId, title: p.title, image: p.imageUrl })
}
