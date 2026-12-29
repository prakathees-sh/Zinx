const test = require('node:test')
const assert = require('node:assert/strict')
const { searchTracks } = require('../src/library/search.cjs')

function track(id, title, artists = [], albumTitle) {
  const artistsList = artists.map((name, index) => ({ id: `${id}-artist-${index}`, name }))
  return {
    id,
    title,
    artists: artistsList,
    album: albumTitle ? { id: `${id}-album`, title: albumTitle, artists: artistsList } : undefined,
    durationMs: 1000,
    sourceId: 'local-library',
  }
}

test('matches title case-insensitively', () => {
  const item = track('one', 'Blue Hour')
  assert.deepEqual(searchTracks([item], 'bLuE hOuR'), [item])
})

test('trims leading and trailing query whitespace', () => {
  const item = track('one', 'Blue Hour')
  assert.deepEqual(searchTracks([item], '   blue hour  \n'), [item])
})

test('matches title text', () => {
  const item = track('one', 'Window Seat')
  assert.deepEqual(searchTracks([item], 'seat'), [item])
})

test('matches artist names', () => {
  const item = track('one', 'Low Tide', ['North Window'])
  assert.deepEqual(searchTracks([item], 'north win'), [item])
})

test('matches album titles', () => {
  const item = track('one', 'Low Tide', ['North Window'], 'Still Water')
  assert.deepEqual(searchTracks([item], 'still wat'), [item])
})

test('handles missing optional album and artist data safely', () => {
  const noAlbum = { ...track('one', 'No Tags'), artists: undefined, album: undefined }
  const partialArtists = { ...track('two', 'Other'), artists: [null, {}, { name: 'Guest Artist' }] }
  assert.deepEqual(searchTracks([noAlbum, partialArtists], 'no tags'), [noAlbum])
  assert.deepEqual(searchTracks([noAlbum, partialArtists], 'guest artist'), [partialArtists])
  assert.deepEqual(searchTracks([noAlbum], 'missing metadata'), [])
})

test('empty and whitespace-only queries return the first 12 tracks in input order', () => {
  const items = Array.from({ length: 14 }, (_, index) => track(`track-${index}`, `Title ${index}`))
  assert.deepEqual(searchTracks(items, ''), items.slice(0, 12))
  assert.deepEqual(searchTracks(items, '   '), items.slice(0, 12))
})

test('no-match queries return an empty array', () => {
  assert.deepEqual(searchTracks([track('one', 'Blue Hour')], 'unmatched'), [])
})

test('matching results preserve deterministic input ordering', () => {
  const items = [track('first', 'Blue Moon'), track('second', 'Moonlight'), track('third', 'Not a match'), track('fourth', 'Moon Song')]
  assert.deepEqual(searchTracks(items, 'moon').map((item) => item.id), ['first', 'second', 'fourth'])
})

test('empty track collections remain empty for empty and non-empty queries', () => {
  assert.deepEqual(searchTracks([], ''), [])
  assert.deepEqual(searchTracks([], 'anything'), [])
})
