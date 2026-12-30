/* global module */
const { getTrackIdentityKey } = module.require('./rendererIdentity.cjs')

const LOCAL_LIBRARY_SOURCE_ID = 'local-library'

function getAudioSourceError(audioUrl) {
  if (typeof audioUrl !== 'string' || !audioUrl.trim()) return 'This track has no playable local audio source.'
  if (!/^zinx-audio:\/\/track\/[a-f\d]{40}$/i.test(audioUrl)) return 'This track has an invalid local audio source.'
  return null
}

function getLocalPreferenceTrackId(track) {
  return track && track.sourceId === LOCAL_LIBRARY_SOURCE_ID ? track.id : null
}

function findActiveTrack(tracks, activePlayback) {
  if (!activePlayback) return null
  if (typeof activePlayback.trackKey === 'string' && activePlayback.trackKey) {
    return tracks.find((track) => getTrackIdentityKey(track) === activePlayback.trackKey) ?? null
  }
  if (typeof activePlayback.trackId === 'string' && activePlayback.trackId) {
    const sourceId = typeof activePlayback.sourceId === 'string' && activePlayback.sourceId
      ? activePlayback.sourceId
      : LOCAL_LIBRARY_SOURCE_ID
    const targetKey = getTrackIdentityKey({ id: activePlayback.trackId, sourceId })
    return tracks.find((track) => getTrackIdentityKey(track) === targetKey) ?? null
  }
  return null
}

function findPersistedLocalTrack(tracks, currentTrackId) {
  if (typeof currentTrackId !== 'string' || !currentTrackId) return null
  const targetKey = getTrackIdentityKey({ id: currentTrackId, sourceId: LOCAL_LIBRARY_SOURCE_ID })
  return tracks.find((track) => getTrackIdentityKey(track) === targetKey) ?? null
}

function reconcilePlayback(tracks, preferences, activePlayback = null) {
  const active = findActiveTrack(tracks, activePlayback)
  if (active) {
    const position = Number.isFinite(activePlayback.position) ? Math.max(0, activePlayback.position) : 0
    return {
      selected: active,
      position,
      action: 'preserve',
      preferences: { ...preferences, currentTrackId: getLocalPreferenceTrackId(active), position },
    }
  }
  const activeWasRemoved = Boolean(activePlayback?.trackKey || activePlayback?.trackId)
  const selected = activeWasRemoved
    ? tracks[0] ?? null
    : findPersistedLocalTrack(tracks, preferences.currentTrackId) ?? tracks[0] ?? null
  const preservePosition = !activeWasRemoved && Boolean(selected && selected.sourceId === LOCAL_LIBRARY_SOURCE_ID && selected.id === preferences.currentTrackId)
  const position = preservePosition ? preferences.position : 0
  const action = selected ? 'load' : 'stop'
  return {
    selected,
    position,
    action,
    preferences: {
      ...preferences,
      currentTrackId: getLocalPreferenceTrackId(selected),
      position,
    },
  }
}

function applyPlaybackSnapshot(tracks, preferences, activePlayback, engine) {
  const playback = reconcilePlayback(tracks, preferences, activePlayback)
  if (engine) {
    if (playback.action === 'load' && playback.selected) engine.load(playback.selected, playback.position)
    else if (playback.action === 'stop') engine.stop()
  }
  return playback
}

module.exports = {
  LOCAL_LIBRARY_SOURCE_ID,
  applyPlaybackSnapshot,
  getAudioSourceError,
  getLocalPreferenceTrackId,
  reconcilePlayback,
}
