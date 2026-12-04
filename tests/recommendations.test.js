import test from 'node:test'
import assert from 'node:assert/strict'
import { perfumes } from '../src/data.js'
import { perfumeProfiles } from '../src/perfume-profiles.js'
import { recommendPerfumes } from '../src/recommendations.js'

const vocab = {
  seasons: ['spring', 'summer', 'autumn', 'winter'],
  times: ['day', 'evening'],
  occasions: ['daily', 'office', 'special'],
  styles: ['fresh', 'sweet', 'floral', 'woody', 'dark', 'fruity']
}
const names = result => result.map(item => item.perfume.name)
const find = name => perfumes.find(perfume => perfume.name === name)
const armani = find('Armani Stronger With You Intense')
const hero = find('Burberry Hero')

test('editorial profiles cover all 70 catalogue names with valid, unique vocabulary', () => {
  assert.equal(perfumes.length, 70)
  assert.deepEqual(Object.keys(perfumeProfiles).sort(), perfumes.map(perfume => perfume.name).sort())
  for (const perfume of perfumes) {
    const profile = perfumeProfiles[perfume.name]
    assert.ok(['editorial', 'limited'].includes(profile.confidence), perfume.name)
    for (const [field, choices] of Object.entries(vocab)) {
      assert.ok(Array.isArray(profile[field]) && profile[field].length > 0, `${perfume.name}: ${field}`)
      assert.equal(new Set(profile[field]).size, profile[field].length, `${perfume.name}: duplicate ${field}`)
      assert.ok(profile[field].every(value => choices.includes(value)), `${perfume.name}: unknown ${field}`)
    }
  }
})

test('gender is an exact constraint, including Unisex, and results are unique', () => {
  for (const gender of ['Erkek', 'Kadın', 'Unisex']) {
    const result = recommendPerfumes(perfumes, { gender, styles: ['fresh', 'sweet'] })
    assert.ok(result.length > 0 && result.length <= 4)
    assert.ok(result.every(item => item.perfume.gender === gender))
    assert.equal(new Set(names(result)).size, result.length)
  }
  const repeated = [armani, armani, hero, hero]
  assert.equal(recommendPerfumes(repeated, {}).length, 2)
})

test('selected styles are OR choices and exclude other styles whenever a match exists', () => {
  const result = recommendPerfumes([armani, hero], {
    styles: ['fresh'], season: 'winter', time: 'evening', occasion: 'special'
  })
  assert.deepEqual(names(result), [hero.name])
  const either = recommendPerfumes([armani, hero], { styles: ['fresh', 'sweet'] })
  assert.deepEqual(names(either), [armani.name, hero.name])
  assert.ok(either.every(item => item.score === 6))
})

test('style weighs six once, other matched preferences weigh two, and reasons name only real matches', () => {
  const answers = { gender: 'all', styles: ['fresh', 'woody'], season: 'winter', time: 'day', occasion: 'office' }
  const result = recommendPerfumes(perfumes, answers)
  assert.ok(result.length > 0)
  for (const item of result) {
    const profile = perfumeProfiles[item.perfume.name]
    let expectedScore = profile.styles.some(style => answers.styles.includes(style)) ? 6 : 0
    for (const [type, field] of [['season', 'seasons'], ['time', 'times'], ['occasion', 'occasions']]) {
      if (profile[field].includes(answers[type])) expectedScore += 2
    }
    assert.equal(item.score, expectedScore)
    assert.ok(item.reasons.length > 0)
    for (const reason of item.reasons) {
      const field = { style: 'styles', season: 'seasons', time: 'times', occasion: 'occasions' }[reason.type]
      assert.ok(profile[field].includes(reason.value))
      assert.ok(reason.type === 'style' ? answers.styles.includes(reason.value) : answers[reason.type] === reason.value)
    }
  }
  assert.ok(result.every((item, index) => !index || result[index - 1].score >= item.score))
})

test('preferences do not cause unrelated zero-score padding; absent styles may fall back to actual other matches', () => {
  assert.deepEqual(recommendPerfumes([armani], { styles: ['fresh'], season: 'summer', time: 'day', occasion: 'office' }), [])
  assert.deepEqual(recommendPerfumes([armani], { season: 'summer', time: 'day', occasion: 'office' }), [])
  const fallback = recommendPerfumes([armani], { styles: ['fresh'], season: 'winter' })
  assert.equal(fallback.length, 1)
  assert.equal(fallback[0].score, 2)
  assert.deepEqual(fallback[0].reasons, [{ type: 'season', value: 'winter' }])
})

test('fully flexible answers give deterministic varied picks without manufactured match reasons', () => {
  const flexible = { gender: 'all', styles: [], season: 'any', time: 'any', occasion: 'any' }
  const first = recommendPerfumes(perfumes, flexible)
  const second = recommendPerfumes(perfumes, flexible)
  assert.deepEqual(first, second)
  assert.equal(first.length, 4)
  assert.ok(first.every(item => item.score === 0 && item.reasons.length === 0))
  assert.ok(new Set(first.map(item => item.perfume.family)).size >= 3)
  assert.ok(new Set(first.flatMap(item => perfumeProfiles[item.perfume.name].styles)).size >= 4)
  const genderOnly = recommendPerfumes(perfumes, { gender: 'Kadın' })
  assert.equal(genderOnly.length, 4)
  assert.ok(genderOnly.every(item => item.perfume.gender === 'Kadın'))
})

test('all-category score ties include equally suitable women and unisex before repeating a category', () => {
  const answers = { gender: 'all', styles: ['fresh'], season: 'summer', time: 'day', occasion: 'office' }
  const result = recommendPerfumes(perfumes, answers)
  assert.equal(result.length, 4)
  assert.ok(result.every(item => item.score === 12))
  assert.deepEqual(result.slice(0, 3).map(item => item.perfume.gender), ['Erkek', 'Kadın', 'Unisex'])
  assert.deepEqual(names(result), [
    'Chanel Allure Homme Sport', 'Amyris Femme', 'Blue Talisman', 'Creed Aventus'
  ])
  assert.deepEqual(result, recommendPerfumes(perfumes, answers))
})

test('category diversity never promotes a lower score and exact gender ties keep catalogue order', () => {
  const candidates = ['Chanel Allure Homme Sport', 'Creed Aventus', 'Dior Sauvage', 'Amyris Femme', 'Ombre Nomade'].map(find)
  const answers = { gender: 'all', styles: ['woody', 'fresh', 'dark'], season: 'summer', time: 'day', occasion: 'office' }
  const result = recommendPerfumes(candidates, answers)
  assert.ok(result.every(item => item.score === 12))
  assert.ok(!names(result).includes('Ombre Nomade'))
  assert.ok(result.every((item, index) => !index || result[index - 1].score >= item.score))
  assert.deepEqual(names(recommendPerfumes(candidates, { ...answers, gender: 'Erkek' })), [
    'Chanel Allure Homme Sport', 'Creed Aventus', 'Dior Sauvage'
  ])
})

test('same-category ties retain catalogue order and hidden ratings, longevity or projection never affect recommendations', () => {
  const candidates = [armani, hero]
  assert.deepEqual(names(recommendPerfumes(candidates, { styles: ['woody'] })), candidates.map(perfume => perfume.name))
  const altered = candidates.map((perfume, index) => ({
    ...perfume, rating: index ? 0 : 100000, longevity: 'unknown', sillage: 'unknown', priceUsd: 99999
  }))
  assert.deepEqual(
    recommendPerfumes(altered, { styles: ['woody'] }).map(({ perfume, reasons, score }) => ({ name: perfume.name, reasons, score })),
    recommendPerfumes(candidates, { styles: ['woody'] }).map(({ perfume, reasons, score }) => ({ name: perfume.name, reasons, score }))
  )
})

test('invalid or missing answers and metadata are safe, with a bounded result limit', () => {
  assert.deepEqual(recommendPerfumes(null, null), [])
  assert.deepEqual(recommendPerfumes([null, {}, { name: 'Unknown private formula' }, { name: '__proto__' }], {}), [])
  assert.equal(recommendPerfumes(perfumes).length, 4)
  assert.equal(recommendPerfumes(perfumes, null).length, 4)
  assert.equal(recommendPerfumes(perfumes, { gender: 'bad', styles: 'fresh', season: 'bad', time: {}, occasion: null }).length, 4)
  assert.equal(recommendPerfumes(perfumes, {}, 99).length, 4)
  assert.equal(recommendPerfumes(perfumes, {}, 2.9).length, 2)
  assert.deepEqual(recommendPerfumes(perfumes, {}, 0), [])
  assert.deepEqual(recommendPerfumes(perfumes, {}, -1), [])
})

test('recommendations preserve input and answer objects and return original perfume references', () => {
  const frozen = Object.freeze([armani, hero].map(perfume => Object.freeze({
    ...perfume, notes: Object.freeze([...perfume.notes])
  })))
  const answers = Object.freeze({ gender: 'all', styles: Object.freeze(['woody', 'woody', 'invalid']), season: 'winter' })
  const before = JSON.stringify(frozen)
  const result = recommendPerfumes(frozen, answers)
  assert.equal(JSON.stringify(frozen), before)
  assert.deepEqual(answers.styles, ['woody', 'woody', 'invalid'])
  assert.ok(result.every(item => frozen.includes(item.perfume)))
})
