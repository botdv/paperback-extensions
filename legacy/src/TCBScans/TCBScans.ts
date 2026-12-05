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

import { cached, clearCache } from '../../../src/shared/cache'
import { SECTIONS, enabledSections, isSectionEnabled, setSectionEnabled } from '../../../src/TCBScans/lib/settings'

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
  withPublishDates,
  type ProjectItem,
} from '../../../src/TCBScans/lib/parsers'

/** Tiempo que se reutilizan la portada y el listado de series. */
const CACHE_TTL_MS = 10 * 60 * 1000
const HOME_KEY = 'cache:home'
const PROJECTS_KEY = 'cache:projects'

export const TCBScansInfo: SourceInfo = {
  version: '0.3.2',
  name: 'TCB Scans',
  icon: 'logo.png',
  author: 'David',
  authorWebsite: 'https://github.com/botdv',
  description: 'Extensión para tcbonepiecechapters.com (One Piece, Jujutsu Kaisen y más).',
  contentRating: ContentRating.EVERYONE,
  websiteBaseURL: BASE_URL,
  language: 'en',
  sourceTags: [],
  intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED | SourceIntents.SETTINGS_UI,
}

export class TCBScans
implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding, CloudflareBypassRequestProviding {
  readonly stateManager: SourceStateManager = App.createSourceStateManager()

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
    const enabled = new Set(await enabledSections(this.stateManager))
    if (enabled.size === 0) return
    const types = { featured: HomeSectionType.featured, latest: HomeSectionType.singleRowNormal, projects: HomeSectionType.singleRowNormal }
    const sections = new Map(SECTIONS.filter(({ id }) => enabled.has(id)).map(({ id, title }) =>
      [id, App.createHomeSection({ id, title, type: types[id], containsMoreItems: false })] as const))
    // Primero se muestran vacías y luego se rellenan.
    sections.forEach((section) => sectionCallback(section))

    const projectList = await this.fetchProjectList()
    const projects = sections.get('projects')
    if (projects) {
      projects.items = projectList.map(toPartial)
      sectionCallback(projects)
    }

    const featured = sections.get('featured')
    const latest = sections.get('latest')
    if (!featured && !latest) return

    const updates = parseLatestChapters(await this.fetchHome()).flatMap((chapter) => {
      const project = findMangaForChapter(chapter.chapterId, projectList)
      return project ? [{ chapter, project }] : []
    })

    if (featured) {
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
    }

    if (latest) {
      latest.items = updates.map(({ chapter, project }) => App.createPartialSourceManga({
        mangaId: project.mangaId,
        title: project.title,
        image: project.imageUrl || chapter.imageUrl,
        subtitle: chapter.subtitle ? `Cap. ${chapter.chapNum} · ${chapter.subtitle}` : `Capítulo ${chapter.chapNum}`,
      }))
      sectionCallback(latest)
    }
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
        status: details.status ?? 'Ongoing',
        ...(details.author ? { author: details.author } : {}),
        ...(details.artist ? { artist: details.artist } : {}),
        hentai: false,
      }),
    })
  }

  async getChapters(mangaId: string): Promise<Chapter[]> {
    const parsed = parseChapters(await this.fetchHtml(mangaUrl(mangaId)))
    // La portada aporta la fecha de los capítulos recientes; si falla, se sigue sin ella.
    const latest = await this.fetchHome().then((html) => parseLatestChapters(html)).catch(() => [])
    const chapters = withPublishDates(parsed, latest)
    return chapters.map((c, index) => App.createChapter({
      id: c.chapterId,
      chapNum: c.chapNum,
      name: c.title,
      langCode: '🇬🇧',
      sortingIndex: chapters.length - index,
      ...(c.publishDate ? { time: c.publishDate } : {}),
    }))
  }

  async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
    const pages = parseChapterPages(await this.fetchHtml(chapterUrl(chapterId)))
    return App.createChapterDetails({ id: chapterId, mangaId, pages })
  }

  async getSourceMenu(): Promise<DUISection> {
    return App.createDUISection({
      id: 'main',
      header: 'Ajustes',
      isHidden: false,
      rows: async () => [
        App.createDUINavigationButton({
          id: 'sections',
          label: 'Secciones de Descubrir',
          form: App.createDUIForm({
            sections: async () => [
              App.createDUISection({
                id: 'sections',
                header: 'Secciones visibles',
                footer: 'Desactiva las que no quieras ver en la pestaña Descubrir.',
                isHidden: false,
                rows: async () => SECTIONS.map(({ id, title }) => App.createDUISwitch({
                  id: `section-${id}`,
                  label: title,
                  value: App.createDUIBinding({
                    get: () => isSectionEnabled(this.stateManager, id),
                    set: (value: unknown) => setSectionEnabled(this.stateManager, id, value === true),
                  }),
                })),
              }),
            ],
          }),
        }),
        App.createDUIButton({
          id: 'clear-cache',
          label: 'Vaciar caché',
          onTap: () => clearCache(this.stateManager, [HOME_KEY, PROJECTS_KEY]),
        }),
      ],
    })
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

  private fetchHome(): Promise<string> {
    return cached(this.stateManager, HOME_KEY, CACHE_TTL_MS, () => this.fetchHtml(`${BASE_URL}/`))
  }

  private fetchProjectList(): Promise<ProjectItem[]> {
    return cached(this.stateManager, PROJECTS_KEY, CACHE_TTL_MS, async () => parseProjects(await this.fetchHtml(`${BASE_URL}/projects`)))
  }

  private async fetchProjects(): Promise<PartialSourceManga[]> {
    return (await this.fetchProjectList()).map(toPartial)
  }

  private async fetchHtml(url: string): Promise<string> {
    let response: Response
    try {
      response = await this.requestManager.schedule(App.createRequest({ url, method: 'GET' }), 1)
    } catch (error) {
      throw new Error(`TCB Scans: falló la petición a ${url} (${error instanceof Error ? error.message : String(error)})`)
    }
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
