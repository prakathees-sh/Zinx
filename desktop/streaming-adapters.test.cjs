const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { StreamingProviderRegistry } = require('../src/streaming/registry.cjs')
const { createSearchCoordinator } = require('../src/streaming/search.cjs')
const { createMetadataCache } = require('../src/streaming/metadata.cjs')
const { createProviderAuthSnapshot } = require('../src/streaming/contract.cjs')
const { createAudiusProviderAdapter } = require('../src/streaming/adapters/audius.cjs')
const { createDeezerProviderAdapter } = require('../src/streaming/adapters/deezer.cjs')
const { createSpotifyProviderAdapter } = require('../src/streaming/adapters/spotify.cjs')

const ROOT = path.join(__dirname, '..')

function mockJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  }
}

test('M10.8: Audius adapter searches official v1 API, normalizes metadata, and builds handoffs', async () => {
  const seenRequests = []
  const adapter = createAudiusProviderAdapter({
    appName: 'ZINX-Test',
    getApiKey: () => 'secret-audius-key',
    fetchImpl: async (url, init) => {
      seenRequests.push({ url, headers: init?.headers })
      return mockJsonResponse({
        data: [
          {
            id: 'aud-1',
            title: 'Night Drive',
            duration: 245,
            is_streamable: true,
            user: { name: 'Synthwave Artist' },
            artwork: { '480x480': 'https://cdn.audius.co/art-480.jpg' },
          },
          {
            id: 'aud-2',
            title: 'Blocked Track',
            duration: 120,
            is_streamable: false,
            user: { name: 'Artist Two' },
            artwork: { '480x480': 'http://insecure.example.com/bad.jpg' },
          },
        ],
      })
    },
  })

  // API key must never appear on provider object
  assert.equal(JSON.stringify(adapter).includes('secret-audius-key'), false)

  const result = await adapter.search('night drive', { limit: 10 })
  assert.equal(result.providerId, 'audius')
  assert.equal(result.tracks.length, 2)
  assert.equal(result.tracks[0].artworkUrl, 'https://cdn.audius.co/art-480.jpg')
  assert.equal(result.tracks[1].isAvailable, false)
  assert.equal(result.tracks[1].artworkUrl, null)
  assert.match(seenRequests[0].url, /^https:\/\/api\.audius\.co\/v1\/tracks\/search\?/)
  assert.equal(seenRequests[0].headers['x-api-key'], 'secret-audius-key')

  const streamHandoff = await adapter.createPlaybackHandoff({
    trackRef: { sourceId: 'audius', id: 'aud-1' },
    mode: 'licensed-stream',
  })
  assert.equal(streamHandoff.accepted, true)
  assert.equal(streamHandoff.controls.play, true)
  assert.match(streamHandoff.endpoint, /^https:\/\/api\.audius\.co\/v1\/tracks\/aud-1\/stream\?/)

  const externalHandoff = await adapter.createPlaybackHandoff({
    trackRef: { sourceId: 'audius', id: 'aud-1' },
    mode: 'external-app',
  })
  assert.equal(externalHandoff.controls.play, false)
  assert.equal(externalHandoff.externalUrl, 'https://audius.co/tracks/aud-1')
})

test('M10.8: Deezer adapter searches official catalog API and respects playback terms', async () => {
  const adapter = createDeezerProviderAdapter({
    fetchImpl: async (url) => {
      assert.match(url, /^https:\/\/api\.deezer\.com\/search\?/)
      return mockJsonResponse({
        total: 42,
        next: 'https://api.deezer.com/search?q=horizon&index=25',
        data: [
          {
            id: 3135556,
            title: 'Harder, Better, Faster, Stronger',
            duration: 224,
            readable: true,
            explicit_lyrics: false,
            artist: { name: 'Daft Punk' },
            album: { title: 'Discovery', cover_big: 'https://e-cdns-images.dzcdn.net/images/cover/big.jpg' },
          },
        ],
      })
    },
  })

  const result = await adapter.search('harder')
  assert.equal(result.providerId, 'deezer')
  assert.equal(result.total, 42)
  assert.equal(result.hasMore, true)
  assert.equal(result.tracks[0].album, 'Discovery')

  // Full-track licensed-stream is explicitly rejected under Deezer public API terms
  const blocked = await adapter.createPlaybackHandoff({
    trackRef: { sourceId: 'deezer', id: '3135556' },
    mode: 'licensed-stream',
  })
  assert.equal(blocked.accepted, false)
  assert.equal(blocked.error.code, 'capability-unsupported')

  // Official embed handoff succeeds with controls disabled
  const embed = await adapter.createPlaybackHandoff({
    trackRef: { sourceId: 'deezer', id: '3135556' },
    mode: 'official-embed',
  })
  assert.equal(embed.accepted, true)
  assert.equal(embed.embedUrl, 'https://widget.deezer.com/widget/dark/track/3135556')
  assert.equal(embed.controls.play, false)
})

test('M10.8: Spotify adapter enforces OAuth token, market, error normalization, and Web Playback SDK handoff', async () => {
  const unauthed = createSpotifyProviderAdapter({
    fetchImpl: async () => mockJsonResponse({}),
  })
  await assert.rejects(() => unauthed.search('echo'), (err) => err.code === 'authentication-required')

  const seenRequests = []
  const adapter = createSpotifyProviderAdapter({
    market: 'US',
    getAccessToken: () => 'oauth-secret-token',
    authState: createProviderAuthSnapshot({
      providerId: 'spotify',
      status: 'authenticated',
      accountLabel: 'listener@example.com',
      scopes: ['streaming', 'user-read-private', 'user-modify-playback-state'],
    }),
    fetchImpl: async (url, init) => {
      seenRequests.push({ url, auth: init?.headers?.Authorization })
      return mockJsonResponse({
        tracks: {
          total: 1,
          next: null,
          items: [
            {
              id: '4cOdK2wGLETKBW3PvgPWqT',
              name: 'Sample Track',
              duration_ms: 213000,
              explicit: true,
              is_playable: true,
              artists: [{ name: 'Artist A' }, { name: 'Artist B' }],
              album: {
                name: 'Sample Album',
                images: [{ url: 'https://i.scdn.co/image/sample-cover' }],
              },
            },
          ],
        },
      })
    },
  })

  // Token must never leak into provider object
  assert.equal(JSON.stringify(adapter).includes('oauth-secret-token'), false)

  const result = await adapter.search('sample')
  assert.equal(result.providerId, 'spotify')
  assert.equal(result.tracks.length, 1)
  assert.deepEqual(result.tracks[0].artists, ['Artist A', 'Artist B'])
  assert.equal(result.tracks[0].durationSeconds, 213)
  assert.match(seenRequests[0].url, /^https:\/\/api\.spotify\.com\/v1\/search\?/)
  assert.match(seenRequests[0].url, /market=US/)
  assert.equal(seenRequests[0].auth, 'Bearer oauth-secret-token')

  const sdkHandoff = await adapter.createPlaybackHandoff({
    trackRef: { sourceId: 'spotify', id: '4cOdK2wGLETKBW3PvgPWqT' },
    mode: 'licensed-stream',
  })
  assert.equal(sdkHandoff.accepted, true)
  assert.equal(sdkHandoff.spotifyUri, 'spotify:track:4cOdK2wGLETKBW3PvgPWqT')
  assert.equal(sdkHandoff.controls.play, true)

  const rateLimited = createSpotifyProviderAdapter({
    getAccessToken: () => 'tok',
    fetchImpl: async () => mockJsonResponse({}, 429),
  })
  await assert.rejects(() => rateLimited.search('sample'), (err) => err.code === 'rate-limited')
})

test('M10.8: all three adapters integrate concurrently in StreamingProviderRegistry and SearchCoordinator', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(createAudiusProviderAdapter({
    fetchImpl: async () => mockJsonResponse({
      data: [{ id: 'shared-id', title: 'Same Title', duration: 180, user: { name: 'Audius Artist' } }],
    }),
  }))
  registry.register(createDeezerProviderAdapter({
    fetchImpl: async () => mockJsonResponse({
      total: 1,
      data: [{ id: 'shared-id', title: 'Same Title', duration: 180, artist: { name: 'Deezer Artist' } }],
    }),
  }))
  registry.register(createSpotifyProviderAdapter({
    getAccessToken: () => 'tok',
    fetchImpl: async () => mockJsonResponse({
      tracks: {
        total: 1,
        items: [{ id: 'shared-id', name: 'Same Title', duration_ms: 180000, artists: [{ name: 'Spotify Artist' }] }],
      },
    }),
  }))

  const coordinator = createSearchCoordinator({
    streamingRegistry: registry,
    metadataCache: createMetadataCache(),
  })
  const result = await coordinator.search('same title')
  assert.equal(result.state, 'populated')
  assert.equal(result.tracks.length, 3)
  assert.deepEqual(
    result.tracks.map((t) => t.sourceId).sort(),
    ['audius', 'deezer', 'spotify'],
  )
})

test('M10.8: adapter modules remain strictly platform-neutral and free of eval/privileged APIs', () => {
  const dir = path.join(ROOT, 'src/streaming/adapters')
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8')
    assert.doesNotMatch(code, /require\(['"](node:|electron)/, `Disallowed import in ${file}`)
    assert.doesNotMatch(code, /from\s+['"](node:|electron)/, `Disallowed ESM import in ${file}`)
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/, `Disallowed eval in ${file}`)
    assert.doesNotMatch(code, /window\.zinx|ipcRenderer|contextBridge/, `Disallowed desktop API in ${file}`)
  }
})
