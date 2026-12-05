/**
 * Lector mínimo de protobuf (solo lo que usa la API de MANGA Plus).
 *
 * Decodifica un mensaje en un mapa `campo -> valores`. Los mensajes anidados y
 * las cadenas llegan como bytes; los enteros como `number` (los timestamps de la
 * API caben de sobra en 2^53).
 */
export type WireValue = number | Uint8Array

export class ProtoMessage {
  private readonly fields: ReadonlyMap<number, readonly WireValue[]>

  private constructor(fields: ReadonlyMap<number, readonly WireValue[]>) {
    this.fields = fields
  }

  static decode(bytes: Uint8Array): ProtoMessage {
    const fields = new Map<number, WireValue[]>()
    let pos = 0

    const varint = (): number => {
      let result = 0
      let factor = 1
      for (;;) {
        if (pos >= bytes.length) throw new Error('protobuf: varint truncado')
        const byte = bytes[pos++]!
        result += (byte & 0x7f) * factor
        if ((byte & 0x80) === 0) return result
        factor *= 128
        if (factor > 2 ** 70) throw new Error('protobuf: varint demasiado largo')
      }
    }

    while (pos < bytes.length) {
      const key = varint()
      const field = Math.floor(key / 8)
      const wireType = key & 7
      let value: WireValue
      switch (wireType) {
        case 0:
          value = varint()
          break
        case 1:
          pos += 8
          continue
        case 2: {
          const length = varint()
          if (pos + length > bytes.length) throw new Error('protobuf: longitud fuera de rango')
          value = bytes.subarray(pos, pos + length)
          pos += length
          break
        }
        case 5:
          pos += 4
          continue
        default:
          throw new Error(`protobuf: tipo ${wireType} no soportado`)
      }
      if (field === 0) throw new Error('protobuf: campo 0 no válido')
      const list = fields.get(field)
      if (list) list.push(value)
      else fields.set(field, [value])
    }
    if (pos > bytes.length) throw new Error('protobuf: mensaje truncado')
    return new ProtoMessage(fields)
  }

  has(field: number): boolean {
    return this.fields.has(field)
  }

  number(field: number): number {
    const value = this.last(field)
    return typeof value === 'number' ? value : 0
  }

  /** int64 con signo codificado como varint (los negativos ocupan 10 bytes). */
  int64(field: number): number {
    const value = this.number(field)
    return value >= 2 ** 63 ? value - 2 ** 64 : value
  }

  bool(field: number): boolean {
    return this.number(field) !== 0
  }

  string(field: number): string {
    const value = this.last(field)
    return typeof value === 'object' ? utf8Decode(value) : ''
  }

  message(field: number): ProtoMessage | undefined {
    const value = this.last(field)
    return typeof value === 'object' ? ProtoMessage.decode(value) : undefined
  }

  messages(field: number): ProtoMessage[] {
    return (this.fields.get(field) ?? []).flatMap((v) => (typeof v === 'object' ? [ProtoMessage.decode(v)] : []))
  }

  private last(field: number): WireValue | undefined {
    const list = this.fields.get(field)
    return list?.[list.length - 1]
  }
}

/** Decodificador UTF-8 propio: el entorno de Paperback 0.8 no garantiza `TextDecoder`. */
export function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++]!
    let code: number
    if (b0 < 0x80) code = b0
    else if (b0 >= 0xc0 && b0 < 0xe0) code = ((b0 & 0x1f) << 6) | (bytes[i++]! & 0x3f)
    else if (b0 >= 0xe0 && b0 < 0xf0) code = ((b0 & 0x0f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f)
    else if (b0 >= 0xf0) {
      code = ((b0 & 0x07) << 18) | ((bytes[i++]! & 0x3f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f)
    } else code = 0xfffd
    out += String.fromCodePoint(Number.isFinite(code) && code <= 0x10ffff ? code : 0xfffd)
  }
  return out
}
