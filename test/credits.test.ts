import { describe, expect, it } from 'vitest'
import { knownCredits, normalizeTitle } from '../src/TCBScans/lib/credits.js'

describe('knownCredits', () => {
  it('normaliza títulos con puntuación y mayúsculas', () => {
    expect(normalizeTitle("Nue's Exorcist")).toBe('nues exorcist')
    expect(normalizeTitle('Dr. Stone')).toBe('dr stone')
    expect(normalizeTitle('Boruto: Two Blue Vortex')).toBe('boruto two blue vortex')
  })

  it('distingue autor y artista cuando son personas distintas', () => {
    expect(knownCredits('One Piece')).toEqual({ author: 'Eiichiro Oda', artist: 'Eiichiro Oda' })
    expect(knownCredits('Jujutsu Kaisen Modulo')).toEqual({ author: 'Gege Akutami', artist: 'Yuji Iwasaki' })
    expect(knownCredits('Kaiju No. 8')?.author).toBe('Naoya Matsumoto')
  })

  it('acepta alias y devuelve undefined si no conoce la serie', () => {
    expect(knownCredits('Haikyu!!')?.author).toBe('Haruichi Furudate')
    expect(knownCredits('Serie Nueva')).toBeUndefined()
  })
})
