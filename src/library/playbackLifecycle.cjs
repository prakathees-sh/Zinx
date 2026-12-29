function getAudioSourceError(audioUrl) {
  if (typeof audioUrl !== 'string' || !audioUrl.trim()) return 'This track has no playable local audio source.'
  if (!/^zinx-audio:\/\/track\/[a-f\d]{40}$/i.test(audioUrl)) return 'This track has an invalid local audio source.'
  return null
}

function reconcilePlayback(tracks, preferences, activePlayback = null) {
  const active = activePlayback?.trackId ? tracks.find((track) => track.id === activePlayback.trackId) : null
  if (active) {
    const position = Number.isFinite(activePlayback.position) ? Math.max(0, activePlayback.position) : 0
    return { selected: active, position, action: 'preserve', preferences: { ...preferences, currentTrackId: active.id, position } }
  }
  const activeWasRemoved = Boolean(activePlayback?.trackId)
  const selected = activeWasRemoved ? tracks[0] ?? null : tracks.find((track) => track.id === preferences.currentTrackId) ?? tracks[0] ?? null
  const preservePosition = !activeWasRemoved && Boolean(selected && selected.id === preferences.currentTrackId)
  const position = preservePosition ? preferences.position : 0
  const action = selected ? 'load' : 'stop'
  return {
    selected,
    position,
    action,
    preferences: {
      ...preferences,
      currentTrackId: selected?.id ?? null,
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

/* global module */
module.exports = { applyPlaybackSnapshot, getAudioSourceError, reconcilePlayback }
