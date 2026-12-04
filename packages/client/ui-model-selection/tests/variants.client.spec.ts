import { describe, expect, it } from 'vitest'
import { baseId, collapse, nearest, parseVariant, representative, sameModel, variantBase } from '../src/client/variants.ts'

describe('variant ids', () => {
  it('splits context and compaction out of an id', () => {
    expect(parseVariant('model-ctx-262144-compact-25')).toEqual({ base: 'model', context: 262_144, percent: 25 })
    expect(parseVariant('model-ctx-32k-compact-50')).toEqual({ base: 'model', context: 32_768, percent: 50 })
    expect(parseVariant('model-compact-65')).toEqual({ base: 'model', percent: 65 })
    expect(parseVariant('model-ctx-16084')).toEqual({ base: 'model', context: 16_084 })
  })

  it('leaves ordinary ids alone', () => {
    expect(parseVariant('llama-3.2-3b')).toBeNull()
    expect(parseVariant('swift-1.5-iq3_xxs')).toBeNull()
    // A bare size suffix is part of the name, not a deployment variant.
    expect(parseVariant('cybertiel-35b-a3b-mtp-128k')).toBeNull()
    expect(baseId('cybertiel-35b-a3b-mtp-128k')).toBe('cybertiel-35b-a3b-mtp-128k')
  })

  it('keeps a colon-namespaced base intact', () => {
    expect(parseVariant('coder:ctx-32768-compact-25')).toEqual({ base: 'coder:ctx-32768', percent: 25 })
  })

  it('treats a bare size suffix as a variant only when the base is listed', () => {
    const known = new Set(['foo', 'foo-16k', 'foo-16k-ctx-16384-compact-25', 'bar-128k'])
    expect(variantBase('foo-16k', known)).toBe('foo')
    expect(variantBase('foo-16k-ctx-16384-compact-25', known)).toBe('foo')
    expect(variantBase('bar-128k', known)).toBe('bar-128k')
    expect(variantBase('foo-16k')).toBe('foo-16k')
  })

  it('compares ids by base', () => {
    expect(sameModel('model', 'model-ctx-1-compact-25')).toBe(true)
    expect(sameModel('model', 'other-ctx-1-compact-25')).toBe(false)
  })
})

describe('collapsing', () => {
  it('keeps one row per base and prefers the bare id', () => {
    const rows = [
      { id: 'a-ctx-1-compact-25' },
      { id: 'a-ctx-2-compact-50' },
      { id: 'b' },
      { id: 'a' },
    ]
    expect(collapse(rows).map(row => row.id)).toEqual(['a', 'b'])
  })

  it('falls back to the cheapest deployment when the bare id is absent', () => {
    const rows = [{ id: 'a-ctx-2-compact-50' }, { id: 'a-ctx-1-compact-65' }]
    expect(collapse(rows).map(row => row.id)).toEqual(['a-ctx-1-compact-65'])
  })

  it('honours a caller identity so a declared family stays one row', () => {
    const rows = [
      { id: 'cyber-16k', family: 'cyber' },
      { id: 'cyber-128k', family: 'cyber' },
      { id: 'other' },
    ]
    expect(collapse(rows, row => row.family ?? baseId(row.id)).map(row => row.id)).toEqual(['cyber-16k', 'other'])
  })

  it('names a representative without inventing one', () => {
    expect(representative('a', ['a-ctx-1-compact-25', 'a'])).toBe('a')
    expect(representative('a', ['a-ctx-2-compact-50', 'a-ctx-1-compact-25'])).toBe('a-ctx-1-compact-25')
    expect(representative('a', [])).toBeUndefined()
  })
})

describe('nearest', () => {
  const points = [
    { id: 'a-ctx-1-compact-25', context: 1, percent: 25 },
    { id: 'a-ctx-2-compact-50', context: 2, percent: 50 },
    { id: 'a-ctx-2-compact-65', context: 2, percent: 65 },
  ]

  it('returns the exact point', () => {
    expect(nearest(points, { base: 'a', context: 2, percent: 65 })).toBe('a-ctx-2-compact-65')
  })

  it('snaps to the closest context, then the closest percent', () => {
    expect(nearest(points, { base: 'a', context: 9, percent: 30 })).toBe('a-ctx-2-compact-50')
    expect(nearest(points, { base: 'a', context: 2, percent: 64 })).toBe('a-ctx-2-compact-65')
  })

  it('returns undefined for an empty family', () => {
    expect(nearest([], { base: 'a', context: 1, percent: 25 })).toBeUndefined()
  })
})
