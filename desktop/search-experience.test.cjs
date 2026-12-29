const test = require('node:test')
const assert = require('node:assert/strict')
const { activateTrackClick, getSearchKeyAction, getSearchPresentation } = require('../src/library/searchExperience.cjs')

test('Ctrl+K and Meta+K request Search focus', () => {
  assert.equal(getSearchKeyAction({ key: 'k', ctrlKey: true, isSearchPage: false }), 'focus-search')
  assert.equal(getSearchKeyAction({ key: 'K', metaKey: true, isSearchPage: true }), 'focus-search')
})

test('shortcut ignores other modifiers and editable controls', () => {
  assert.equal(getSearchKeyAction({ key: 'k', ctrlKey: true, altKey: true, isSearchPage: false }), 'none')
  assert.equal(getSearchKeyAction({ key: 'k', metaKey: true, shiftKey: true, isSearchPage: false }), 'none')
  assert.equal(getSearchKeyAction({ key: 'k', ctrlKey: true, targetIsEditable: true, isSearchPage: false }), 'none')
  assert.equal(getSearchKeyAction({ key: 'k', ctrlKey: true, isSearchPage: false }), 'focus-search')
})

test('Escape clears a non-empty Search query and leaves Search open', () => {
  assert.equal(getSearchKeyAction({ key: 'Escape', isSearchPage: true, query: '  blue  ', targetIsEditable: true, targetIsSearchInput: true }), 'clear-query')
})

test('Escape with an empty Search query returns Home but does not affect other editable controls', () => {
  assert.equal(getSearchKeyAction({ key: 'Escape', isSearchPage: true, query: '  ' }), 'navigate-home')
  assert.equal(getSearchKeyAction({ key: 'Escape', isSearchPage: true, query: '', targetIsEditable: true }), 'none')
  assert.equal(getSearchKeyAction({ key: 'Escape', isSearchPage: false, query: '' }), 'none')
})

test('search presentation gives empty-query and no-result states honest headings and counts', () => {
  assert.deepEqual(getSearchPresentation('', 12), {
    heading: 'First 12 tracks', countLabel: '12 tracks', emptyTitle: 'No tracks to show',
    emptyCopy: 'Add a folder with supported audio files to start your library.',
  })
  assert.deepEqual(getSearchPresentation('  blue  ', 0), {
    heading: 'Results for “blue”', countLabel: '0 matches', emptyTitle: 'No matches for “blue”',
    emptyCopy: 'Try another title, artist, or album.',
  })
  assert.equal(getSearchPresentation('track', 1).countLabel, '1 match')
})

test('double-click event details activate a result only once', () => {
  const selected = { id: 'track-1', title: 'Example' }
  const played = []
  assert.equal(activateTrackClick(1, selected, (track) => played.push(track)), true)
  assert.equal(activateTrackClick(2, selected, (track) => played.push(track)), false)
  assert.deepEqual(played, [selected])
})

test('keyboard-generated click activation keeps the existing track selection callback', () => {
  const selected = { id: 'track-2', title: 'Keyboard pick' }
  let received
  assert.equal(activateTrackClick(0, selected, (track) => { received = track }), true)
  assert.equal(received, selected)
})
