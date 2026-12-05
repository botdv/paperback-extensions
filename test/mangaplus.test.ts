import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  chapterNumber,
  decodePageUrl,
  decryptImage,
  encodePageUrl,
  latestUpdates,
  MangaPlusError,
  parseAllTitles,
  parseRanking,
  parseWebHome,
  rankingInLanguage,
  parseTitleDetail,
  parseViewer,
  randomSessionToken,
  searchTitles,
  titleStatus,
  titlesInLanguage,
  type Title,
} from '../src/MangaPlus/lib/api.js'
import { ProtoMessage, utf8Decode } from '../src/MangaPlus/lib/protobuf.js'

/** Respuestas reales de la API web (testdata de github.com/luevano/mangoplus, MIT). */
const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/mangaplus/web_${name}.bin`, import.meta.url)))

/** Codificador mínimo para construir mensajes en los tests. */
function varint(n: number): number[] {
  const out: number[] = []
  while (n >= 128) {
    out.push((n % 128) | 128)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return out
}
const field = (n: number, value: number | string | number[]): number[] => {
  if (typeof value === 'number') return [...varint(n * 8), ...varint(value)]
  const bytes = typeof value === 'string' ? [...new TextEncoder().encode(value)] : value
  return [...varint(n * 8 + 2), ...varint(bytes.length), ...bytes]
}

const title = (titleId: number, name: string, languageId = 1, author = ''): Title => ({
  titleId, name, author, portraitImageUrl: `p${titleId}`, landscapeImageUrl: `l${titleId}`, languageId, updateStatus: 0, viewCount: 0,
})

/** Mensaje `Title` codificado. */
const titleMsg = (id: number, name: string, lang: number): number[] => [
  ...field(1, id), ...field(2, name), ...field(3, 'Autor'), ...field(4, `p${id}`), ...field(5, `l${id}`), ...(lang ? field(7, lang) : []),
]
const success = (n: number, view: number[]): Uint8Array => new Uint8Array(field(1, field(n, view)))

describe('ProtoMessage', () => {
  it('lee enteros, cadenas, mensajes y repetidos', () => {
    const inner = field(1, 'hola')
    const msg = ProtoMessage.decode(new Uint8Array([...field(1, 300), ...field(2, 'ñandú ✓'), ...field(3, inner), ...field(3, inner)]))
    expect(msg.number(1)).toBe(300)
    expect(msg.string(2)).toBe('ñandú ✓')
    expect(msg.messages(3).map((m) => m.string(1))).toEqual(['hola', 'hola'])
    expect(msg.has(9)).toBe(false)
    expect(msg.string(9)).toBe('')
  })

  it('ignora campos fixed32/fixed64 y falla con datos truncados', () => {
    const fixed = [1 * 8 + 5, 0, 0, 0, 0, 2 * 8 + 1, 0, 0, 0, 0, 0, 0, 0, 0, ...field(3, 7)]
    expect(ProtoMessage.decode(new Uint8Array(fixed)).number(3)).toBe(7)
    expect(() => ProtoMessage.decode(new Uint8Array([0x12, 0x05, 0x61]))).toThrow()
  })

  it('decodifica UTF-8 de 4 bytes', () => {
    expect(utf8Decode(new TextEncoder().encode('One Piece 🏴‍☠️'))).toBe('One Piece 🏴‍☠️')
  })
})

describe('respuestas reales', () => {
  it('lista las series de cada idioma', () => {
    const titles = parseAllTitles(fixture('allV2'))
    expect(titles.length).toBeGreaterThan(5)
    const english = titlesInLanguage(titles, 0)
    expect(english.map((t) => t.name)).toContain('2.5 Dimensional Seduction')
    expect(english.every((t) => t.languageId === 0)).toBe(true)
    expect(titlesInLanguage(titles, 6).map((t) => t.titleId)).toContain(300012)
  })

  it('lee la ficha de One Piece con sus capítulos', () => {
    const detail = parseTitleDetail(fixture('title_detailV3'))
    expect(detail.title).toMatchObject({ titleId: 100020, name: 'One Piece', author: 'Eiichiro Oda' })
    expect(detail.overview).toMatch(/Monkey D\. Luffy/)
    expect(detail.chapters[0]).toMatchObject({ chapterId: 1000486, chapNum: 1, subTitle: 'Chapter 1: Romance Dawn' })
    expect(detail.chapters[0]?.publishedAt.toISOString()).toBe('2019-01-20T15:00:00.000Z')
    expect(detail.chapters.some((c) => c.chapNum === 1195)).toBe(true)
    // Los capítulos intermedios (no legibles gratis) no se incluyen.
    expect(detail.chapters.some((c) => c.chapNum === 1192)).toBe(false)
    expect(new Set(detail.chapters.map((c) => c.chapterId)).size).toBe(detail.chapters.length)
    expect(titleStatus(detail)).toBe('Ongoing')
  })

  it('lee las páginas del visor con su clave', () => {
    const viewer = parseViewer(fixture('manga_viewer_v3'))
    expect(viewer.pages.length).toBeGreaterThan(1)
    expect(viewer.pages[0]?.imageUrl).toMatch(/^https:\/\/jumpg-assets\d*\.tokyo-cdn\.com\//)
    expect(viewer.pages[0]?.encryptionKey).toMatch(/^[0-9a-f]+$/)
  })

  it('convierte los errores de la API en mensajes legibles', () => {
    const popup = [...field(1, 'Aviso'), ...field(2, 'Servicio en mantenimiento')]
    const bytes = new Uint8Array(field(2, [...field(1, 2), ...field(3, popup)]))
    expect(() => parseAllTitles(bytes)).toThrow(MangaPlusError)
    expect(() => parseAllTitles(bytes)).toThrow('en mantenimiento: Servicio en mantenimiento')
  })
})

describe('utilidades', () => {
  it('saca el número de capítulo', () => {
    expect(chapterNumber('#1192', '')).toBe(1192)
    expect(chapterNumber('#001', 'Chapter 1: Romance Dawn')).toBe(1)
    expect(chapterNumber('#ex', 'Capítulo 10.5: Especial')).toBe(10.5)
    expect(chapterNumber('One-shot', '')).toBe(0)
  })

  it('busca por título o autor sin tildes', () => {
    const titles = [title(1, 'One Piece', 1, 'Eiichiro Oda'), title(2, 'Kagurabachi', 1, 'Takeru Hokazono')]
    expect(searchTitles(titles, 'piece').map((t) => t.titleId)).toEqual([1])
    expect(searchTitles(titles, 'HOKAZONO').map((t) => t.titleId)).toEqual([2])
    expect(searchTitles(titles, '')).toHaveLength(2)
  })

  it('guarda la clave y el token en el fragmento de la URL', () => {
    const url = encodePageUrl({ imageUrl: 'https://cdn/x.jpg?sig=1', encryptionKey: 'abcd' }, 'tok/en=')
    expect(url).toBe('https://cdn/x.jpg?sig=1#key=abcd&vw=tok%2Fen%3D')
    expect(decodePageUrl(url)).toEqual({ url: 'https://cdn/x.jpg?sig=1', key: 'abcd', viewToken: 'tok/en=' })
    expect(decodePageUrl('https://cdn/y.jpg')).toEqual({ url: 'https://cdn/y.jpg', key: '', viewToken: '' })
  })

  it('descifra con XOR (y cifrar dos veces devuelve el original)', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const encrypted = decryptImage(jpeg, '0f1e2d')
    expect([...encrypted]).toEqual([0xf0, 0xc6, 0xd2, 0xef, 0x1e, 0x3d])
    expect([...decryptImage(encrypted, '0f1e2d')]).toEqual([...jpeg])
    expect(() => decryptImage(jpeg, 'xyz')).toThrow(MangaPlusError)
  })

  it('genera tokens de sesión con formato UUID v4', () => {
    expect(randomSessionToken()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('portada web y ranking', () => {
  const rankingGroup = (ids: [number, number][]): number[] => ids.flatMap(([id, lang]) => field(2, titleMsg(id, `T${id}`, lang)))

  it('lee banners, últimos capítulos, ranking y listas', () => {
    const banner = [...field(1, 'https://img/banner.jpg'), ...field(2, [...field(2, 'https://mangaplus.shueisha.co.jp/titles/100020')])]
    const external = [...field(1, 'https://img/promo.jpg'), ...field(2, [...field(1, 2), ...field(2, 'https://example.com')])]
    const updated = (id: number, lang: number, chapterId: number): number[] =>
      field(3, [...field(1, titleMsg(id, `T${id}`, lang)), ...field(2, chapterId), ...field(3, '#1195'), ...field(4, 'Capítulo 1195')])
    const original = [...field(1, 'One Piece'), ...updated(100020, 0, 1), ...updated(200020, 1, 2)]
    const group = [...field(1, 'Hoy'), ...field(2, original)]
    const list = [...field(1, 'Recomendados'), ...field(2, titleMsg(7, 'T7', 1))]
    const view = [
      ...field(1, banner), ...field(1, external), ...field(2, group),
      ...field(3, rankingGroup([[1, 0], [2, 1]])), ...field(3, rankingGroup([[3, 0]])),
      ...field(5, list), ...field(5, field(1, 'Vacía')),
    ]
    const home = parseWebHome(success(38, view))

    expect(home.banners).toEqual([
      { imageUrl: 'https://img/banner.jpg', titleId: 100020 },
      { imageUrl: 'https://img/promo.jpg' },
    ])
    expect(latestUpdates(home.updates, 1)).toEqual([
      { title: expect.objectContaining({ titleId: 200020, landscapeImageUrl: 'l200020' }), chapterId: 2, chapterName: '#1195', chapterSubTitle: 'Capítulo 1195' },
    ])
    expect(rankingInLanguage(home.ranking, 1).map((t) => t.titleId)).toEqual([2])
    expect(rankingInLanguage(home.ranking, 0).map((t) => t.titleId)).toEqual([1, 3])
    expect(home.lists).toEqual([{ name: 'Recomendados', titles: [expect.objectContaining({ titleId: 7 })] }])
  })

  it('lee el ranking', () => {
    const ranking = parseRanking(success(37, [...field(2, 1700000000), ...field(3, rankingGroup([[9, 1]]))]))
    expect(rankingInLanguage(ranking, 1).map((t) => t.name)).toEqual(['T9'])
  })

  it('falla con un mensaje claro si falta la vista', () => {
    expect(() => parseWebHome(success(37, []))).toThrow('falta la portada')
  })
})
