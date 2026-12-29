function getSearchKeyAction({ key, ctrlKey = false, metaKey = false, altKey = false, shiftKey = false, isSearchPage, query = '', targetIsEditable = false, targetIsSearchInput = false }) {
  const normalizedKey = typeof key === 'string' ? key.toLowerCase() : ''
  if (normalizedKey === 'k' && (ctrlKey || metaKey) && !altKey && !shiftKey && !targetIsEditable) return 'focus-search'
  if (key === 'Escape' && isSearchPage && (!targetIsEditable || targetIsSearchInput)) {
    return query.trim() ? 'clear-query' : 'navigate-home'
  }
  return 'none'
}

function getSearchPresentation(query, resultCount) {
  const normalizedQuery = typeof query === 'string' ? query.trim() : ''
  const count = Number.isFinite(resultCount) ? Math.max(0, resultCount) : 0
  return normalizedQuery
    ? {
      heading: `Results for “${normalizedQuery}”`,
      countLabel: `${count} ${count === 1 ? 'match' : 'matches'}`,
      emptyTitle: `No matches for “${normalizedQuery}”`,
      emptyCopy: 'Try another title, artist, or album.',
    }
    : {
      heading: 'First 12 tracks',
      countLabel: `${count} ${count === 1 ? 'track' : 'tracks'}`,
      emptyTitle: 'No tracks to show',
      emptyCopy: 'Add a folder with supported audio files to start your library.',
    }
}

function shouldActivateTrackClick(clickDetail) {
  return typeof clickDetail === 'number' && clickDetail <= 1
}

function activateTrackClick(clickDetail, track, onPlay) {
  if (!shouldActivateTrackClick(clickDetail)) return false
  onPlay(track)
  return true
}

/* global module */
module.exports = { activateTrackClick, getSearchKeyAction, getSearchPresentation, shouldActivateTrackClick }
