import { expect, test } from 'vitest'
import { searchForm } from './types'

test('searchForm: forgiving about doubled letters, і/ї, е/є, г/ґ and apostrophes', () => {
  const finds = (query: string, name: string) => searchForm(name).includes(searchForm(query))
  expect(finds('Касандра', 'Кассандра')).toBe(true)
  expect(finds('кассандра', 'Касандра')).toBe(true)
  expect(finds('квіл', 'Квіласі')).toBe(true)
  expect(finds('Ірина', 'Їрина')).toBe(true)
  expect(finds("пан'і", 'пані')).toBe(true)
  expect(finds('Ґава', 'Гава')).toBe(true)
  expect(finds('Гуля', 'Кассандра')).toBe(false)
})
