const test = require('node:test')
const assert = require('node:assert/strict')
const {
  getAlbumGroupKey,
  getArtistGroupKey,
  getSourceAlbumGroupKey,
  getSourceArtistGroupKey,
  groupAlbumsByKey,
  groupArtistsByKey,
  normalizeGroupKey,
} = require('../src/library/grouping.cjs')

test('normalizeGroupKey trims, lowercases, and collapses whitespace', () => {
  assert.equal(normalizeGroupKey('  Daft   Punk  '), 'daft punk')
  assert.equal(getArtistGroupKey({ name: 'DAFT PUNK' }), 'daft punk')
  assert.equal(getAlbumGroupKey('Daft Punk', 'Discovery'), getAlbumGroupKey('daft punk', '  DISCOVERY '))
})

test('groupArtistsByKey merges capitalization variants within a source while keeping display names and source boundaries', () => {
  const tracks = [
    { id: '1', sourceId: 'local-library', title: 'One', artists: [{ id: 'a1', name: 'Daft Punk' }], durationMs: 1 },
    { id: '2', sourceId: 'local-library', title: 'Two', artists: [{ id: 'a2', name: 'daft punk' }], durationMs: 1 },
    { id: '3', sourceId: 'mock-library', title: 'Three', artists: [{ id: 'a3', name: 'Daft Punk' }], durationMs: 1 },
  ]
  const groups = groupArtistsByKey(tracks)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].sourceId, 'local-library')
  assert.equal(groups[0].artist.name, 'Daft Punk')
  assert.equal(groups[0].tracks.length, 2)
  assert.equal(groups[1].sourceId, 'mock-library')
  assert.equal(groups[1].tracks.length, 1)
  assert.notEqual(
    getSourceArtistGroupKey('local-library', 'Daft Punk'),
    getSourceArtistGroupKey('mock-library', 'Daft Punk'),
  )
})

test('groupAlbumsByKey merges capitalization variants and uses albumArtist while preserving source boundaries', () => {
  const tracks = [
    {
      id: '1',
      sourceId: 'local-library',
      title: 'Track 1',
      artists: [{ id: 'a1', name: 'Guest One' }],
      albumArtist: 'Various Artists',
      album: { id: 'al1', title: 'Night Tape', artists: [{ id: 'a1', name: 'Guest One' }] },
      durationMs: 1,
    },
    {
      id: '2',
      sourceId: 'local-library',
      title: 'Track 2',
      artists: [{ id: 'a2', name: 'Guest Two' }],
      albumArtist: 'various artists',
      album: { id: 'al2', title: 'night tape', artists: [{ id: 'a2', name: 'Guest Two' }] },
      durationMs: 1,
    },
    {
      id: '3',
      sourceId: 'mock-library',
      title: 'Track 3',
      artists: [{ id: 'a3', name: 'Various Artists' }],
      album: { id: 'al3', title: 'Night Tape', artists: [{ id: 'a3', name: 'Various Artists' }] },
      durationMs: 1,
    },
  ]
  const groups = groupAlbumsByKey(tracks)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].sourceId, 'local-library')
  assert.equal(groups[0].album.title, 'Night Tape')
  assert.equal(groups[0].tracks.length, 2)
  assert.equal(groups[1].sourceId, 'mock-library')
  assert.equal(groups[1].tracks.length, 1)
  assert.notEqual(
    getSourceAlbumGroupKey('local-library', tracks[0].album),
    getSourceAlbumGroupKey('mock-library', tracks[2].album),
  )
})
