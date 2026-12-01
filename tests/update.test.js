import assert from 'node:assert/strict'
import test from 'node:test'

import { buildNumber, checkForUpdate, describeResult, osName } from '../app/update.js'

const manifest = (over = {}) => ({
  build: 69,
  version: '0.2.0',
  notes: 'b69',
  url: 'https://example.invalid/MGDMT-b69.zip',
  sha256: 'a'.repeat(64),
  ...over,
})

const response = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  async json() {
    return body
  },
})

test('buildNumber reads the bNN out of a build stamp', () => {
  assert.equal(buildNumber('b68 · 2026-11-27'), 68)
  assert.equal(buildNumber('goobable build: b68'), 68)
  assert.equal(buildNumber('b7'), 7)
  assert.equal(buildNumber('no build here'), null)
  assert.equal(buildNumber(null), null)
})

test('a newer remote build is an update, with the manifest fields carried over', async () => {
  const seen = []
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    now: () => 1234,
    fetchImpl: async (url) => {
      seen.push(url)
      return response(manifest())
    },
  })
  assert.equal(result.state, 'update')
  assert.equal(result.build, 69)
  assert.equal(result.url, 'https://example.invalid/MGDMT-b69.zip')
  assert.equal(result.sha256, 'a'.repeat(64))
  assert.deepEqual(seen, ['https://example.invalid/update.json?t=1234'])
})

test('an equal or older remote build is not an update', async () => {
  for (const build of [68, 67]) {
    const result = await checkForUpdate({
      url: 'https://example.invalid/update.json',
      localBuild: 68,
      fetchImpl: async () => response(manifest({ build })),
    })
    assert.equal(result.state, 'current')
    assert.equal(result.build, build)
  }
})

test('no endpoint configured means no request at all', async () => {
  let called = false
  const result = await checkForUpdate({
    url: null,
    localBuild: 68,
    fetchImpl: async () => {
      called = true
      return response(manifest())
    },
  })
  assert.equal(result.state, 'unconfigured')
  assert.equal(called, false)
})

test('http errors and unreadable bodies fail quietly', async () => {
  const notFound = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => response(null, { ok: false, status: 404 }),
  })
  assert.equal(notFound.state, 'unavailable')

  const badJson = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad')
      },
    }),
  })
  assert.equal(badJson.state, 'unavailable')
})

test('a manifest without a build number or with a non-http url is ignored', async () => {
  const noBuild = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => response(manifest({ build: 'latest' })),
  })
  assert.equal(noBuild.state, 'unavailable')

  const badUrl = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => response(manifest({ url: 'javascript:alert(1)' })),
  })
  assert.equal(badUrl.state, 'unavailable')
})

test('a hanging endpoint times out instead of delaying boot', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    timeoutMs: 25,
    fetchImpl: (url, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const err = new Error('aborted')
          err.name = 'AbortError'
          reject(err)
        })
      }),
  })
  assert.equal(result.state, 'unavailable')
  assert.equal(result.reason, 'timeout')
})

test('an http manifest is refused before any request is made', async () => {
  let called = false
  const result = await checkForUpdate({
    url: 'http://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => {
      called = true
      return response(manifest())
    },
  })
  assert.equal(result.state, 'unavailable')
  assert.match(result.reason, /insecure/)
  assert.equal(called, false)
})

test('loopback http is allowed for local testing', async () => {
  const result = await checkForUpdate({
    url: 'http://127.0.0.1:8931/update.json',
    localBuild: 68,
    fetchImpl: async () => response(manifest()),
  })
  assert.equal(result.state, 'update')
})

test('an http archive url in the manifest is refused', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    fetchImpl: async () => response(manifest({ url: 'http://example.invalid/x.zip' })),
  })
  assert.equal(result.state, 'unavailable')
  assert.equal(result.reason, 'insecure url')
})

test('describeResult says what the dev screen should show', () => {
  assert.equal(describeResult({ state: 'update', build: 69 }, { localBuild: 68 }), 'Update b69 available')
  assert.equal(describeResult({ state: 'current', build: 68 }, { localBuild: 68 }), 'Up to date (b68)')
  assert.equal(describeResult({ state: 'unconfigured' }), 'No update manifest configured')
  assert.equal(describeResult({ state: 'unavailable', reason: 'timeout' }), 'Could not check (timeout)')
  assert.equal(describeResult(null), 'Not checked yet')
})

test('osName reads the two webviews apart', () => {
  // What WebView2 and WKWebView actually put in front of the app.
  assert.equal(osName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/158 Safari/537.36'), 'windows')
  assert.equal(osName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'), 'macos')
  assert.equal(osName('Mozilla/5.0 (X11; Linux x86_64)'), 'other')
  assert.equal(osName(''), 'other')
})

test('a macOS window is offered the macOS archive', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    os: 'macos',
    fetchImpl: async () => response(manifest({
      macos: { url: 'https://example.invalid/MGDMT-macos-b69.zip', sha256: 'b'.repeat(64) },
    })),
  })
  assert.equal(result.state, 'update')
  assert.equal(result.url, 'https://example.invalid/MGDMT-macos-b69.zip')
  assert.equal(result.sha256, 'b'.repeat(64))
})

test('a Windows window keeps the default archive even when a macos one exists', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    os: 'windows',
    fetchImpl: async () => response(manifest({
      macos: { url: 'https://example.invalid/MGDMT-macos-b69.zip', sha256: 'b'.repeat(64) },
    })),
  })
  assert.equal(result.url, 'https://example.invalid/MGDMT-b69.zip')
  assert.equal(result.sha256, 'a'.repeat(64))
})

test('a manifest written before macOS existed still works', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    os: 'macos',
    fetchImpl: async () => response(manifest()),
  })
  assert.equal(result.state, 'update')
  assert.equal(result.url, 'https://example.invalid/MGDMT-b69.zip')
})

test('an http macOS archive is not offered, and the default is used instead', async () => {
  const result = await checkForUpdate({
    url: 'https://example.invalid/update.json',
    localBuild: 68,
    os: 'macos',
    fetchImpl: async () => response(manifest({
      macos: { url: 'http://example.invalid/MGDMT-macos-b69.zip', sha256: 'b'.repeat(64) },
    })),
  })
  assert.equal(result.state, 'update')
  assert.equal(result.url, 'https://example.invalid/MGDMT-b69.zip')
  assert.equal(result.sha256, 'a'.repeat(64))
})
