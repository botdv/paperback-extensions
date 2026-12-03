import { describe, expect, it } from 'vitest'
import { attr, decodeEntities, parseHtml, selectAll, selectOne, textContent } from '../src/TCBScans/lib/html.js'

describe('decodeEntities', () => {
  it('decodifica entidades con nombre, decimales y hexadecimales', () => {
    expect(decodeEntities('a &amp; b &quot;c&quot; &#39;d&#39; &#x2026; &nbsp;')).toBe('a & b "c" \'d\' …  ')
  })

  it('deja intactas las entidades desconocidas', () => {
    expect(decodeEntities('&foo; &#0;')).toBe('&foo; &#0;')
  })
})

describe('parseHtml', () => {
  it('construye el árbol con atributos y texto', () => {
    const doc = parseHtml('<div id="a" class="x y"><span>Hola <b>mundo</b></span></div>')
    const div = selectOne(doc, 'div')
    expect(div?.attrs).toEqual({ id: 'a', class: 'x y' })
    expect(textContent(div)).toBe('Hola mundo')
  })

  it('admite atributos sin comillas, con comilla simple y booleanos', () => {
    const img = selectOne(parseHtml("<img src=a.png alt='x > y' loading data-x=\"1\">"), 'img')
    expect(img?.attrs).toEqual({ src: 'a.png', alt: 'x > y', loading: '', 'data-x': '1' })
  })

  it('trata elementos vacíos y autocerrados sin anidar', () => {
    const doc = parseHtml('<p><img src="1"><br/><img src="2" /></p><p>b</p>')
    expect(selectAll(doc, 'p img').map((i) => attr(i, 'src'))).toEqual(['1', '2'])
    expect(selectAll(doc, 'p')).toHaveLength(2)
  })

  it('ignora comentarios, doctype y el contenido de script', () => {
    const doc = parseHtml('<!DOCTYPE html><!-- <a href="x"> --><script>if (a < b) "<a>"</script><a href="y">y</a>')
    expect(selectAll(doc, 'a').map((a) => attr(a, 'href'))).toEqual(['y'])
  })

  it('tolera etiquetas sin cerrar o cierres sobrantes', () => {
    const doc = parseHtml('<div><p>uno<p>dos</span></div><a>tres</a>')
    expect(selectAll(doc, 'p')).toHaveLength(2)
    expect(textContent(selectOne(doc, 'a'))).toBe('tres')
  })

  it('trata un "<" suelto como texto', () => {
    expect(textContent(parseHtml('<p>1 < 2</p>'))).toBe('1 < 2')
  })
})

describe('selectAll', () => {
  const doc = parseHtml(`
    <div class="card a"><a class="t" href="/mangas/1/x">X</a></div>
    <div class="card"><div><a href="/chapters/2/y">Y</a></div></div>
    <section><a href="/other">Z</a></section>`)

  it('filtra por etiqueta, clase y descendiente', () => {
    expect(selectAll(doc, 'div.card a').map(textContent)).toEqual(['X', 'Y'])
    expect(selectAll(doc, '.card.a a.t').map(textContent)).toEqual(['X'])
  })

  it('filtra por atributos', () => {
    expect(selectAll(doc, 'a[href*=/chapters/]').map(textContent)).toEqual(['Y'])
    expect(selectAll(doc, 'a[href^="/mangas"]').map(textContent)).toEqual(['X'])
    expect(selectAll(doc, 'a[href$=other]').map(textContent)).toEqual(['Z'])
    expect(selectAll(doc, 'a[href=/other]').map(textContent)).toEqual(['Z'])
  })

  it('combina grupos manteniendo el orden del documento', () => {
    expect(selectAll(doc, 'section a, div.card a').map(textContent)).toEqual(['X', 'Y', 'Z'])
  })

  it('rechaza selectores no soportados', () => {
    expect(() => selectAll(doc, 'div > a')).toThrow(/no soportado/)
  })
})
