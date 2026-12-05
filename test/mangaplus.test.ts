import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  chapterNumber,
  decodePageUrl,
  decryptImage,
  encodePageUrl,
  MangaPlusError,
  parseAllTitles,
  parseTitleDetail,
  parseViewer,
  randomSessionToken,
  searchTitles,
  titleStatus,
  titlesInLanguage,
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
    const titles = [
      { titleId: 1, name: 'One Piece', author: 'Eiichiro Oda', portraitImageUrl: '', languageId: 1, updateStatus: 0, viewCount: 0 },
      { titleId: 2, name: 'Kagurabachi', author: 'Takeru Hokazono', portraitImageUrl: '', languageId: 1, updateStatus: 0, viewCount: 0 },
    ]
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
