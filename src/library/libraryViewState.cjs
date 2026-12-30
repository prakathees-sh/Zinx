function getLibraryViewState(loadState, trackCount, folderStatuses = []) {
  if (loadState === 'loading') return 'loading'
  if (loadState === 'failed') return 'failed'
  if (folderStatuses.some((folder) => folder.status !== 'available')) return 'partial'
  return trackCount === 0 ? 'empty' : 'populated'
}

function canStartLibraryOperation(pendingOperation) {
  return pendingOperation === null
}

function getLibraryOperationFeedback(pendingOperation) {
  if (pendingOperation === 'scanning') return 'Scanning selected folders…'
  if (pendingOperation === 'rescanning-folder') return 'Rescanning folder…'
  if (pendingOperation === 'removing') return 'Removing folder…'
  if (pendingOperation === 'adding') return 'Adding folder…'
  return null
}

function getLibraryMessages({ libraryError = '', playbackError = '', notice = '' }) {
  return [
    ...(libraryError ? [{ kind: 'library-error', role: 'alert', text: libraryError }] : []),
    ...(playbackError ? [{ kind: 'playback-error', role: 'alert', text: playbackError }] : []),
    ...(notice ? [{ kind: 'library-notice', role: 'status', text: notice }] : []),
  ]
}

/* global module */
module.exports = { canStartLibraryOperation, getLibraryMessages, getLibraryOperationFeedback, getLibraryViewState }
