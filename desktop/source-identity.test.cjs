const test = require('node:test')
const assert = require('node:assert/strict')
const { assertSourceEntities, assertSourceTracks } = require('../src/music-sources/contract.cjs')
const {
  assertSourceEntityReference,
  compareSourceEntityReferences,
  createSourceEntityReference,
  isValidEntityId,
  isValidSourceId,
  sameSourceEntity,
  serializeSourceEntityReference,
} = require('../src/library/sourceIdentity.cjs')

test('same raw entity IDs from different sources serialize differently', () => {
  const local = createSourceEntityReference('local-library', 'same-id', 'track')
  const service = createSourceEntityReference('service-one', 'same-id', 'track')
  assert.notEqual(serializeSourceEntityReference(local), serializeSourceEntityReference(service))
})

test('same source and entity IDs produce a stable identity', () => {
  const first = createSourceEntityReference('source-one', 'entity-one', 'album')
  const second = createSourceEntityReference('source-one', 'entity-one', 'album')
  assert.equal(serializeSourceEntityReference(first), serializeSourceEntityReference(second))
})

test('entity type participates in the serialized identity', () => {
  const identities = ['track', 'album', 'artist', 'playlist'].map((type) => serializeSourceEntityReference(createSourceEntityReference('source-one', 'shared-id', type)))
  assert.equal(new Set(identities).size, 4)
})

test('empty and malformed source or entity references are rejected', () => {
  for (const sourceId of ['', ' white-space', 'bad id', 'bad/id', null, 42]) assert.equal(isValidSourceId(sourceId), false)
  for (const id of ['', '   ', 'has\u0000nul', 'has\nnewline', null, 42]) assert.equal(isValidEntityId(id), false)
  assert.throws(() => createSourceEntityReference('bad id', 'valid-entity', 'track'), /invalid sourceId/)
  assert.throws(() => createSourceEntityReference('valid-source', '  ', 'track'), /invalid id/)
  assert.throws(() => createSourceEntityReference('valid-source', 'valid-id', 'artist-name'), /invalid entityType/)
  assert.throws(() => assertSourceEntityReference(null), /must be an object/)
})

test('comparison and equality use entity type, source ID, and raw entity ID', () => {
  const first = createSourceEntityReference('source-a', 'entity-a', 'track')
  const same = createSourceEntityReference('source-a', 'entity-a', 'track')
  const laterEntity = createSourceEntityReference('source-a', 'entity-b', 'track')
  const laterSource = createSourceEntityReference('source-b', 'entity-a', 'track')
  assert.equal(compareSourceEntityReferences(first, same), 0)
  assert.equal(sameSourceEntity(first, same), true)
  assert.equal(compareSourceEntityReferences(first, laterEntity), -1)
  assert.equal(compareSourceEntityReferences(first, laterSource), -1)
  assert.equal(sameSourceEntity(first, laterEntity), false)
  assert.equal(sameSourceEntity(first, laterSource), false)
})

test('comparison and equality include entity type and reject malformed references', () => {
  const track = createSourceEntityReference('same-source', 'same-id', 'track')
  const album = createSourceEntityReference('same-source', 'same-id', 'album')
  assert.notEqual(compareSourceEntityReferences(track, album), 0)
  assert.equal(sameSourceEntity(track, album), false)
  assert.throws(() => compareSourceEntityReferences(track, null), /must be an object/)
  assert.throws(() => compareSourceEntityReferences({ sourceId: 'same-source', id: 'same-id', entityType: 'bad-type' }, track), /invalid entityType/)
  assert.throws(() => sameSourceEntity(track, { sourceId: 'bad source', id: 'same-id', entityType: 'track' }), /invalid sourceId/)
  assert.throws(() => sameSourceEntity({ sourceId: 'same-source', id: ' ', entityType: 'track' }, track), /invalid id/)
})

test('JSON tuple serialization avoids collisions from punctuation and delimiter-like IDs', () => {
  const first = createSourceEntityReference('a.b', 'c', 'track')
  const second = createSourceEntityReference('a', 'b.c', 'track')
  const punctuation = createSourceEntityReference('source-one', 'id:|/[],"\\', 'track')
  assert.notEqual(serializeSourceEntityReference(first), serializeSourceEntityReference(second))
  assert.deepEqual(JSON.parse(serializeSourceEntityReference(punctuation)), ['track', 'source-one', 'id:|/[],"\\'])
})

test('existing local track IDs are preserved in source-qualified references', () => {
  const localId = 'a'.repeat(40)
  const reference = createSourceEntityReference('local-library', localId, 'track')
  assert.equal(reference.id, localId)
  assert.equal(serializeSourceEntityReference(reference), JSON.stringify(['track', 'local-library', localId]))
})

test('source contract checks Track ownership and duplicate source-local track IDs', () => {
  const source = { id: 'local-library' }
  const track = { id: 'a'.repeat(40), sourceId: 'local-library' }
  assert.equal(assertSourceTracks(source, [track])[0], track)
  assert.throws(() => assertSourceTracks(source, [{ ...track, sourceId: 'other-source' }]), /sourceId must match/)
  assert.throws(() => assertSourceTracks(source, [track, { ...track }]), /track ids must be unique/)
  assert.throws(() => assertSourceTracks({ id: 'bad source' }, [track]), /valid music source/)
})

test('source contract rejects duplicate IDs in other source-owned entity collections', () => {
  const source = { id: 'service-one' }
  const albums = [{ id: 'album-one' }, { id: 'album-one' }]
  assert.throws(() => assertSourceEntities(source, 'album', albums), /album ids must be unique/)
  assert.throws(() => assertSourceEntities(source, 'playlist', [{ id: ' ' }]), /valid id/)
  assert.equal(assertSourceEntities(source, 'artist', [{ id: 'artist-one' }])[0].id, 'artist-one')
})
