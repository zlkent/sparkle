import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { once } from 'node:events'
import 'tsx/cjs'

const require = createRequire(import.meta.url)
const origin = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const config = { extensionApiEnabled: true, extensionApiAllowedOrigins: [origin + '/'] }

// Stub the Electron configuration and port selector, but use the real HTTP server and cache.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JavaScript test helper
function stub(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
stub('../src/main/config/index.ts', {
  getAppConfig: async () => ({ ...config }),
  patchAppConfig: async (patch) => Object.assign(config, patch)
})
stub('../src/main/resolve/server.ts', {
  findAvailablePort: async () => {
    const server = createServer().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const { port } = server.address()
    server.close()
    await once(server, 'close')
    return port
  }
})
const api = require('../src/main/resolve/extensionApi.ts')
const cache = require('../src/main/core/connectionCache.ts')
const fixture = {
  id: 'a',
  start: '2026-01-01T00:00:00Z',
  metadata: { host: 'Example.com', destinationIP: '192.0.2.1' },
  chains: ['proxy', 'group'],
  rule: 'Domain'
}
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JavaScript test helper
const request = (host = 'example.com:443', headers = {}, method = 'GET') =>
  fetch(
    'http://127.0.0.1:' +
      api.extensionApiPort +
      '/ext/v1/connection?url=' +
      encodeURIComponent(host),
    {
      method,
      headers: {
        'X-Sparkle-Extension-Origin': origin,
        Authorization: 'Bearer ' + config.extensionApiToken,
        ...headers
      }
    }
  )

try {
  await api.startExtensionApiServer()
  assert.ok(config.extensionApiToken)
  assert.equal((await request(undefined, { Origin: 'https://example.org' })).status, 403)
  assert.equal((await request(undefined, { Authorization: '' })).status, 401)
  const preflight = await request(undefined, { Origin: origin, Authorization: '' }, 'OPTIONS')
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers'), /x-sparkle-extension-origin/i)
  assert.equal((await request('chrome://settings')).status, 400)
  assert.equal((await (await request()).json()).matched, false)
  cache.updateConnectionCache({ connections: [fixture] })
  const response = await request('https://example.com/')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const sample = await response.json()
  assert.equal(sample.isProxied, true)
  assert.equal(sample.isActive, true)
  assert.equal((await (await request('192.0.2.1')).json()).matched, true)
  const sniffed = {
    ...fixture,
    id: 'b',
    chains: ['DIRECT'],
    metadata: { sniffHost: 'example.com' }
  }
  cache.updateConnectionCache({ connections: [sniffed] })
  assert.equal((await (await request()).json()).isProxied, false)
  cache.updateConnectionCache({ connections: [] })
  const closed = await (await request()).json()
  assert.equal(closed.isActive, false)
  assert.equal(closed.timestamp, sample.timestamp)
  const now = Date.now
  try {
    Date.now = () => now() + 31000
    assert.equal(cache.matchConnectionByHost('example.com'), undefined)
  } finally {
    Date.now = now
  }
  const oldToken = config.extensionApiToken
  await api.resetExtensionApiToken()
  assert.equal((await request(undefined, { Authorization: 'Bearer ' + oldToken })).status, 401)
  assert.equal((await request()).status, 200)
  await Promise.all([api.restartExtensionApiServer(), api.restartExtensionApiServer()])
  assert.equal((await request()).status, 200)
  config.extensionApiEnabled = false
  await api.restartExtensionApiServer()
  assert.equal(api.extensionApiPort, undefined)
  cache.updateConnectionCache({ connections: [fixture] })
  assert.equal(cache.matchConnectionByHost('example.com'), undefined)
  console.log('PASS: extension HTTP auth, Origin, connection lifecycle, reset and restart')
} finally {
  await api.stopExtensionApiServer()
}
