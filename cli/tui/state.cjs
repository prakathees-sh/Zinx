const core = require('../../src/core/index.cjs')

const { getTrackIdentityKey } = core.rendererIdentity
const { aggregateAlbums, aggregateArtists } = core.libraryBrowse
const { searchTracks } = core.search
const {
  appendToQueue,
  clearQueue,
  createEmptyQueue,
  getCurrentTrack,
  getNextTrack,
  getPreviousTrack,
  insertNextInQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} = core.queue

const SIDEBAR_ITEMS = Object.freeze([
  Object.freeze({ id: 'home', label: 'Home' }),
  Object.freeze({ id: 'library', label: 'Library' }),
  Object.freeze({ id: 'artists', label: 'Artists' }),
  Object.freeze({ id: 'albums', label: 'Albums' }),
  Object.freeze({ id: 'playlists', label: 'Playlists' }),
  Object.freeze({ id: 'queue', label: 'Queue' }),
])

function createTuiState({ tracks = [], playlists = [], queue = null } = {}) {
  return {
    tracks: Array.isArray(tracks) ? tracks : [],
    playlists: Array.isArray(playlists) ? playlists : [],
    queue: queue ?? createEmptyQueue(),
    view: 'home',
    sidebarIndex: 0,
    mainIndex: 0,
    focus: 'main',
    overlay: null, // null | 'search' | 'help'
    searchQuery: '',
    searchIndex: 0,
    detail: null, // null | { kind: 'album' | 'artist' | 'playlist', label: string, tracks: Track[] }
    notice: '',
    shouldQuit: false,
  }
}

function getCurrentListItems(state) {
  if (state.overlay === 'search') {
    return searchTracks(state.tracks, state.searchQuery).map((track) => ({ kind: 'track', track }))
  }
  if (state.detail) {
    return state.detail.tracks.map((track) => ({ kind: 'track', track }))
  }
  if (state.view === 'home') {
    return state.tracks.slice(0, 12).map((track) => ({ kind: 'track', track }))
  }
  if (state.view === 'library') {
    return state.tracks.map((track) => ({ kind: 'track', track }))
  }
  if (state.view === 'albums') {
    return aggregateAlbums(state.tracks).map((entry) => ({
      kind: 'album',
      key: entry.key,
      label: entry.album.title,
      subtitle: `${entry.tracks.length} track${entry.tracks.length === 1 ? '' : 's'}`,
      tracks: entry.tracks,
    }))
  }
  if (state.view === 'artists') {
    return aggregateArtists(state.tracks).map((entry) => ({
      kind: 'artist',
      key: entry.key,
      label: entry.artist.name,
      subtitle: `${entry.tracks.length} track${entry.tracks.length === 1 ? '' : 's'}`,
      tracks: entry.tracks,
    }))
  }
  if (state.view === 'playlists') {
    const byKey = new Map(state.tracks.map((track) => [getTrackIdentityKey(track), track]))
    return state.playlists.map((playlist) => {
      const playlistTracks = (playlist.trackRefs ?? [])
        .map((ref) => byKey.get(core.sourceIdentity.serializeSourceEntityReference(ref)))
        .filter(Boolean)
      return {
        kind: 'playlist',
        key: playlist.id,
        label: playlist.name,
        subtitle: `${playlistTracks.length} track${playlistTracks.length === 1 ? '' : 's'}`,
        tracks: playlistTracks,
      }
    })
  }
  if (state.view === 'queue') {
    return state.queue.items.map((track, index) => ({ kind: 'queue-track', track, index }))
  }
  return []
}

function clampIndex(index, length) {
  if (length <= 0) return 0
  return Math.max(0, Math.min(index, length - 1))
}

function getSelectedTrack(state) {
  const items = getCurrentListItems(state)
  const index = state.overlay === 'search' ? state.searchIndex : state.mainIndex
  const entry = items[index]
  if (!entry) return null
  if (entry.kind === 'track' || entry.kind === 'queue-track') return entry.track
  return null
}

function buildContextForState(state) {
  if (state.overlay === 'search') {
    return { type: 'search', label: state.searchQuery.trim() ? `Search: ${state.searchQuery.trim()}` : 'Search results' }
  }
  if (state.detail) {
    return { type: state.detail.kind, label: state.detail.label }
  }
  if (state.view === 'queue') {
    return state.queue.context ?? { type: 'queue', label: 'Queue' }
  }
  return { type: 'library', label: 'Library' }
}

/**
 * Pure key reducer for the TUI.
 * Returns { state, effect } where effect describes any side-effect for the host controller.
 */
function handleTuiKey(state, key = {}, options = {}) {
  const name = key.name ?? ''
  const seq = key.sequence ?? ''
  const ctrl = Boolean(key.ctrl)

  if (ctrl && name === 'c') {
    return { state: { ...state, shouldQuit: true }, effect: { type: 'quit' } }
  }

  // Search overlay captures text input directly so single-letter shortcuts never conflict
  if (state.overlay === 'search') {
    const results = searchTracks(state.tracks, state.searchQuery)
    if (name === 'escape') {
      return { state: { ...state, overlay: null }, effect: null }
    }
    if (name === 'up') {
      return { state: { ...state, searchIndex: clampIndex(state.searchIndex - 1, results.length) }, effect: null }
    }
    if (name === 'down') {
      return { state: { ...state, searchIndex: clampIndex(state.searchIndex + 1, results.length) }, effect: null }
    }
    if (name === 'backspace') {
      return {
        state: { ...state, searchQuery: state.searchQuery.slice(0, -1), searchIndex: 0 },
        effect: null,
      }
    }
    if (name === 'return' || name === 'enter') {
      const target = results[state.searchIndex]
      if (!target) return { state, effect: null }
      const trackKey = getTrackIdentityKey(target)
      const nextQueue = setQueue(
        results,
        { startTrackKey: trackKey, context: buildContextForState(state) },
        state.queue.generation,
      )
      return {
        state: { ...state, queue: nextQueue, overlay: null, notice: `Playing: ${target.title}` },
        effect: { type: 'play', track: target, queue: nextQueue },
      }
    }
    if (seq && seq.length === 1 && !ctrl && !key.meta && seq >= ' ') {
      return {
        state: { ...state, searchQuery: state.searchQuery + seq, searchIndex: 0 },
        effect: null,
      }
    }
    return { state, effect: null }
  }

  // Help overlay
  if (state.overlay === 'help') {
    if (name === 'escape' || seq === '?' || seq === 'q' || seq === 'Q' || name === 'return') {
      return { state: { ...state, overlay: null }, effect: null }
    }
    return { state, effect: null }
  }

  // Global shortcuts outside text input
  if (seq === 'q' || seq === 'Q') {
    return { state: { ...state, shouldQuit: true }, effect: { type: 'quit' } }
  }
  if (seq === '/') {
    return { state: { ...state, overlay: 'search', searchIndex: 0 }, effect: null }
  }
  if (seq === '?') {
    return { state: { ...state, overlay: 'help' }, effect: null }
  }
  if (name === 'escape') {
    if (state.detail) {
      return { state: { ...state, detail: null, mainIndex: 0 }, effect: null }
    }
    return { state: { ...state, focus: 'sidebar' }, effect: null }
  }
  if (name === 'tab') {
    return { state: { ...state, focus: state.focus === 'sidebar' ? 'main' : 'sidebar' }, effect: null }
  }
  if (name === 'left') {
    return { state: { ...state, focus: 'sidebar' }, effect: null }
  }
  if (name === 'right') {
    return { state: { ...state, focus: 'main' }, effect: null }
  }
  if (name === 'space' || seq === ' ') {
    if (!options.supportsPause) {
      return {
        state: { ...state, notice: 'Pause/resume requires mpv IPC backend.' },
        effect: { type: 'toggle-pause' },
      }
    }
    return { state, effect: { type: 'toggle-pause' } }
  }
  if (seq === 'n' || seq === 'N') {
    const next = getNextTrack(state.queue, { repeat: 0, shuffle: false })
    if (!next) {
      return { state: { ...state, notice: 'End of queue.' }, effect: null }
    }
    const nextQueue = selectQueueIndex(state.queue, next.index)
    return {
      state: { ...state, queue: nextQueue, notice: `Next: ${next.track.title}` },
      effect: { type: 'play', track: next.track, queue: nextQueue },
    }
  }
  if (seq === 'p' || seq === 'P') {
    const prev = getPreviousTrack(state.queue, { repeat: 0 })
    if (!prev) {
      return { state: { ...state, notice: 'At start of queue.' }, effect: null }
    }
    const nextQueue = selectQueueIndex(state.queue, prev.index)
    return {
      state: { ...state, queue: nextQueue, notice: `Previous: ${prev.track.title}` },
      effect: { type: 'play', track: prev.track, queue: nextQueue },
    }
  }
  if (seq === 'a' || seq === 'A') {
    const selected = getSelectedTrack(state)
    if (!selected) return { state, effect: null }
    const nextQueue = appendToQueue(state.queue, [selected])
    return {
      state: { ...state, queue: nextQueue, notice: `Queued: ${selected.title}` },
      effect: { type: 'save-queue', queue: nextQueue },
    }
  }
  if (seq === 'x' || seq === 'X') {
    const selected = getSelectedTrack(state)
    if (!selected) return { state, effect: null }
    const nextQueue = insertNextInQueue(state.queue, [selected])
    return {
      state: { ...state, queue: nextQueue, notice: `Play next: ${selected.title}` },
      effect: { type: 'save-queue', queue: nextQueue },
    }
  }
  if (seq === 'c' || seq === 'C') {
    if (state.view === 'queue') {
      const nextQueue = clearQueue(state.queue)
      return {
        state: { ...state, queue: nextQueue, mainIndex: 0, notice: 'Queue cleared.' },
        effect: { type: 'clear-queue', queue: nextQueue },
      }
    }
    return { state, effect: null }
  }

  // Navigation
  if (state.focus === 'sidebar') {
    if (name === 'up' || seq === 'k') {
      const nextIdx = clampIndex(state.sidebarIndex - 1, SIDEBAR_ITEMS.length)
      return {
        state: { ...state, sidebarIndex: nextIdx, view: SIDEBAR_ITEMS[nextIdx].id, detail: null, mainIndex: 0 },
        effect: null,
      }
    }
    if (name === 'down' || seq === 'j') {
      const nextIdx = clampIndex(state.sidebarIndex + 1, SIDEBAR_ITEMS.length)
      return {
        state: { ...state, sidebarIndex: nextIdx, view: SIDEBAR_ITEMS[nextIdx].id, detail: null, mainIndex: 0 },
        effect: null,
      }
    }
    if (name === 'return' || name === 'enter') {
      return { state: { ...state, focus: 'main', mainIndex: 0 }, effect: null }
    }
    return { state, effect: null }
  }

  const items = getCurrentListItems(state)
  if (name === 'up' || seq === 'k') {
    return { state: { ...state, mainIndex: clampIndex(state.mainIndex - 1, items.length) }, effect: null }
  }
  if (name === 'down' || seq === 'j') {
    return { state: { ...state, mainIndex: clampIndex(state.mainIndex + 1, items.length) }, effect: null }
  }
  if (name === 'return' || name === 'enter') {
    const entry = items[state.mainIndex]
    if (!entry) return { state, effect: null }
    if (entry.kind === 'album' || entry.kind === 'artist' || entry.kind === 'playlist') {
      return {
        state: { ...state, detail: { kind: entry.kind, label: entry.label, tracks: entry.tracks }, mainIndex: 0 },
        effect: null,
      }
    }
    const track = entry.track
    const trackKey = getTrackIdentityKey(track)
    let nextQueue
    if (entry.kind === 'queue-track') {
      nextQueue = selectQueueIndex(state.queue, entry.index)
    } else if (state.queue.items.some((item) => getTrackIdentityKey(item) === trackKey) && !state.detail) {
      nextQueue = selectQueueTrack(state.queue, trackKey)
    } else {
      const pool = state.detail ? state.detail.tracks : state.tracks
      nextQueue = setQueue(pool, { startTrackKey: trackKey, context: buildContextForState(state) }, state.queue.generation)
    }
    return {
      state: { ...state, queue: nextQueue, notice: `Playing: ${track.title}` },
      effect: { type: 'play', track, queue: nextQueue },
    }
  }

  return { state, effect: null }
}

module.exports = {
  SIDEBAR_ITEMS,
  createTuiState,
  getCurrentListItems,
  getCurrentTrack,
  getSelectedTrack,
  handleTuiKey,
}
