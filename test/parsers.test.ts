import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  absoluteUrl,
  chapterIdFromHref,
  findMangaForChapter,
  mangaIdFromHref,
  parseChapterPages,
  parseChapters,
  parseLatestChapters,
  parseMangaDetails,
  parseProjects,
} from '../src/TCBScans/lib/parsers.js'

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

describe('utilidades de URL', () => {
  it('extrae ids de manga y capítulo de rutas relativas y absolutas', () => {
    expect(mangaIdFromHref('https://tcbonepiecechapters.com/mangas/5/one-piece')).toBe('5/one-piece')
    expect(mangaIdFromHref('/mangas/8/attack-on-titan?x=1')).toBe('8/attack-on-titan')
    expect(chapterIdFromHref('/chapters/8014/one-piece-chapter-1200#top')).toBe('8014/one-piece-chapter-1200')
    expect(chapterIdFromHref('/projects')).toBeUndefined()
  })

  it('convierte rutas en URLs absolutas', () => {
    expect(absoluteUrl('/img/a.png')).toBe('https://tcbonepiecechapters.com/img/a.png')
    expect(absoluteUrl('//cdn.x.com/a.png')).toBe('https://cdn.x.com/a.png')
    expect(absoluteUrl('https://cdn.x.com/a.png')).toBe('https://cdn.x.com/a.png')
    expect(absoluteUrl('  ')).toBe('')
  })
})

describe('parseProjects', () => {
  it('agrupa portada y título por serie', () => {
    expect(parseProjects(fixture('projects.html'))).toEqual([
      { mangaId: '5/one-piece', title: 'One Piece', imageUrl: 'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_cover.png' },
      { mangaId: '8/attack-on-titan', title: 'Attack on Titan', imageUrl: 'https://cdn.onepiecechapters.com/file/CDN-M-A-N/aotDescriptionv2.png' },
      { mangaId: '13/my-hero-academia', title: 'My Hero Academia', imageUrl: 'https://tcbonepiecechapters.com/images/mha%20cover.png' },
    ])
  })
})

describe('parseMangaDetails', () => {
  it('lee título, portada y sinopsis', () => {
    expect(parseMangaDetails(fixture('manga.html'))).toEqual({
      title: 'One Piece',
      thumbnailUrl: 'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_cover.png',
      synopsis: 'Gol D. Roger was known as the "Pirate King"…',
    })
  })

  it('usa las meta etiquetas si falta la cabecera', () => {
    const html = '<title>Jujutsu Kaisen - TCB Scans</title><meta property="og:image" content="/c.png"><meta name="description" content="Sinopsis">'
    expect(parseMangaDetails(html)).toEqual({
      title: 'Jujutsu Kaisen',
      thumbnailUrl: 'https://tcbonepiecechapters.com/c.png',
      synopsis: 'Sinopsis',
    })
  })
})

describe('parseChapters', () => {
  it('saca número y subtítulo sin confundir el id con el número', () => {
    expect(parseChapters(fixture('manga.html'))).toEqual([
      { chapterId: '8014/one-piece-chapter-1200', chapNum: 1200, title: "Lili's Letter" },
      { chapterId: '8013/one-piece-chapter-1199', chapNum: 1199, title: 'The Sun' },
      { chapterId: '188/one-piece-chapter-1000-review-1688718749', chapNum: 1000, title: '' },
      { chapterId: '42/one-piece-chapter-1044.5', chapNum: 1044.5, title: 'Special' },
    ])
  })

  it('recurre al slug si el texto no tiene número', () => {
    expect(parseChapters('<a href="/chapters/9/jjk-chapter-271">Final</a>')).toEqual([
      { chapterId: '9/jjk-chapter-271', chapNum: 271, title: '' },
    ])
  })
})

describe('parseChapterPages', () => {
  it('devuelve solo las imágenes del lector, en orden', () => {
    expect(parseChapterPages(fixture('chapter.html'))).toEqual([
      'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_1200_m_01.png',
      'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_1200_m_02.png',
      'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_1200_m_04-05.png',
    ])
  })

  it('usa el alt "Page N" si no hay <picture>', () => {
    const html = '<img src="/logo.png" alt="Logo"><img data-src="/p1.png" src="/blank.gif" alt="X Chapter 1 Page 1">'
    expect(parseChapterPages(html)).toEqual(['https://tcbonepiecechapters.com/p1.png'])
  })
})

describe('parseLatestChapters', () => {
  it('lee cada tarjeta de la portada con subtítulo y fecha', () => {
    expect(parseLatestChapters(fixture('home.html'))).toEqual([
      {
        chapterId: '8014/one-piece-chapter-1200',
        chapNum: 1200,
        heading: 'One Piece Chapter 1200',
        subtitle: "Lili's Letter",
        imageUrl: 'https://cdn.onepiecechapters.com/file/CDN-M-A-N/op_1009_00-Cover-redraw-fin-wm-lvl-1.png',
        publishDate: new Date('2026-11-27T00:00:00Z'),
      },
      {
        chapterId: '7999/jujutsu-kaisen-modulo-chapter-12',
        chapNum: 12,
        heading: 'Jujutsu Kaisen Modulo Chapter 12',
        subtitle: '',
        imageUrl: 'https://tcbonepiecechapters.com/img/jjk.png',
        publishDate: new Date('2026-11-20T00:00:00Z'),
      },
    ])
  })

  it('funciona con un único capítulo en la página', () => {
    expect(parseLatestChapters('<a href="/chapters/1/x-chapter-3">X Chapter 3</a>')).toEqual([
      { chapterId: '1/x-chapter-3', chapNum: 3, heading: 'X Chapter 3', subtitle: '', imageUrl: '' },
    ])
  })
})

describe('findMangaForChapter', () => {
  const projects = [
    { mangaId: '4/jujutsu-kaisen', title: 'Jujutsu Kaisen', imageUrl: '' },
    { mangaId: '20/jujutsu-kaisen-modulo', title: 'Jujutsu Kaisen Modulo', imageUrl: '' },
    { mangaId: '5/one-piece', title: 'One Piece', imageUrl: '' },
  ]

  it('elige la serie con el slug más largo que encaja', () => {
    expect(findMangaForChapter('7999/jujutsu-kaisen-modulo-chapter-12', projects)?.mangaId).toBe('20/jujutsu-kaisen-modulo')
    expect(findMangaForChapter('100/jujutsu-kaisen-chapter-271', projects)?.mangaId).toBe('4/jujutsu-kaisen')
    expect(findMangaForChapter('8014/one-piece-chapter-1200', projects)?.mangaId).toBe('5/one-piece')
  })

  it('devuelve undefined si no hay coincidencia', () => {
    expect(findMangaForChapter('1/one-punch-man-chapter-200', projects)).toBeUndefined()
  })
})
