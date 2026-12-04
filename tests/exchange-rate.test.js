import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createExchangeRateService, createHandler } from '../api/usd-try.js'

const NOW = Date.parse('2026-11-01T12:00:00.000Z')
const jsonResponse = payload => ({ ok: true, json: async () => payload })
const primaryPayload = { base: 'USD', date: '2026-10-30', rates: { TRY: 49.948 } }
const fallbackPayload = {
  result: 'success', base_code: 'USD', rates: { TRY: 50.12 },
  time_last_update_unix: Date.parse('2026-11-01T00:00:00Z') / 1000
}

function responseRecorder() {
  return {
    headers: {}, statusCode: null, body: null,
    setHeader(key, value) { this.headers[key] = value },
    end(text) { this.body = JSON.parse(text); this.ended = true }
  }
}

test('shares a valid primary result for one hour, then refreshes', async () => {
  let time = NOW
  let calls = 0
  const service = createExchangeRateService({ now: () => time, fetchImpl: async () => {
    calls++
    return jsonResponse(primaryPayload)
  } })
  const first = await service.getRate()
  assert.deepEqual(first, { rate: 49.948, rateDate: '2026-10-30', source: 'Frankfurter', fetchedAt: '2026-11-01T12:00:00.000Z', stale: false })
  time += 59 * 60 * 1000
  await service.getRate()
  assert.equal(calls, 1)
  time += 60 * 1000
  const refreshed = await service.getRate()
  assert.equal(calls, 2)
  assert.equal(refreshed.fetchedAt, '2026-11-01T13:00:00.000Z')
})

test('invalid rate, currency, date or primary HTTP error uses the fallback', async () => {
  const badResponses = [
    { ...primaryPayload, rates: { TRY: 0 } },
    { ...primaryPayload, rates: { TRY: -5 } },
    { ...primaryPayload, rates: { TRY: '49.948' } },
    { ...primaryPayload, rates: { TRY: NaN } },
    { ...primaryPayload, base: 'EUR' },
    { ...primaryPayload, date: '2026-02-30' },
    { ...primaryPayload, date: 'invalid' },
    null
  ]
  for (const invalid of badResponses) {
    const calls = []
    const service = createExchangeRateService({ now: () => NOW, fetchImpl: async url => {
      calls.push(url)
      return url.includes('frankfurter') ? jsonResponse(invalid) : jsonResponse(fallbackPayload)
    } })
    const result = await service.getRate()
    assert.equal(calls.length, 2)
    assert.equal(result.source, 'ExchangeRate-API')
    assert.equal(result.rate, 50.12)
    assert.equal(result.rateDate, '2026-11-01')
  }
  const service = createExchangeRateService({ fetchImpl: async url => url.includes('frankfurter')
    ? { ok: false, json: async () => { throw new Error('Must not read HTTP error body') } }
    : jsonResponse(fallbackPayload) })
  assert.equal((await service.getRate()).source, 'ExchangeRate-API')
})

test('provider timeout aborts primary and still tries the fallback', async () => {
  let primarySignal
  const service = createExchangeRateService({ timeoutMs: 10, fetchImpl: async (url, { signal }) => {
    if (url.includes('frankfurter')) {
      primarySignal = signal
      return new Promise(() => {})
    }
    return jsonResponse(fallbackPayload)
  } })
  const result = await service.getRate()
  assert.equal(primarySignal.aborted, true)
  assert.equal(result.source, 'ExchangeRate-API')
})

test('expired cached data survives a total outage and is marked stale', async () => {
  let time = NOW
  let offline = false
  const service = createExchangeRateService({ now: () => time, fetchImpl: async () => {
    if (offline) throw new Error('offline')
    return jsonResponse(primaryPayload)
  } })
  const first = await service.getRate()
  time += 2 * 60 * 60 * 1000
  offline = true
  const result = await service.getRate()
  assert.equal(result.rate, first.rate)
  assert.equal(result.fetchedAt, first.fetchedAt)
  assert.equal(result.stale, true)
})

test('concurrent calls share a single upstream request', async () => {
  let calls = 0
  const service = createExchangeRateService({ fetchImpl: async () => {
    calls++
    return jsonResponse(primaryPayload)
  } })
  const results = await Promise.all([service.getRate(), service.getRate(), service.getRate()])
  assert.equal(calls, 1)
  assert.equal(results.length, 3)
})

test('handler returns JSON with an hourly CDN cache and rejects other methods', async () => {
  let calls = 0
  const handler = createHandler({ getRate: async () => { calls++; return { ...primaryPayload, rate: 49.948, fetchedAt: new Date(NOW).toISOString(), stale: false } } }, { now: () => NOW })
  const success = responseRecorder()
  await handler({ method: 'GET' }, success)
  assert.equal(success.statusCode, 200)
  assert.equal(success.headers['Content-Type'], 'application/json; charset=utf-8')
  assert.match(success.headers['Cache-Control'], /s-maxage=3600/)
  const rejected = responseRecorder()
  await handler({ method: 'POST' }, rejected)
  assert.equal(rejected.statusCode, 405)
  assert.equal(rejected.headers.Allow, 'GET')
  assert.equal(calls, 1)
})

test('handler returns a short cache for stale data, and uncached 503 without any rate', async () => {
  const stale = responseRecorder()
  await createHandler({ getRate: async () => ({ rate: 49.948, fetchedAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(), stale: true }) }, { now: () => NOW })({ method: 'GET' }, stale)
  assert.equal(stale.statusCode, 200)
  assert.equal(stale.headers['Cache-Control'], 'public, max-age=0, s-maxage=60')
  const service = createExchangeRateService({ fetchImpl: async () => { throw new Error('offline') } })
  const failed = responseRecorder()
  await createHandler(service)({ method: 'GET' }, failed)
  assert.equal(failed.statusCode, 503)
  assert.equal(failed.headers['Cache-Control'], 'no-store')
  assert.equal(typeof failed.body.error, 'string')
})

test('handler serves valid JSON using a native Node ServerResponse', async t => {
  const expected = { rate: 49.948, rateDate: '2026-10-30', source: 'Frankfurter', fetchedAt: new Date(NOW).toISOString(), stale: false }
  const server = createServer(createHandler({ getRate: async () => expected }, { now: () => NOW }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/api/usd-try`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8')
  assert.match(response.headers.get('cache-control'), /s-maxage=3600/)
  assert.deepEqual(await response.json(), expected)
})

test('CDN cache respects the remaining lifetime of an already cached result', async () => {
  const response = responseRecorder()
  const handler = createHandler({ getRate: async () => ({
    rate: 49.948, fetchedAt: new Date(NOW - 59 * 60 * 1000).toISOString(), stale: false
  }) }, { now: () => NOW })
  await handler({ method: 'GET' }, response)
  assert.equal(response.headers['Cache-Control'], 'public, max-age=0, s-maxage=60')
})

test('invalid or future fetch timestamps disable CDN caching', async () => {
  for (const fetchedAt of [undefined, 'invalid', new Date(NOW + 60 * 1000).toISOString()]) {
    const response = responseRecorder()
    const handler = createHandler({ getRate: async () => ({ rate: 49.948, fetchedAt, stale: false }) }, { now: () => NOW })
    await handler({ method: 'GET' }, response)
    assert.equal(response.headers['Cache-Control'], 'no-store')
  }
})
