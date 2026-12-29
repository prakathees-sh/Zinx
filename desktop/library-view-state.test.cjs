const test = require('node:test')
const assert = require('node:assert/strict')
const { canStartLibraryOperation, getLibraryMessages, getLibraryOperationFeedback, getLibraryViewState } = require('../src/library/libraryViewState.cjs')

test('keeps initial loading and failed load distinct from a loaded empty library', () => {
  assert.equal(getLibraryViewState('loading', 0), 'loading')
  assert.equal(getLibraryViewState('failed', 0), 'failed')
  assert.equal(getLibraryViewState('loaded', 0), 'empty')
})

test('distinguishes populated and partially available libraries', () => {
  assert.equal(getLibraryViewState('loaded', 3), 'populated')
  assert.equal(getLibraryViewState('loaded', 3, [{ path: '/music', status: 'partial' }]), 'partial')
  assert.equal(getLibraryViewState('loaded', 0, [{ path: '/offline', status: 'inaccessible' }]), 'partial')
})

test('pending scan and add operations expose an indeterminate status and block duplicate actions', () => {
  assert.equal(canStartLibraryOperation(null), true)
  assert.equal(canStartLibraryOperation('scanning'), false)
  assert.equal(canStartLibraryOperation('adding'), false)
  assert.match(getLibraryOperationFeedback('scanning'), /Scanning selected folders/)
  assert.match(getLibraryOperationFeedback('adding'), /Adding folder/)
  assert.equal(getLibraryOperationFeedback(null), null)
})

test('failure and playback messages stay separate and use alert announcements', () => {
  assert.deepEqual(getLibraryMessages({ libraryError: 'Scan failed', playbackError: 'Audio failed', notice: 'One folder is unavailable' }), [
    { kind: 'library-error', role: 'alert', text: 'Scan failed' },
    { kind: 'playback-error', role: 'alert', text: 'Audio failed' },
    { kind: 'library-notice', role: 'status', text: 'One folder is unavailable' },
  ])
})
