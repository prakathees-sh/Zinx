const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i
const ENTITY_TYPES = Object.freeze(['track', 'album', 'artist', 'playlist'])

function isValidSourceId(value) {
  return typeof value === 'string' && SOURCE_ID_PATTERN.test(value)
}

function isValidEntityId(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return false
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

function assertSourceEntityReference(reference) {
  if (!reference || typeof reference !== 'object' || Array.isArray(reference)) throw new TypeError('Source entity reference must be an object')
  if (!ENTITY_TYPES.includes(reference.entityType)) throw new TypeError('Source entity reference has an invalid entityType')
  if (!isValidSourceId(reference.sourceId)) throw new TypeError('Source entity reference has an invalid sourceId')
  if (!isValidEntityId(reference.id)) throw new TypeError('Source entity reference has an invalid id')
  return reference
}

function createSourceEntityReference(sourceId, id, entityType) {
  return Object.freeze(assertSourceEntityReference({ entityType, sourceId, id }))
}

function serializeSourceEntityReference(reference) {
  assertSourceEntityReference(reference)
  return JSON.stringify([reference.entityType, reference.sourceId, reference.id])
}

function compareStrings(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function compareSourceEntityReferences(left, right) {
  assertSourceEntityReference(left)
  assertSourceEntityReference(right)
  return compareStrings(left.entityType, right.entityType) || compareStrings(left.sourceId, right.sourceId) || compareStrings(left.id, right.id)
}

function sameSourceEntity(left, right) {
  return compareSourceEntityReferences(left, right) === 0
}

/* global module */
module.exports = {
  ENTITY_TYPES,
  assertSourceEntityReference,
  compareSourceEntityReferences,
  createSourceEntityReference,
  isValidEntityId,
  isValidSourceId,
  sameSourceEntity,
  serializeSourceEntityReference,
}
