const test = require('node:test')
const assert = require('node:assert/strict')

const {
  DEFAULT_UNKNOWN_ARTIST,
  DEFAULT_UNTITLED_ALBUM,
  DEFAULT_UNTITLED_TRACK,
  createMetadataCache,
  normalizeArtworkUrl,
  normalizeProviderAlbum,
  normalizeProviderArtist,
  normalizeProviderTrackMetadata,
  toTrackDisplayMetadata,
  validateArtworkUrl,
} = require('../src/streaming/metadata.cjs')
const { DEFAULT_BRAND_ACCENT } = require('../src/ui/utils/artworkAccent.cjs')

test('M10.3: validates artwork URLs and strips unsafe or credentialed URLs', () => {
  assert.equal(validateArtworkUrl(null).valid, true)
  assert.equal(validateArtworkUrl(undefined).url, null)
  assert.equal(validateArtworkUrl('https://cdn.example.com/cover.jpg').valid, true)
  assert.equal(normalizeArtworkUrl('https://cdn.example.com/cover.jpg'), 'https://cdn.example.com/cover.jpg')

  const invalidUrls = [
    'http://cdn.example.com/insecure.jpg',
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'file:///etc/passwd',
    'https://user:pass@cdn.example.com/cover.jpg',
    'https://cdn.example.com/bad\u0000path.jpg',
    'not-a-url',
  ]
  for (const bad of invalidUrls) {
    assert.equal(validateArtworkUrl(bad).valid, false, `Expected invalid URL: ${bad}`)
    assert.equal(normalizeArtworkUrl(bad), null)
    assert.throws(() => normalizeArtworkUrl(bad, { strict: true }), /Invalid artwork URL/)
  }
})

test('M10.3: normalizes track, album, and artist metadata while handling missing fields', () => {
  const artist = normalizeProviderArtist('provider-alpha', {
    id: 'artist-1',
    name: '',
    genres: ['Ambient', 'Ambient', 'Electronic'],
    imageUrl: 'http://insecure.example.com/a.jpg',
  })
  assert.equal(artist.entityType, 'artist')
  assert.equal(artist.sourceId, 'provider-alpha')
  assert.equal(artist.name, DEFAULT_UNKNOWN_ARTIST)
  assert.deepEqual(artist.genres, ['Ambient', 'Electronic'])
  assert.equal(artist.imageUrl, null)
  assert.equal(artist.isIncomplete, true)

  const album = normalizeProviderAlbum('provider-alpha', {
    id: 'album-1',
    title: '  ',
    artists: [],
    releaseDate: '2026-08-14',
    artworkUrl: 'https://cdn.example.com/album.jpg',
    trackCount: 10,
  })
  assert.equal(album.entityType, 'album')
  assert.equal(album.title, DEFAULT_UNTITLED_ALBUM)
  assert.deepEqual(album.artists, [DEFAULT_UNKNOWN_ARTIST])
  assert.equal(album.year, 2026)
  assert.equal(album.trackCount, 10)
  assert.equal(album.artworkUrl, 'https://cdn.example.com/album.jpg')
  assert.equal(album.isIncomplete, true)

  const incompleteTrack = normalizeProviderTrackMetadata('provider-alpha', {
    id: 'track-incomplete',
    title: null,
    artists: [],
    durationSeconds: -5,
    artworkUrl: 'javascript:alert(1)',
    album: { id: 'album-1', title: 'Midnight' },
  })
  assert.equal(incompleteTrack.title, DEFAULT_UNTITLED_TRACK)
  assert.deepEqual(incompleteTrack.artists, [DEFAULT_UNKNOWN_ARTIST])
  assert.equal(incompleteTrack.durationSeconds, null)
  assert.equal(incompleteTrack.artworkUrl, null)
  assert.equal(incompleteTrack.album, 'Midnight')
  assert.equal(incompleteTrack.albumId, 'album-1')
  assert.equal(incompleteTrack.isIncomplete, true)

  const display = toTrackDisplayMetadata(incompleteTrack)
  assert.equal(display.sourceId, 'provider-alpha')
  assert.equal(display.id, 'track-incomplete')
  assert.equal(display.durationMs, 0)
  assert.equal(display.artworkUrl, undefined)
  assert.equal(display.album.id, 'album-1')

  // Rejects credential secrets in metadata
  assert.throws(() => normalizeProviderTrackMetadata('provider-alpha', {
    id: 'secret-track',
    title: 'Secret',
    accessToken: 'leak',
  }), /Sensitive credential/)
})

test('M10.3: preserves source-qualified identity across collisions and identical titles', () => {
  const alphaTrack = normalizeProviderTrackMetadata('alpha', {
    id: 'same-id',
    title: 'Echo',
    artists: ['Artist A'],
    durationSeconds: 180,
  })
  const betaTrack = normalizeProviderTrackMetadata('beta', {
    id: 'same-id',
    title: 'Echo',
    artists: ['Artist B'],
    durationSeconds: 195,
  })
  const alphaTwin = normalizeProviderTrackMetadata('alpha', {
    id: 'other-id',
    title: 'Echo',
    artists: ['Artist A'],
    durationSeconds: 180,
  })

  assert.notEqual(alphaTrack.identityKey, betaTrack.identityKey)
  assert.notEqual(alphaTrack.identityKey, alphaTwin.identityKey)

  const cache = createMetadataCache()
  cache.set(alphaTrack)
  cache.set(betaTrack)
  cache.set(alphaTwin)

  assert.equal(cache.get(alphaTrack.identityKey).sourceId, 'alpha')
  assert.equal(cache.get(betaTrack.identityKey).sourceId, 'beta')
  assert.equal(cache.get(alphaTwin.identityKey).id, 'other-id')
  assert.equal(cache.getStats().size, 3)
})

test('M10.3: metadata cache enforces LRU eviction, TTL expiration, invalidation, and reuses artwork accent cache', async () => {
  let clock = 1000
  const cache = createMetadataCache({
    maxEntries: 2,
    ttlMs: 500,
    now: () => clock,
    accentMaxEntries: 4,
  })

  const t1 = normalizeProviderTrackMetadata('alpha', { id: '1', title: 'One', artists: ['A'], durationSeconds: 100 })
  const t2 = normalizeProviderTrackMetadata('alpha', { id: '2', title: 'Two', artists: ['A'], durationSeconds: 100 })
  const t3 = normalizeProviderTrackMetadata('beta', { id: '3', title: 'Three', artists: ['B'], durationSeconds: 100 })

  cache.set(t1)
  cache.set(t2)
  // Touch t1 so t2 becomes least recently used
  assert.equal(cache.get(t1.identityKey).id, '1')
  cache.set(t3)

  assert.equal(cache.has(t2.identityKey), false)
  assert.equal(cache.has(t1.identityKey), true)
  assert.equal(cache.has(t3.identityKey), true)
  assert.equal(cache.getStats().evictions, 1)

  // TTL expiration
  clock = 1600
  assert.equal(cache.get(t1.identityKey), undefined)
  assert.equal(cache.has(t3.identityKey), false)

  // Provider update invalidation
  cache.set(t1)
  cache.set(t3)
  assert.equal(cache.notifyProviderUpdated('alpha'), 1)
  assert.equal(cache.has(t1.identityKey), false)
  assert.equal(cache.has(t3.identityKey), true)

  // Artwork accent cache reuse + invalid URL fallback
  let decodeCalls = 0
  const accent1 = await cache.resolveTrackAccent('https://cdn.example.com/art.png', {
    decodePixels: async () => {
      decodeCalls += 1
      return [120, 80, 220, 255]
    },
  })
  const accent2 = await cache.resolveTrackAccent('https://cdn.example.com/art.png', {
    decodePixels: async () => {
      decodeCalls += 1
      return [120, 80, 220, 255]
    },
  })
  assert.equal(accent1, accent2)
  assert.equal(decodeCalls, 1)
  assert.equal(cache.getArtworkAccentCache().size(), 1)

  // Invalid artwork never invokes decoder
  const fallback = await cache.resolveTrackAccent('javascript:alert(1)', {
    decodePixels: async () => {
      decodeCalls += 1
      return [255, 0, 0, 255]
    },
  })
  assert.equal(fallback, DEFAULT_BRAND_ACCENT)
  assert.equal(decodeCalls, 1)

  cache.invalidateAll()
  assert.equal(cache.getStats().size, 0)
  assert.equal(cache.getArtworkAccentCache().size(), 0)
})
