/**
 * Parser HTML mínimo y tolerante, sin dependencias.
 *
 * No pretende cumplir la especificación HTML5 completa: cubre lo necesario
 * para extraer datos de páginas renderizadas en servidor (etiquetas, atributos,
 * texto, comentarios, elementos vacíos y contenido crudo de script/style).
 */

export interface HtmlText {
  readonly type: 'text'
  readonly text: string
}

export interface HtmlElement {
  readonly type: 'element'
  readonly tag: string
  readonly attrs: Readonly<Record<string, string>>
  readonly children: HtmlNode[]
}

export type HtmlNode = HtmlElement | HtmlText

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title'])

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™',
}

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X'
      const code = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

const ATTR_REGEX = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of source.matchAll(ATTR_REGEX)) {
    const name = match[1]?.toLowerCase()
    if (!name || name in attrs) continue
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

function createElement(tag: string, attrs: Record<string, string> = {}): HtmlElement {
  return { type: 'element', tag, attrs, children: [] }
}

/** Convierte un documento HTML en un árbol cuya raíz es un elemento `#document`. */
export function parseHtml(html: string): HtmlElement {
  const root = createElement('#document')
  const stack: HtmlElement[] = [root]
  const current = (): HtmlElement => stack[stack.length - 1] ?? root
  const pushText = (raw: string): void => {
    if (raw.length > 0) current().children.push({ type: 'text', text: decodeEntities(raw) })
  }

  let pos = 0
  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      pushText(html.slice(pos))
      break
    }
    pushText(html.slice(pos, lt))

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      pos = end === -1 ? html.length : end + 3
      continue
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt)
      pos = end === -1 ? html.length : end + 1
      continue
    }

    const closing = /^<\/([a-zA-Z][\w:-]*)\s*>/.exec(html.slice(lt, lt + 128))
    if (closing?.[1]) {
      const tag = closing[1].toLowerCase()
      const index = stack.map((el) => el.tag).lastIndexOf(tag)
      // Las etiquetas de cierre sin pareja se ignoran.
      if (index > 0) stack.length = index
      pos = lt + closing[0].length
      continue
    }

    const opening = /^<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(html.slice(lt))
    if (!opening?.[1]) {
      // Un "<" suelto se trata como texto.
      pushText('<')
      pos = lt + 1
      continue
    }

    const tag = opening[1].toLowerCase()
    const rawAttrs = opening[2] ?? ''
    const selfClosing = rawAttrs.trimEnd().endsWith('/')
    const element = createElement(tag, parseAttributes(selfClosing ? rawAttrs.trimEnd().slice(0, -1) : rawAttrs))
    current().children.push(element)
    pos = lt + opening[0].length

    if (RAW_TEXT_TAGS.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, pos)
      const content = html.slice(pos, end === -1 ? html.length : end)
      if (content.length > 0) {
        element.children.push({ type: 'text', text: tag === 'title' || tag === 'textarea' ? decodeEntities(content) : content })
      }
      const close = end === -1 ? -1 : html.indexOf('>', end)
      pos = close === -1 ? html.length : close + 1
      continue
    }

    if (!selfClosing && !VOID_TAGS.has(tag)) stack.push(element)
  }

  return root
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export function isElement(node: HtmlNode): node is HtmlElement {
  return node.type === 'element'
}

export function attr(element: HtmlElement | undefined, name: string): string | undefined {
  return element?.attrs[name.toLowerCase()]
}

export function hasClass(element: HtmlElement, className: string): boolean {
  return (element.attrs['class'] ?? '').split(/\s+/).includes(className)
}

/** Texto plano del nodo con los espacios colapsados. */
export function textContent(node: HtmlNode | undefined): string {
  if (!node) return ''
  const parts: string[] = []
  const walk = (n: HtmlNode): void => {
    if (n.type === 'text') parts.push(n.text)
    else if (n.tag !== 'script' && n.tag !== 'style') n.children.forEach(walk)
  }
  walk(node)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/** Descendientes (sin incluir el propio nodo) en orden de documento. */
export function* descendants(element: HtmlElement): Generator<HtmlElement> {
  for (const child of element.children) {
    if (!isElement(child)) continue
    yield child
    yield* descendants(child)
  }
}

interface SimpleSelector {
  readonly tag?: string
  readonly classes: readonly string[]
  readonly attrs: readonly { name: string; op?: '=' | '*=' | '^=' | '$='; value?: string }[]
}

const SIMPLE_SELECTOR_REGEX = /^([a-z][\w-]*|\*)?((?:\.[\w-]+|\[[^\]]+\])*)$/i

function parseSimpleSelector(source: string): SimpleSelector {
  const match = SIMPLE_SELECTOR_REGEX.exec(source)
  if (!match) throw new Error(`Selector no soportado: "${source}"`)
  const classes: string[] = []
  const attrs: { name: string; op?: '=' | '*=' | '^=' | '$='; value?: string }[] = []
  for (const part of (match[2] ?? '').matchAll(/\.([\w-]+)|\[\s*([\w-]+)\s*(?:([*^$]?=)\s*["']?([^"'\]]*)["']?)?\s*\]/g)) {
    if (part[1]) classes.push(part[1])
    else if (part[2]) {
      attrs.push(part[3]
        ? { name: part[2].toLowerCase(), op: part[3] as '=' | '*=' | '^=' | '$=', value: part[4] ?? '' }
        : { name: part[2].toLowerCase() })
    }
  }
  const tag = match[1] && match[1] !== '*' ? match[1].toLowerCase() : undefined
  return tag ? { tag, classes, attrs } : { classes, attrs }
}

function matches(element: HtmlElement, selector: SimpleSelector): boolean {
  if (selector.tag && element.tag !== selector.tag) return false
  if (!selector.classes.every((c) => hasClass(element, c))) return false
  return selector.attrs.every(({ name, op, value = '' }) => {
    const actual = element.attrs[name]
    if (actual === undefined) return false
    switch (op) {
      case '=': return actual === value
      case '*=': return actual.includes(value)
      case '^=': return actual.startsWith(value)
      case '$=': return actual.endsWith(value)
      default: return true
    }
  })
}

/**
 * Subconjunto de CSS: etiqueta, `.clase`, `[attr]`, `[attr=v]`, `[attr*=v]`,
 * `[attr^=v]`, `[attr$=v]`, combinador descendiente (espacio) y listas con coma.
 */
export function selectAll(root: HtmlElement, selector: string): HtmlElement[] {
  const chains = selector
    .split(',')
    .map((group) => group.trim().split(/\s+/).filter(Boolean).map(parseSimpleSelector))
    .filter((chain) => chain.length > 0)
  const result: HtmlElement[] = []
  const ancestors: HtmlElement[] = []
  const walk = (element: HtmlElement): void => {
    for (const child of element.children) {
      if (!isElement(child)) continue
      if (chains.some((chain) => matchesChain(child, ancestors, chain))) result.push(child)
      ancestors.push(child)
      walk(child)
      ancestors.pop()
    }
  }
  walk(root)
  return result
}

/** Comprueba el selector de derecha a izquierda contra la cadena de ancestros. */
function matchesChain(element: HtmlElement, ancestors: readonly HtmlElement[], chain: readonly SimpleSelector[]): boolean {
  const last = chain[chain.length - 1]
  if (!last || !matches(element, last)) return false
  let index = chain.length - 2
  for (let i = ancestors.length - 1; i >= 0 && index >= 0; i--) {
    const ancestor = ancestors[i]
    const selector = chain[index]
    if (ancestor && selector && matches(ancestor, selector)) index--
  }
  return index < 0
}

export function selectOne(root: HtmlElement, selector: string): HtmlElement | undefined {
  return selectAll(root, selector)[0]
}
