const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MAX_NAVIGATION_HISTORY,
  aggregateAlbums,
  aggregateArtists,
  canGoBack,
  canGoForward,
  createNavigationHistory,
  getCurrentRoute,
  goBack,
  goForward,
  pushNavigation,
  reconcileNavigationRoute,
  replaceCurrentNavigation,
  sortAlbums,
  sortArtists,
  sortPlaylists,
  sortTracks,
} = require('../src/library/libraryBrowse.cjs')

function makeTrack(overrides) {
  return {
    id: overrides.id,
    sourceId: overrides.sourceId ?? 'local-library',
    title: overrides.title ?? `Track ${overrides.id}`,
    artists: overrides.artists ?? [{ id: 'a1', name: 'Artist One' }],
    album: overrides.album,
    durationMs: overrides.durationMs ?? 180000,
    albumArtist: overrides.albumArtist,
    trackNumber: overrides.trackNumber,
    discNumber: overrides.discNumber,
    year: overrides.year,
    addedAt: overrides.addedAt,
  }
}

test('aggregateArtists handles multiple artists, case/whitespace normalization, counts, and source boundaries', () => {
  const tracks = [
    makeTrack({
      id: '1',
      sourceId: 'local-library',
      artists: [{ id: 'a1', name: '  Alice  ' }, { id: 'b1', name: 'Bob' }],
      album: { id: 'alb-1', title: 'First', artists: [{ id: 'a1', name: 'Alice' }] },
      addedAt: 100,
    }),
    makeTrack({
      id: '2',
      sourceId: 'local-library',
      artists: [{ id: 'a2', name: 'alice' }],
      album: { id: 'alb-2', title: 'Second', artists: [{ id: 'a2', name: 'alice' }] },
      addedAt: 200,
    }),
    makeTrack({
      id: '3',
      sourceId: 'mock-library',
      artists: [{ id: 'a1', name: 'Alice' }],
      album: { id: 'alb-1', title: 'First', artists: [{ id: 'a1', name: 'Alice' }] },
      addedAt: 300,
    }),
  ]

  const artists = aggregateArtists(tracks)
  assert.equal(artists.length, 3)

  const localAlice = artists.find((entry) => entry.sourceId === 'local-library' && entry.artist.name.toLowerCase() === 'alice')
  const localBob = artists.find((entry) => entry.sourceId === 'local-library' && entry.artist.name === 'Bob')
  const mockAlice = artists.find((entry) => entry.sourceId === 'mock-library' && entry.artist.name === 'Alice')

  assert.ok(localAlice)
  assert.equal(localAlice.trackCount, 2)
  assert.equal(localAlice.albumCount, 2)
  assert.equal(localAlice.addedAt, 200)

  assert.ok(localBob)
  assert.equal(localBob.trackCount, 1)
  assert.equal(localBob.albumCount, 1)

  assert.ok(mockAlice)
  assert.equal(mockAlice.trackCount, 1)
  assert.equal(mockAlice.albumCount, 1)
  assert.notEqual(localAlice.key, mockAlice.key)
})

test('aggregateAlbums orders tracks by disc/track number and keeps cross-source albums separate', () => {
  const tracks = [
    makeTrack({
      id: 't3',
      title: 'Beta',
      discNumber: 2,
      trackNumber: 1,
      year: 2022,
      album: { id: 'alb-1', title: 'Echoes', artists: [{ id: 'a1', name: 'Luna' }] },
    }),
    makeTrack({
      id: 't2',
      title: 'Second',
      discNumber: 1,
      trackNumber: 2,
      album: { id: 'alb-1', title: 'echoes', artists: [{ id: 'a1', name: '  luna  ' }] },
    }),
    makeTrack({
      id: 't1',
      title: 'First',
      discNumber: 1,
      trackNumber: 1,
      album: { id: 'alb-1', title: 'Echoes', artists: [{ id: 'a1', name: 'Luna' }] },
    }),
    makeTrack({
      id: 'm1',
      sourceId: 'mock-library',
      title: 'Other Source',
      album: { id: 'alb-1', title: 'Echoes', artists: [{ id: 'a1', name: 'Luna' }], releaseDate: '2019-05-01' },
    }),
  ]

  const albums = aggregateAlbums(tracks)
  assert.equal(albums.length, 2)

  const localAlbum = albums.find((entry) => entry.sourceId === 'local-library')
  const mockAlbum = albums.find((entry) => entry.sourceId === 'mock-library')

  assert.equal(localAlbum.trackCount, 3)
  assert.equal(localAlbum.year, 2022)
  assert.deepEqual(localAlbum.tracks.map((track) => track.id), ['t1', 't2', 't3'])
  assert.equal(mockAlbum.trackCount, 1)
  assert.equal(mockAlbum.year, 2019)
  assert.notEqual(localAlbum.key, mockAlbum.key)
})

test('sorting is deterministic and places missing metadata last', () => {
  const tracks = [
    makeTrack({ id: 'a', title: 'Zebra', year: undefined, addedAt: undefined }),
    makeTrack({ id: 'b', title: 'Alpha', year: 2020, addedAt: 100 }),
    makeTrack({ id: 'c', title: 'Middle', year: 2024, addedAt: 300 }),
  ]

  assert.deepEqual(sortTracks(tracks, 'Alphabetical').map((t) => t.id), ['b', 'c', 'a'])
  assert.deepEqual(sortTracks(tracks, 'Release year').map((t) => t.id), ['c', 'b', 'a'])
  assert.deepEqual(sortTracks(tracks, 'Recently added').map((t) => t.id), ['c', 'b', 'a'])

  const albums = [
    { key: 'k1', sourceId: 'local-library', album: { id: '1', title: 'Gamma', artists: [] }, albumArtist: 'A', year: undefined, tracks: [], trackCount: 2, addedAt: undefined },
    { key: 'k2', sourceId: 'local-library', album: { id: '2', title: 'Alpha', artists: [] }, albumArtist: 'A', year: 2021, tracks: [], trackCount: 10, addedAt: 10 },
    { key: 'k3', sourceId: 'local-library', album: { id: '3', title: 'Beta', artists: [] }, albumArtist: 'A', year: 2025, tracks: [], trackCount: 5, addedAt: 20 },
  ]
  assert.deepEqual(sortAlbums(albums, 'Alphabetical').map((a) => a.key), ['k2', 'k3', 'k1'])
  assert.deepEqual(sortAlbums(albums, 'Release year').map((a) => a.key), ['k3', 'k2', 'k1'])
  assert.deepEqual(sortAlbums(albums, 'Track count').map((a) => a.key), ['k2', 'k3', 'k1'])
  assert.deepEqual(sortAlbums(albums, 'Recently added').map((a) => a.key), ['k3', 'k2', 'k1'])

  const artists = [
    { key: 'r1', sourceId: 'local-library', artist: { id: '1', name: 'Zed' }, tracks: [], trackCount: 1, albumKeys: [], albumCount: 1, addedAt: undefined },
    { key: 'r2', sourceId: 'local-library', artist: { id: '2', name: 'Amy' }, tracks: [], trackCount: 8, albumKeys: [], albumCount: 2, addedAt: 50 },
  ]
  assert.deepEqual(sortArtists(artists, 'Alphabetical').map((a) => a.key), ['r2', 'r1'])
  assert.deepEqual(sortArtists(artists, 'Track count').map((a) => a.key), ['r2', 'r1'])
  assert.deepEqual(sortArtists(artists, 'Recently added').map((a) => a.key), ['r2', 'r1'])

  const playlists = [
    { key: 'p1', name: 'Z Mix', trackKeys: ['1'], updatedAt: 10 },
    { key: 'p2', name: 'A Mix', trackKeys: ['1', '2', '3'], updatedAt: 30 },
  ]
  assert.deepEqual(sortPlaylists(playlists, 'Alphabetical').map((p) => p.key), ['p2', 'p1'])
  assert.deepEqual(sortPlaylists(playlists, 'Track count').map((p) => p.key), ['p2', 'p1'])
  assert.deepEqual(sortPlaylists(playlists, 'Recently added').map((p) => p.key), ['p2', 'p1'])
})

test('navigation history supports back/forward, search replacement, deduplication, cap, and route reconciliation', () => {
  let history = createNavigationHistory({ page: 'Home' })
  assert.equal(canGoBack(history), false)
  assert.equal(canGoForward(history), false)

  // Duplicate push is a no-op
  assert.equal(pushNavigation(history, { page: 'Home' }), history)

  history = pushNavigation(history, { page: 'Search', query: '' })
  history = replaceCurrentNavigation(history, { page: 'Search', query: 'night' })
  history = pushNavigation(history, { page: 'Your Library', filter: 'Playlists', detail: { kind: 'playlist', key: 'pl-1' } })

  assert.equal(canGoBack(history), true)
  assert.equal(canGoForward(history), false)

  history = goBack(history)
  assert.deepEqual(getCurrentRoute(history), { page: 'Search', query: 'night' })
  assert.equal(canGoForward(history), true)

  history = goForward(history)
  assert.deepEqual(getCurrentRoute(history), { page: 'Your Library', filter: 'Playlists', detail: { kind: 'playlist', key: 'pl-1' } })

  // Deleting playlist reconciles route safely back to Playlists tab
  const available = { playlistKeys: new Set(), albumKeys: new Set(['alb-1']), artistKeys: new Set(['art-1']) }
  assert.deepEqual(reconcileNavigationRoute(getCurrentRoute(history), available), { page: 'Your Library', filter: 'Playlists' })
  assert.deepEqual(
    reconcileNavigationRoute({ page: 'Your Library', filter: 'Albums', detail: { kind: 'album', key: 'missing' } }, available),
    { page: 'Your Library', filter: 'Albums' },
  )
  assert.deepEqual(
    reconcileNavigationRoute({ page: 'Your Library', filter: 'Artists', detail: { kind: 'artist', key: 'missing' } }, available),
    { page: 'Your Library', filter: 'Artists' },
  )

  // History stays capped
  for (let i = 0; i < MAX_NAVIGATION_HISTORY + 10; i += 1) {
    history = pushNavigation(history, { page: 'Search', query: `q-${i}` })
  }
  assert.equal(history.entries.length, MAX_NAVIGATION_HISTORY)
})
