import test from 'node:test'
import assert from 'node:assert/strict'
import { filterPerfumes, normalizeSearch } from '../src/catalog.js'
import { archivedPerfumes } from '../src/archived-perfumes.js'
import { categories, perfumes } from '../src/data.js'

const sample = [
  { id: 'a', name: 'İris', gender: 'Kadın', family: 'Çiçeksi', notes: ['gül', 'misk'], priceUsd: 17 },
  { id: 'b', name: 'Amber', gender: 'Erkek', family: 'Odunsu', notes: ['amber', 'vanilya'], priceUsd: 50 },
  { id: 'c', name: 'Nane', gender: 'Unisex', family: 'Yeşil', notes: ['nane', 'misk'], priceUsd: 9 },
  { id: 'd', name: 'Koyu vanilya', gender: 'Kadın', family: 'Amber', notes: ['koyu vanilya'], priceUsd: 17 }
]
const ids = result => result.map(perfume => perfume.id)

test('no selection returns the complete catalogue in its original order', () => {
  assert.deepEqual(filterPerfumes(perfumes), perfumes)
  assert.notStrictEqual(filterPerfumes(perfumes), perfumes)
})

test('only the supplied 60 ml assortment is public, with updated USD prices and category counts', () => {
  assert.equal(new Set(ids(perfumes)).size, 75)
  assert.equal(perfumes.length, 75)
  assert.ok(perfumes.every(perfume => perfume.volumeMl === 60 && perfume.priceUsd > 0))
  assert.deepEqual(categories.map(category => category.count), [75, 23, 20, 32])

  const updatedPrices = {
    'Erkek-d-g-the-one-for-men': 17,
    'Erkek-versace-dylan-blue': 17,
    'Erkek-versace-oud-noir': 17,
    'Unisex-black-orchid': 17,
    'Unisex-vanilla-powder': 17,
    'Unisex-vanilla-sex': 17,
    'Kadın-l-interdit-rouge': 17,
    'Kadın-vendetta-donna': 18,
    'Erkek-althair': 22,
    'Kadın-my-way': 17,
    'Erkek-balmain-carbone': 40,
    'Kadın-prada-paradoxe-intense': 17,
    'Unisex-amouage-outlands': 25
  }
  const byId = new Map(perfumes.map(perfume => [perfume.id, perfume]))
  for (const [id, price] of Object.entries(updatedPrices)) assert.equal(byId.get(id)?.priceUsd, price, id)
  for (const perfume of archivedPerfumes) assert.ok(!byId.has(perfume.id), perfume.id)
  assert.equal(byId.get('Kadın-chloe-nomade')?.name, 'Chloé Nomade')
  assert.deepEqual(byId.get('Erkek-creed-aventus-absolu')?.aliases, ['Creed Absolu Aventus'])
  assert.equal(byId.get('Erkek-althair')?.name, 'Althaïr')
  assert.deepEqual(byId.get('Erkek-althair')?.aliases, ['Althair', 'Altheir'])
})

test('multiple genders and notes each use OR, while filter groups use AND', () => {
  assert.deepEqual(ids(filterPerfumes(sample, { genders: ['Kadın', 'Unisex'] })), ['a', 'c', 'd'])
  assert.deepEqual(ids(filterPerfumes(sample, { notes: ['gül', 'nane'] })), ['a', 'c'])
  assert.deepEqual(ids(filterPerfumes(sample, {
    genders: ['Kadın', 'Erkek'], notes: ['gül', 'nane']
  })), ['a'])
})

test('note selection uses exact keys rather than matching substrings', () => {
  assert.deepEqual(ids(filterPerfumes(sample, { notes: ['vanilya'] })), ['b'])
  assert.deepEqual(ids(filterPerfumes(sample, { notes: ['koyu vanilya'] })), ['d'])
  assert.deepEqual(filterPerfumes(sample, { notes: ['not-in-catalogue'] }), [])
})

test('canonical note keys survive display-language changes', () => {
  const translated = [
    { ...sample[0], notes: ['rose', 'musk'], noteKeys: ['gül', 'misk'] },
    { ...sample[1], notes: ['عنبر', 'فانيليا'], noteKeys: ['amber', 'vanilya'] }
  ]
  assert.deepEqual(ids(filterPerfumes(translated, { notes: ['gül'] })), ['a'])
  assert.deepEqual(ids(filterPerfumes(translated, { notes: ['vanilya'] })), ['b'])
  assert.deepEqual(ids(filterPerfumes(translated, { notes: ['misk'], query: 'rose' })), ['a'])
  assert.deepEqual(ids(filterPerfumes(translated, { query: 'فانيليا' })), ['b'])
})

test('query, favorites and multiple selections combine without overriding each other', () => {
  const options = {
    genders: ['Kadın', 'Unisex'], notes: ['gül', 'misk'],
    query: '  CICEKSI  ', favorites: ['a', 'b'], onlyFavorites: true
  }
  assert.deepEqual(ids(filterPerfumes(sample, options)), ['a'])
  assert.deepEqual(filterPerfumes(sample, { ...options, favorites: [] }), [])
  assert.deepEqual(ids(filterPerfumes(sample, { favorites: ['b'] })), ['a', 'b', 'c', 'd'])
})

test('search normalizes Turkish I/İ/ı and accents for names, families and notes', () => {
  assert.equal(normalizeSearch('İRIS ı Çiçek Şeftalİ'), 'iris i cicek seftali')
  assert.deepEqual(ids(filterPerfumes(sample, { query: 'iris' })), ['a'])
  assert.deepEqual(ids(filterPerfumes(sample, { query: 'ciceksi' })), ['a'])
  assert.deepEqual(ids(filterPerfumes(sample, { query: 'GÜL' })), ['a'])
  assert.ok(filterPerfumes(perfumes, { query: 'imagination' }).some(perfume => perfume.name === 'Imagination'))
})

test('search finds brands, corrected names and existing catalogue names', () => {
  assert.deepEqual(ids(filterPerfumes(perfumes, { query: 'givenchy linterdit rouge' })), ['Kadın-l-interdit-rouge'])
  assert.deepEqual(ids(filterPerfumes(perfumes, { query: "L'Interdit Rouge" })), ['Kadın-l-interdit-rouge'])
  assert.deepEqual(ids(filterPerfumes(perfumes, { query: 'burberry goodness' })), ['Kadın-burberry-goodness'])
  assert.deepEqual(filterPerfumes(perfumes, { query: 'huram blanc' }), [])
})

test('price sorting is numeric in both directions and equal prices keep catalogue order', () => {
  assert.deepEqual(ids(filterPerfumes(sample, { sort: 'price-asc' })), ['c', 'a', 'd', 'b'])
  assert.deepEqual(ids(filterPerfumes(sample, { sort: 'price-desc' })), ['b', 'a', 'd', 'c'])
  const ascending = filterPerfumes(perfumes, { sort: 'price-asc' })
  const descending = filterPerfumes(perfumes, { sort: 'price-desc' })
  assert.ok(ascending.every((perfume, index) => !index || ascending[index - 1].priceUsd <= perfume.priceUsd))
  assert.ok(descending.every((perfume, index) => !index || descending[index - 1].priceUsd >= perfume.priceUsd))
})

test('name sorting follows the chosen locale, and filtering or sorting never mutates input', () => {
  const frozen = Object.freeze(sample.map(perfume => Object.freeze({
    ...perfume, notes: Object.freeze([...perfume.notes])
  })))
  const options = Object.freeze({
    genders: Object.freeze(['Kadın', 'Unisex']), notes: Object.freeze(['misk']), sort: 'name', locale: 'tr-TR'
  })
  assert.deepEqual(ids(filterPerfumes(frozen, options)), ['a', 'c'])
  assert.deepEqual(ids(filterPerfumes(frozen, { sort: 'name' })), ['b', 'a', 'd', 'c'])
  assert.deepEqual(ids(frozen), ['a', 'b', 'c', 'd'])
  assert.deepEqual(frozen[0].notes, ['gül', 'misk'])
})
