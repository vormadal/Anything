import { parseAmount } from './IngredientSheet'

describe('parseAmount', () => {
  it('treats a blank amount as no amount', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('   ')).toBeNull()
  })

  it('parses whole and decimal numbers, including zero', () => {
    expect(parseAmount('2')).toBe(2)
    expect(parseAmount('0.5')).toBe(0.5)
    expect(parseAmount('0')).toBe(0)
  })

  it('rejects negative and non-numeric amounts', () => {
    expect(parseAmount('-1')).toBe('invalid')
    expect(parseAmount('abc')).toBe('invalid')
  })
})
